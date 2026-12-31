#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const repo = path.resolve(__dirname, '../../../..')
const resolve = name => require.resolve(name, { paths: [repo, path.resolve(repo, '../.movecar-local')] })
const variants = {
  him:  { file: 'movecar-dual.js', phone: '+12025550101', color: '#121a2f' },
  her:  { file: 'movecar-dual.js', phone: '+12025550102', color: '#b83280' },
  blue: { file: 'movecar.js',      phone: '+12025550103', color: '#121a2f' },
  pink: { file: 'movecar-pink.js', phone: '+12025550104', color: '#b83280' },
}
const dualProfiles = ['him', 'her']
const groups = { dual: dualProfiles, all: Object.keys(variants) }
const flows = ['trip', 'delay', 'reminders']
const usage = 'verify.cjs doctor | (trip|delay|reminders) [him|her|blue|pink|dual|all] | switch | dual | all'
const query = id => dualProfiles.includes(id) ? '?profile=' + id : ''
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const bark = 'https://bark.invalid/'
const blank = { status: 'waiting', ownerLocation: null, notifiedAt: null, lastReminderAt: null }

function launch(file, source, id, key, report) {
  const { Miniflare, convertV4MiniflareOptions, Response } = require(resolve('miniflare'))
  const config = query(id) ? {
    ADMIN_SWITCH_KEY: key,
    BARK_URL_HIM: bark + 'him', PHONE_NUMBER_HIM: variants.him.phone,
    BARK_URL_HER: bark + 'her', PHONE_NUMBER_HER: variants.her.phone,
  } : { BARK_URL: bark + id, PHONE_NUMBER: variants[id].phone }
  const bindings = {}
  const settings = {}
  for (const [name, value] of Object.entries(config)) {
    const source = name.endsWith('_HER') ? settings : bindings
    source[name] = value
  }
  report.config = { worker: Object.keys(bindings), kv: Object.keys(settings) }
  const worker = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, logRequests: false, modules: false,
    script: source, scriptPath: file, compatibilityDate: '2026-03-17',
    kvNamespaces: ['MOVE_CAR_STATUS'], kvPersist: false, bindings,
    outboundService: async request => {
      const url = new URL(request.url)
      if (request.method !== 'GET' || url.origin !== 'https://bark.invalid') {
        report.errors.push('Blocked Worker request to ' + url.origin)
        return new Response('Blocked', { status: 403 })
      }
      const [, target, title, body] = url.pathname.split('/').map(decodeURIComponent)
      report.pushes.push({ at: Date.now(), target, title, body, url: url.searchParams.get('url') })
      return Response.json({ code: 200 })
    }
  }))
  return { worker, settings }
}

async function snapshot(page, dir, label) {
  const prefix = path.join(dir, label)
  await page.screenshot({ path: prefix + '.png', fullPage: true, animations: 'disabled' })
  fs.writeFileSync(prefix + '.aria.txt', await page.locator('body').ariaSnapshot())
}

async function checkMap(page, forOwner, coords) {
  const [lat, lng] = coords
  for (const [selector, base, field, expected] of [
    [forOwner ? '#amapLink' : '#ownerAmapLink', 'https://uri.amap.com/marker', 'position', lng + ',' + lat],
    [forOwner ? '#appleLink' : '#ownerAppleLink', 'https://maps.apple.com/', 'll', lat + ',' + lng],
  ]) {
    const link = page.locator(selector)
    await link.waitFor()
    const url = new URL(await link.getAttribute('href'))
    assert.equal(url.origin + url.pathname, base)
    assert.equal(url.searchParams.get(field), expected)
  }
}

async function checkCar(page) {
  const car = page.getByRole('img', { name: '银灰色理想 i6', exact: true })
  await car.waitFor({ state: 'visible' })
  await car.evaluate(async node => {
    const image = node.matches('img') ? node : node.querySelector('image')
    await image.decode()
    const rect = image.getBoundingClientRect()
    if (rect.width < 200 || rect.height < 80) throw new Error('Car image too small on mobile')
  })
}

async function journey(browser, dir, flow, id, report) {
  const dual = dualProfiles.includes(id)
  const file = path.join(repo, variants[id].file)
  const source = fs.readFileSync(file, 'utf8')
  report.sha256 = createHash('sha256').update(source).digest('hex')
  const key = randomUUID()
  const { worker, settings } = launch(file, source, id, key, report)
  const { pushes, errors } = report
  const record = (action, data) => report.events.push({ at: Date.now(), action, data })
  const denied = flow === 'delay'
  const contexts = []
  let origin

  async function read(route, expected = 200) {
    const r = await fetch(origin + route, { redirect: 'error', signal: AbortSignal.timeout(8000) })
    const label = route.split('&key=')[0]
    assert.equal(r.status, expected, label)
    if (expected === 200) assert.match(r.headers.get('content-type'), /application\/json/)
    const data = await r.json()
    if (expected === 404) assert.equal(data.error, 'No location')
    record(label, { status: r.status, data })
    return data
  }

  const requests = new Map()
  async function status(who) {
    const id = requests.get(who)
    const data = await read('/api/check-status' + query(who) + (id ? '&id=' + id : ''))
    if (!id) return data
    assert.equal(data.id, id)
    const { serverNow, ...state } = data
    assert.ok(Number.isFinite(serverNow))
    return state
  }
  async function switchTo(who) {
    const result = await read('/admin/switch' + query(who) + '&key=' + key)
    assert.equal(result.activeProfile, who)
    assert.equal(result.success, true)
  }

  async function tab([latitude, longitude]) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      permissions: denied ? [] : ['geolocation'], geolocation: { latitude, longitude },
      serviceWorkers: 'block',
    })
    contexts.push(context)
    context.setDefaultTimeout(10000)
    context.on('weberror', e => errors.push(e.error().message))
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin) return route.continue()
      errors.push('Blocked browser request to ' + url.origin)
      return route.abort()
    })
    return context.newPage()
  }

  async function post(page, selector, route, who) {
    record('click ' + selector, route)
    const responseMatch = dual ? r => new URL(r.url()).pathname === route : origin + route
    const [r] = await Promise.all([
      page.waitForResponse(responseMatch, { timeout: denied ? 48000 : 16000 }),
      page.locator(selector).click(),
    ])
    if (dual) {
      const url = new URL(r.url())
      assert.equal(url.origin, origin)
      assert.equal(url.searchParams.get('profile'), who)
      const id = url.searchParams.get('id')
      assert.match(id, uuid)
      if (selector === '#notifyBtn') requests.set(who, id)
      assert.equal(id, requests.get(who))
    }
    assert.equal(r.request().method(), 'POST')
    assert.equal(r.status(), 200)
    const result = await r.json()
    record(route, { status: r.status(), result })
    assert.equal(result.success, true)
    if (dual && route === '/api/notify') assert.equal(result.id, requests.get(who))
  }

  async function home(who, coords) {
    const page = await tab(coords)
    const r = await page.goto(origin)
    assert.equal(r.status(), 200)
    assert.match(r.headers()['content-type'], /text\/html/)
    await page.getByRole('heading', { name: '呼叫车主挪车' }).waitFor()
    assert.equal(await page.locator('meta[name=theme-color]').getAttribute('content'), variants[who].color)
    if (dual) {
      await checkCar(page)
      await page.getByRole('button', { name: '通知车主', exact: true }).waitFor()
      assert.equal(await page.getByRole('switch').isChecked(), false)
      assert.match(await page.locator('#locStatus').textContent(), /30 秒/)
      assert.ok(!(await r.text()).includes(variants[who].phone))
    } else {
      await page.getByRole('button', { name: '继续' }).waitFor()
    }
    return page
  }

  function verifyPush(index, who, message) {
    assert.equal(pushes.length, index + 1)
    const push = pushes[index]
    assert.equal(push.target, who)
    assert.equal(push.title, '挪车请求')
    assert.ok(push.body.includes(message), 'Missing message in Bark payload')
    if (dual) {
      const callback = new URL(push.url)
      assert.equal(callback.origin + callback.pathname, origin + '/owner-confirm')
      assert.equal(callback.searchParams.get('profile'), who)
      assert.equal(callback.searchParams.get('id'), requests.get(who))
      assert.match(callback.searchParams.get('token'), uuid)
      assert.notEqual(callback.searchParams.get('token'), requests.get(who))
    } else {
      assert.equal(push.url, origin + '/owner-confirm')
    }
    return push
  }

  async function send(who) {
    const coords = who === 'her' ? [37.75, -122.45] : [37.77, -122.43]
    const page = await home(who, coords)
    await snapshot(page, dir, who + '-open')
    const locationControl = dual ? page.getByRole('switch') : page.getByRole('button', { name: '继续' })
    record(dual ? '共享我的位置' : '继续', { who, location: denied ? 'denied' : coords })
    await locationControl.click()
    await page.locator('#locStatus').filter({ hasText: denied ? '未获取到位置' : '已获取位置' }).waitFor()
    let message = '车旁有人等待'
    if (!denied) {
      await page.getByText('挡住通道', { exact: true }).click()
      const input = page.locator('#msgInput')
      assert.match(await input.inputValue(), /挡住我了/)
      record('挡住通道', await input.inputValue())
      message = '请挪车 A&B / ' + who
      await input.fill(message)
    }
    await snapshot(page, dir, who + '-before-send')
    const index = pushes.length
    const started = Date.now()
    if (flow === 'trip' && who === 'her') {
      await page.route('**/api/notify?*', async route => {
        const response = await route.fetch()
        assert.equal(response.status(), 200)
        await route.abort('connectionreset')
      }, { times: 1 })
      await page.locator('#notifyBtn').click()
      await page.locator('#error').filter({ hasText: '请重试' }).waitFor()
      assert.equal(pushes.length, index + 1)
      assert.ok(await page.locator('#successView').isHidden())
      record('dropped notify response', { pushes: pushes.length })
    }
    const sending = post(page, '#notifyBtn', '/api/notify', who)
    await Promise.all([sending, dual && denied && (async () => {
      await page.locator('#digits').filter({ hasText: /0:([12]\d|30)/ }).waitFor()
      assert.ok(await page.locator('#actionCard').isHidden())
      assert.equal(pushes.length, index)
      await snapshot(page, dir, who + '-delayed')
    })()])
    const push = verifyPush(index, who, message)
    assert.ok(push.body.includes(denied ? '未提供位置信息' : '已附带位置信息'))
    const delay = push.at - started
    record('push delay in ms', delay)
    assert.ok(denied ? delay >= 30000 : delay < 12000, 'Unexpected Bark delay: ' + delay)
    const waiting = dual ? page.locator('#waitingText').filter({ hasText: '通知已发出' }) : page.locator('#successView')
    await waiting.waitFor()
    await snapshot(page, dir, who + '-waiting')
    const state = await status(who)
    assert.equal(state.status, 'waiting')
    if (dual) assert.ok(!state.phone)
    assert.ok(state.notifiedAt >= (dual ? push.at : started) && state.notifiedAt === state.lastReminderAt)
    const location = await read('/api/get-location' + new URL(push.url).search, denied ? 404 : 200)
    if (!denied) assert.deepEqual([location.lat, location.lng], coords)
    assert.ok(await page.locator('#retryBtn').isDisabled())
    assert.ok(await page.locator('#phoneBtn').isHidden())
    return { page, who, coords, push, state }
  }

  async function resume({ page, who, state }) {
    const count = pushes.length
    if (who === 'him') {
      let attempt = 0
      await page.route('**/api/check-status?*', route => {
        record('interrupted status read', ++attempt)
        if (attempt === 1) return route.fulfill({ status: 410, json: { error: 'Request expired' } })
        return route.abort('internetdisconnected')
      }, { times: 2 })
      await page.locator('#error').filter({ hasText: '正在重试' }).waitFor()
      assert.ok(await page.locator('#mainView').isHidden())
      await snapshot(page, dir, who + '-interrupted')
      await page.locator('#error').waitFor({ state: 'hidden', timeout: 15000 })
      assert.equal(attempt, 2)
    }
    const [r] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/check-status'),
      page.reload()
    ])
    assert.equal((await r.json()).id, state.id)
    await page.locator('#waitingText').filter({ hasText: '通知已发出' }).waitFor()
    assert.ok(await page.locator('#mainView').isHidden())
    assert.equal(pushes.length, count)
    assert.equal((await status(who)).notifiedAt, state.notifiedAt)
    record('resume after refresh', { pushes: count })
    await snapshot(page, dir, who + '-resumed')
  }

  async function confirm({ page, who, coords, push }) {
    const ownerCoords = who === 'her' ? [37.76, -122.46] : [37.78, -122.44]
    const owner = await tab(ownerCoords)
    record('open Bark callback', push.url)
    const paths = []
    if (dual) {
      owner.on('request', request => paths.push(new URL(request.url()).pathname))
      const response = await owner.goto(push.url)
      assert.equal(response.status(), 200)
      assert.equal(response.headers()['referrer-policy'], 'no-referrer')
    } else {
      const [location] = await Promise.all([
        owner.waitForResponse(origin + '/api/get-location'),
        owner.goto(push.url),
      ])
      assert.equal(location.status(), denied ? 404 : 200)
    }
    await owner.getByRole('heading', { name: '收到挪车请求' }).waitFor()
    if (dual) await checkCar(owner)
    if (denied) {
      assert.ok(await owner.locator('#mapArea').isHidden())
      if (dual) assert.match(await owner.locator('#mapHint').textContent(), /未共享/)
    } else await checkMap(owner, true, coords)
    if (dual) {
      assert.deepEqual(paths, ['/owner-confirm'])
      record('owner navigation', paths.slice())
      assert.equal(await owner.getByRole('switch').isChecked(), false)
      await owner.getByRole('switch').click()
      await owner.locator('#locStatus').filter({ hasText: denied ? '未获取到位置' : '已获取位置' }).waitFor()
    }
    await snapshot(owner, dir, who + '-before-confirm')
    await post(owner, '#confirmBtn', '/api/owner-confirm', who)
    await owner.locator('#doneMsg').waitFor()
    await page.locator('#ownerFeedback').waitFor()
    assert.ok(await page.locator('#actionCard').isHidden())
    const final = await status(who)
    assert.equal(final.status, 'confirmed')
    if (denied) {
      assert.equal(final.ownerLocation, null)
      assert.ok(await page.locator('#ownerMapLinks').isHidden())
    } else {
      assert.deepEqual([final.ownerLocation.lat, final.ownerLocation.lng], ownerCoords)
      await checkMap(page, false, ownerCoords)
    }
    if (dual) {
      assert.equal(await page.getByRole('heading', { name: '车主已确认' }).count(), 1)
      assert.equal(await page.locator('#phoneBtn').getAttribute('href'), null)
      assert.doesNotMatch(await page.locator('body').innerText(), /等待车主确认|未确认|暂未回应|再次通知车主|电话联系/)
      assert.ok(!final.phone)
    } else {
      const waiting = page.locator('#waitingText')
      if (await waiting.isVisible() && /等待车主确认|未确认|暂未回应/.test(await waiting.innerText())) {
        report.warnings.push(who + ' 已确认后仍显示“' + await waiting.innerText() + '”')
      }
    }
    await snapshot(owner, dir, who + '-done')
    await snapshot(page, dir, who + '-confirmed')
    if (dual) {
      await owner.reload()
      await owner.getByRole('heading', { name: '已确认挪车' }).waitFor()
      assert.equal(await owner.locator('#confirmBtn').count(), 0)
    }
  }

  async function reminders({ page, who, state }) {
    const retry = page.locator('#retryBtn')
    const phone = page.locator('#phoneBtn')
    async function milestone(name, locator, seconds, since = state.notifiedAt) {
      await locator.waitFor({ timeout: Math.max(1000, since + seconds * 1000 + 12000 - Date.now()) })
      const elapsed = Date.now() - since
      assert.ok(elapsed >= seconds * 1000, name + ' appeared early')
      record(name, { elapsed })
      console.log('  ' + who + ' ' + name + ' ' + elapsed + 'ms')
      await snapshot(page, dir, who + '-' + name)
    }
    await milestone('unanswered', page.locator('#waitingText').filter({ hasText: '暂未回应' }), 60)
    assert.ok(await retry.isDisabled())
    await milestone('retry', page.locator('#retryBtn:enabled'), 180)
    assert.ok(await phone.isHidden())
    await post(page, '#retryBtn', '/api/notify', who)
    const reminder = verifyPush(1, who, '再次通知')
    if (dual) assert.equal(reminder.url, pushes[0].url)
    const next = await status(who)
    assert.equal(next.notifiedAt, state.notifiedAt)
    assert.ok(next.lastReminderAt >= state.notifiedAt + 180000)
    if (dual) assert.ok(!next.phone)
    assert.ok(await retry.isDisabled())
    await snapshot(page, dir, who + '-cooldown')
    await milestone('unlocked', page.locator('#retryBtn:enabled'), 60, next.lastReminderAt)
    assert.ok(await phone.isHidden())
    await milestone('phone', phone, 300)
    if (dual) assert.equal((await status(who)).phone, variants[who].phone)
    assert.equal(await phone.getAttribute('href'), 'tel:' + variants[who].phone)
    assert.match(await page.locator('#waitingText').innerText(), /电话联系/)
  }

  try {
    origin = (await worker.ready).origin
    report.origin = origin
    const namespace = await worker.getKVNamespace('MOVE_CAR_STATUS')
    await Promise.all(Object.entries(settings).map(([name, value]) => namespace.put(name, value)))
    const initial = dual ? 'him' : id
    const ready = await home(initial, [37.77, -122.43])
    assert.deepEqual(await status(initial), blank)
    await read('/api/get-location' + query(initial), 404)
    if (dual) {
      assert.deepEqual(await status('her'), blank)
      await read('/api/get-location?profile=her', 404)
    }
    await snapshot(ready, dir, 'doctor')
    await ready.context().close()
    contexts.pop()
    assert.equal(pushes.length, 0)
    console.log('READY ' + flow + '/' + id + ' ' + report.file + ' ' + origin)
    if (flow === 'switch') {
      assert.equal((await read('/admin/switch?profile=her', 403)).success, false)
      const him = await send('him')
      await switchTo('her')
      assert.deepEqual(await status('her'), blank)
      const her = await send('her')
      await confirm(him)
      assert.deepEqual(await status('her'), her.state)
      await switchTo('him')
      await snapshot(await home('him', him.coords), dir, 'back-to-him')
      await confirm(her)
      assert.equal((await status('him')).status, 'confirmed')
    } else if (flow !== 'doctor') {
      if (id === 'her') await switchTo('her')
      const request = await send(id)
      if (dual && flow === 'trip') await resume(request)
      if (flow === 'reminders') await reminders(request)
      await confirm(request)
    }
    assert.equal(pushes.length, { doctor: 0, switch: 2, reminders: 2, delay: 1, trip: 1 }[flow])
    assert.deepEqual(errors, [])
  } catch (err) {
    for (const [i, ctx] of contexts.entries()) {
      const [page] = ctx.pages()
      if (page) await snapshot(page, dir, 'failure-' + i).catch(() => {})
    }
    throw err
  } finally {
    try { await Promise.all(contexts.map(ctx => ctx.close())) }
    finally { await worker.dispose() }
  }
}

async function main() {
  const [flow, id = 'him'] = process.argv.slice(2)
  const multi = flows.includes(flow)
  const suite = Object.hasOwn(groups, flow)
  if (flow === '--help') return console.log(usage)
  if (process.argv.length > (multi ? 4 : 3) || (!multi && !suite && !['doctor', 'switch'].includes(flow)) ||
      (!Object.hasOwn(variants, id) && !Object.hasOwn(groups, id))) throw Error(usage)
  const { chromium } = require(resolve('playwright'))
  const root = path.join(repo, 'tmp', 'verify-movecar')
  fs.mkdirSync(root, { recursive: true })
  const run = fs.mkdtempSync(path.join(root, flow + '-'))
  console.log('Evidence ' + run)
  const executablePath = process.env.CHROMIUM_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined)
  const browser = await chromium.launch({ executablePath })
  try {
    for (const task of suite ? [...flows, 'switch'] : [flow]) {
      const targets = task === 'doctor' ? ['him', 'blue', 'pink'] : task === 'switch' ? ['him']
        : groups[suite ? flow : id] ?? [id]
      await Promise.all(targets.map(async who => {
        const dir = path.join(run, task + '-' + who)
        fs.mkdirSync(dir)
        const report = { command: process.argv.slice(1), flow: task, variant: who, file: variants[who].file,
          browser: browser.version(), events: [], pushes: [], errors: [], warnings: [] }
        try {
          await journey(browser, dir, task, who, report)
          for (const warning of report.warnings) console.warn('WARN ' + warning)
          report.result = 'PASS'
          console.log('PASS ' + task + '/' + who)
        } catch (e) {
          report.result = 'FAIL'
          report.failure = e.stack
          console.error('FAIL ' + task + '/' + who, e)
          process.exitCode = 1
        } finally {
          fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2).replace(/token=[0-9a-f-]+/gi, 'token=[redacted]') + '\n')
        }
      }))
    }
  } finally {
    await browser.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
