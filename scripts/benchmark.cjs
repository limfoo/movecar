#!/usr/bin/env node
'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { gzipSync } = require('node:zlib')
const { once } = require('node:events')
const { createHash } = require('node:crypto')
const { chromium } = require('playwright')
const { Miniflare, convertV4MiniflareOptions, Response } = require('miniflare')
const [out, ...sources] = process.argv.slice(2)
const rounds = Number(process.env.ROUNDS || 9)
const settings = {
  mobile: { latency: 150, kbps: 1600, cpu: 4 },
  slow: { latency: 150, kbps: 400, cpu: 4 },
  local: { latency: 0, kbps: 0, cpu: 1 }
}

async function start(file) {
  const source = fs.readFileSync(file, 'utf8')
  const hash = createHash('sha256').update(source).digest('hex')
  const calls = []
  let callback
  const worker = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, modules: false, logRequests: false,
    script: source, scriptPath: path.resolve(file), compatibilityDate: '2026-03-17',
    kvNamespaces: ['MOVE_CAR_STATUS'], kvPersist: false,
    bindings: { BARK_URL_HIM: 'https://bark.invalid/him', BARK_URL: 'https://bark.invalid/blue',
      PHONE_NUMBER_HIM: '+12025550101', PHONE_NUMBER: '+12025550101' },
    outboundService: async req => {
      const u = new URL(req.url)
      assert.equal(u.origin, 'https://bark.invalid')
      callback = new URL(u.searchParams.get('url'))
      return Response.json({ code: 200 })
    }
  }))
  const server = http.createServer(async (req, res) => {
    try {
      const response = await worker.dispatchFetch(origin + req.url, {
        headers: { Accept: req.headers.accept || '*/*' }
      })
      const raw = Buffer.from(await response.arrayBuffer())
      const gz = raw.length ? gzipSync(raw, { level: 6 }) : raw
      const type = response.headers.get('content-type') || 'application/octet-stream'
      const imageType = /data:image\/(avif|webp);base64,/.exec(raw.toString('utf8'))?.[1]
      calls.push({ path: req.url.split('?')[0], status: response.status, type, imageType, bytes: raw.length, gzip: gz.length })
      res.writeHead(response.status, { 'content-type': type, 'content-encoding': 'gzip',
        'content-length': gz.length, 'cache-control': 'no-store' })
      res.end(gz)
    } catch (error) { console.error(error); res.writeHead(502); res.end() }
  })
  const close = async () => {
    server.close()
    server.closeAllConnections()
    await worker.dispose()
  }
  let origin
  try {
    await worker.ready
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    origin = 'http://127.0.0.1:' + server.address().port
    const notified = await worker.dispatchFetch(origin + '/api/notify?profile=him', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location: { lat: 31.23, lng: 121.47 }, message: '请挪车' })
    })
    assert.equal((await notified.json()).success, true)
    assert.equal(callback.origin, origin)
    return { origin, calls, close, file, hash, routes: { home: origin + '/', owner: callback.href } }
  } catch (e) { await close(); throw e }
}

function observe() {
  const perf = window.samples = { shifts: 0, candidates: [] }
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      perf.lcp = e.startTime
      perf.candidates.push([e.startTime, e.element?.tagName, e.element?.id, e.size])
    }
  }).observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) if (!e.hadRecentInput) perf.shifts += e.value
  }).observe({ type: 'layout-shift', buffered: true })
  document.addEventListener('DOMContentLoaded', () => {
    const button = document.querySelector('#confirmBtn,.modal-btn-primary,#notifyBtn')
    const map = document.querySelector('#amapLink')
    if (map) requestAnimationFrame(function checkMap() {
      if (map.href.startsWith('https://uri.amap.com/') && map.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
        perf.mapReady = performance.now()
      } else requestAnimationFrame(checkMap)
    })
    let prev = ''
    requestAnimationFrame(function check() {
      const { x, y, width, height } = button.getBoundingClientRect()
      const center = document.elementFromPoint(x + width / 2, y + height / 2)
      if (button.contains(center) && !button.disabled && button.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
        const key = [x, y, width, height].join()
        perf.firstHit ??= performance.now()
        if (prev === key && !button.getAnimations().length && !button.closest('.modal-overlay')?.getAnimations().length) {
          perf.stable = performance.now()
          return
        }
        prev = key
      } else prev = ''
      requestAnimationFrame(check)
    })
  })
}

async function measure(browser, entry, route, mode, trace) {
  const { cpu, latency, kbps } = settings[mode]
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  try {
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('requestfailed', r => errors.push(r.failure().errorText))
    page.on('response', r => { if (!r.ok()) errors.push(r.status()) })
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency,
      downloadThroughput: kbps ? kbps * 125 : -1, uploadThroughput: kbps ? kbps * 60 : -1 })
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
    await page.addInitScript(observe)
    const start = entry.calls.length
    const events = []
    if (trace) {
      cdp.on('Tracing.dataCollected', e => events.push(...e.value))
      await cdp.send('Tracing.start', { categories: 'devtools.timeline,loading,blink.user_timing,disabled-by-default-devtools.timeline' })
    }
    const res = await page.goto(entry.routes[route])
    assert.equal(res.status(), 200)
    await page.waitForTimeout(850)
    await page.getByRole('heading', { name: route === 'home' ? '呼叫车主挪车' : '收到挪车请求' }).waitFor({ timeout: 5000 })
    if (route === 'owner') await page.waitForFunction(() => window.samples.mapReady, null, { timeout: 5000 })
    await page.waitForFunction(() => window.samples.lcp && window.samples.stable, null, { timeout: 5000 })

    const values = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0]
      return { ...window.samples, ttfb: nav.responseStart, end: nav.responseEnd, dom: nav.domContentLoadedEventEnd,
        load: nav.loadEventEnd, fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime,
        transfer: nav.encodedBodySize, raw: nav.decodedBodySize, resources: performance.getEntriesByType('resource').length }
    })
    if (trace) {
      const end = new Promise(resolve => cdp.once('Tracing.tracingComplete', resolve))
      await cdp.send('Tracing.end')
      await end
      fs.writeFileSync(trace + '.json.gz', gzipSync(JSON.stringify({ traceEvents: events })))
      await page.screenshot({ path: trace + '.png' })
    }
    assert.deepEqual(errors, [])
    const calls = entry.calls.slice(start)
    assert.equal(calls[0].status, 200)
    assert.equal(calls[0].gzip, values.transfer)
    assert.equal(calls[0].bytes, values.raw)
    return { file: entry.file, hash: entry.hash, route, mode, ...values, calls, errors,
      totalGzip: calls.reduce((bytes, call) => bytes + call.gzip, 0) }
  } finally { await ctx.close() }
}

function summary(rows) {
  const groups = Object.groupBy(rows, row => [row.mode, row.route, row.file].join(' '))
  for (const [label, samples] of Object.entries(groups)) {
    const stats = { count: samples.length, errors: samples.reduce((n, row) => n + row.errors.length, 0) }
    for (const key of ['fcp', 'lcp', 'load', 'firstHit', 'stable', 'mapReady', 'totalGzip']) {
      if (samples[0][key] === undefined) continue
      const values = samples.map(r => r[key]).sort((a, b) => a - b)
      const half = (values.length - 1) / 2
      stats[key] = (values[Math.floor(half)] + values[Math.ceil(half)]) / 2
    }
    console.log('Median', label, JSON.stringify(stats))
  }
}

async function main() {
  assert.ok(sources.length && out && Number.isSafeInteger(rounds) && rounds > 0,
    'usage: node scripts/benchmark.cjs output-dir base/movecar-dual.js [movecar-dual.js]')
  fs.mkdirSync(out, { recursive: true })
  const instances = []
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined) })
  const report = { browser: browser.version(), settings, rounds, sources, rows: [] }
  try {
    for (const source of sources) instances.push(await start(source))
    for (const mode of (process.env.MODES || 'mobile,slow,local').split(',')) {
      for (const route of (process.env.ROUTES || 'home,owner').split(',')) {
        for (let i = 0; i < rounds; i++) {
          for (const entry of i % 2 ? [...instances].reverse() : instances) {
            const idx = instances.indexOf(entry)
            const trace = process.env.TRACE ? path.join(out, [mode,route,idx,i].join('-')) : null
            const row = await measure(browser, entry, route, mode, trace)
            report.rows.push({ round: i + 1, ...row })
            fs.writeFileSync(path.join(out, 'measurements.json'), JSON.stringify(report, null, 2))
            console.log(mode, route, i, idx, ...['ttfb','fcp','lcp','load','firstHit','stable','transfer','raw','shifts'].map(k => k + '=' + Math.round(row[k]*1000)/1000))
          }
        }
      }
    }
    summary(report.rows)
  } finally {
    await browser.close()
    await Promise.all(instances.map(entry => entry.close()))
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
