#!/usr/bin/env node
'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const path = require('node:path')
const repo = path.resolve(__dirname, '../../../..')
const { Miniflare, convertV4MiniflareOptions, Response } = require(require.resolve('miniflare', {
  paths: [repo, path.resolve(repo, '../.movecar-local')]
}))

const location = { lat: 31.23, lng: 121.47 }
const second = { lat: 30.5, lng: 120.4 }
const phone = '+12025550101'

async function scenario(t, { bark = 200, bindings = { BARK_URL_HIM: 'https://bark.invalid/him', PHONE_NUMBER_HIM: phone }, settings = {} } = {}) {
  const targets = []
  const pushes = []
  const worker = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1', port: 0, cf: false, logRequests: false, modules: false,
    scriptPath: path.join(repo, 'movecar-dual.js'), compatibilityDate: '2026-03-17',
    kvNamespaces: ['MOVE_CAR_STATUS'], kvPersist: false,
    bindings,
    outboundService: async req => {
      const url = new URL(req.url)
      assert.equal(url.origin, 'https://bark.invalid')
      targets.push(url.pathname.split('/')[1])
      pushes.push(new URL(url.searchParams.get('url')))
      return Response.json({ code: bark })
    }
  }))
  t.after(() => worker.dispose())
  const { origin } = await worker.ready
  const kv = await worker.getKVNamespace('MOVE_CAR_STATUS')
  await Promise.all(Object.entries(settings).map(([key, value]) => kv.put(key, value)))
  const get = (route, query = '?profile=him', data) => fetch(origin + route + query, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
  })
  const submit = async (point = location, id = randomUUID()) => {
    const q = '?profile=him&id=' + id
    const response = await get('/api/notify', q, { location: point })
    return { id, q, response, owner: pushes.at(-1)?.search }
  }
  return { pushes, targets, submit, get, origin }
}

test('the landing page keeps the phone private', async t => {
  const { get } = await scenario(t)
  const html = await (await get('/')).text()
  assert.ok(html.includes('呼叫车主挪车'))
  assert.equal(html.includes(phone), false)
})

test('only the current public landing page accepts a cached scan', async t => {
  const { get, origin } = await scenario(t, { settings: { ADMIN_SWITCH_KEY: 'sample-switch' } })
  const revalidate = (route, etag) => fetch(new URL(route, origin), { headers: { 'If-None-Match': etag } })

  const first = await revalidate('/', '"old-version"')
  assert.equal(first.status, 200)
  const etag = first.headers.get('etag')
  assert.match(etag, /^W\/"[^"]+"$/)
  assert.equal(first.headers.get('cache-control'), 'private, no-cache')
  assert.match(await first.text(), /data-profile="him"/)

  const repeat = await revalidate('/', `"old,version", ${etag.slice(2)}`)
  assert.equal(repeat.status, 304)
  assert.equal(repeat.headers.get('etag'), etag)
  assert.equal(repeat.headers.get('cache-control'), 'private, no-cache')
  assert.equal(await repeat.text(), '')

  const switched = await get('/admin/switch', '?profile=her&key=sample-switch')
  assert.equal(switched.status, 200)
  assert.equal(switched.headers.get('cache-control'), 'private, no-store')
  const changed = await revalidate('/', etag)
  assert.equal(changed.status, 200)
  assert.notEqual(changed.headers.get('etag'), etag)
  assert.match(await changed.text(), /data-profile="her"/)

  for (const route of ['/api/check-status', '/owner-confirm?profile=her']) {
    const response = await revalidate(route, etag)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    assert.equal(response.headers.get('etag'), null)
  }
})

test('a Bark error inside HTTP 200 never starts the clock', async t => {
  const { get, submit } = await scenario(t, { bark: 400 })
  const { response, q } = await submit()
  assert.equal(response.ok, false)
  assert.equal((await response.json()).success, false)
  const status = await get('/api/check-status', q)
  assert.ok(!status.ok || !(await status.json()).notifiedAt)
})

test('a second scan for the same driver gets a separate location and receipt', async t => {
  const { get, submit, pushes } = await scenario(t)
  const a = await submit()
  const b = await submit(second)
  assert.equal(pushes.length, 2)
  assert.notEqual(a.owner, b.owner)
  assert.equal((await (await get('/api/get-location', a.owner)).json()).lat, location.lat)
  assert.equal((await (await get('/api/get-location', b.owner)).json()).lat, second.lat)
  assert.equal((await get('/api/owner-confirm', a.owner, { location: second })).status, 200)
  const done = await (await get('/api/check-status', a.q)).json()
  assert.equal(done.status, 'confirmed')
  assert.equal(done.ownerLocation.lat, second.lat)
  const waiting = await (await get('/api/check-status', b.q)).json()
  assert.equal(waiting.status, 'waiting')
  assert.equal(waiting.ownerLocation, null)
  assert.equal(waiting.phone || '', '')
  assert.ok(!(await get('/api/notify', a.q, { isRetry: true })).ok)
  assert.equal((await (await get('/api/check-status', a.q)).json()).status, 'confirmed')
  assert.equal(pushes.length, 2)
})

test('the server blocks an early reminder even outside the UI', async t => {
  const { get, submit, pushes } = await scenario(t)
  const { q, response } = await submit()
  assert.equal(response.status, 200)
  const early = await get('/api/notify', q, { isRetry: true })
  assert.equal(early.status, 429)
  assert.equal(pushes.length, 1)
})

test('the requester cannot confirm for the owner', async t => {
  const { get, submit } = await scenario(t)
  const { q, response } = await submit()
  assert.equal(response.status, 200)
  assert.ok(!(await get('/api/owner-confirm', q, {})).ok)
  assert.ok(!(await get('/api/get-location', q)).ok)
  const state = await (await get('/api/check-status', q)).json()
  assert.equal(state.status, 'waiting')
  assert.ok(state.notifiedAt)
  assert.ok(!state.ownerLocation && !state.token)
})

test('resubmitting the same request preserves the callback and time', async t => {
  const { submit, pushes } = await scenario(t)
  const a = await submit({ lat: 0, lng: 0 })
  const b = await submit(second, a.id)
  assert.equal(pushes.length, 1)
  const sent = await a.response.json()
  assert.equal(sent.id, a.id)
  assert.ok(sent.notifiedAt > 0)
  assert.equal((await b.response.json()).notifiedAt, sent.notifiedAt)
})

test('Cloudflare settings and same-name KV keys can be mixed without crossing drivers', async t => {
  const { get, targets } = await scenario(t, {
    bindings: { BARK_URL_HIM: 'https://bark.invalid/from-worker' },
    settings: {
      ADMIN_SWITCH_KEY: 'sample-switch',
      BARK_URL_HIM: 'https://bark.invalid/shadowed',
      BARK_URL_HER: 'https://bark.invalid/from-kv',
      PHONE_NUMBER_HER: phone,
      active_profile: 'her'
    }
  })
  const page = await (await get('/')).text()
  assert.match(page, /data-profile="her"/)
  for (const secret of [phone, 'bark.invalid', 'sample-switch']) assert.ok(!page.includes(secret))
  assert.equal((await get('/admin/switch', '?profile=him&key=no')).status, 403)
  assert.equal((await get('/admin/switch', '?profile=him&key=sample-switch')).status, 200)
  assert.match(await (await get('/')).text(), /data-profile="him"/)
  for (const profile of ['him', 'her']) {
    const response = await get('/api/notify', '?profile=' + profile, { location })
    assert.equal(response.status, 200)
    assert.ok(!(await response.text()).includes(phone))
  }
  assert.deepEqual(targets, ['from-worker', 'from-kv'])
})

test('only him can fall back to the legacy Bark key', async t => {
  const { get, targets } = await scenario(t, { bindings: {}, settings: { BARK_URL: 'https://bark.invalid/legacy' } })
  assert.equal((await get('/api/notify', '?profile=him', { location })).status, 200)
  assert.equal((await get('/api/notify', '?profile=her', { location })).status, 503)
  assert.deepEqual(targets, ['legacy'])
})

test('simultaneous submissions with one id result in one push on the same Worker', async t => {
  const { submit, pushes } = await scenario(t)
  const id = randomUUID()
  const attempts = await Promise.all([submit(location, id), submit(location, id)])
  const receipts = await Promise.all(attempts.map(a => a.response.json()))
  assert.equal(pushes.length, 1)
  assert.ok(receipts.every(r => r.success && r.id === id && r.notifiedAt === receipts[0].notifiedAt))
})

test('the owner link renders the map in one private response and cannot be reused for another request', async t => {
  const { get, submit } = await scenario(t)
  const { owner } = await submit({ lat: 0, lng: 0 })
  const page = await get('/owner-confirm', owner)
  assert.equal(page.status, 200)
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
  assert.match(page.headers.get('cache-control'), /no-store/)
  const html = await page.text()
  assert.ok(html.includes('href="https://uri.amap.com/marker?position=0,0&amp;name=位置"'))
  assert.ok(html.includes('href="https://maps.apple.com/?ll=0,0&amp;q=位置"'))
  assert.ok(!html.includes(new URLSearchParams(owner).get('token')))
  const forged = new URLSearchParams(owner)
  forged.set('token', randomUUID())
  const wrong = await get('/owner-confirm', '?' + forged)
  assert.equal(wrong.status, 403)
  assert.ok(!(await wrong.text()).includes('uri.amap.com'))
  const stale = await get('/owner-confirm', owner.replace('profile=him', 'profile=her'))
  assert.equal(stale.status, 410)
  assert.match(stale.headers.get('content-type'), /text\/html/)
  assert.ok(!(await stale.text()).includes('id="confirmBtn"'))
  const legacy = await get('/owner-confirm', '?profile=him')
  assert.match(legacy.headers.get('content-type'), /text\/html/)
  assert.ok(!(await legacy.text()).includes('id="confirmBtn"'))
})

test('reopening an acknowledged request shows the receipt and never overwrites the first choice', async t => {
  const { get, submit } = await scenario(t)
  const { owner, q } = await submit()
  assert.equal((await get('/api/owner-confirm', owner, {})).status, 200)
  const page = await get('/owner-confirm', owner)
  assert.equal(page.status, 200)
  const html = await page.text()
  assert.ok(html.includes('已确认挪车'))
  assert.ok(!html.includes('id="confirmBtn"'))
  assert.equal((await get('/api/owner-confirm', owner, { location })).status, 200)
  const result = await (await get('/api/check-status', q)).json()
  assert.equal(result.status, 'confirmed')
  assert.equal(result.ownerLocation, null)
})

test('a completed request returns its receipt when a reminder races with confirmation', async t => {
  const { get, submit, pushes } = await scenario(t)
  const { owner, q, id } = await submit()
  const reply = await get('/api/owner-confirm', owner, { location: second })
  assert.equal(reply.status, 200)
  const retry = await get('/api/notify', q, { isRetry: true })
  assert.equal(retry.status, 409)
  const result = await retry.json()
  assert.equal(result.id, id)
  assert.equal(result.status, 'confirmed')
  assert.equal(result.ownerLocation.lat, second.lat)
  assert.ok(!result.phone && !result.token)
  assert.equal(pushes.length, 1)
})

test('invalid profiles, request bodies and coordinates never trigger a push or a receipt', async t => {
  const { get, submit, pushes } = await scenario(t)
  const notify = '/api/notify'
  assert.equal((await get(notify, '?profile=other', { location })).status, 400)
  assert.equal((await get(notify, '?profile=her&id=bad', { location })).status, 400)
  for (const data of [null, [], { message: 1 }, { isRetry: 'true' }, { isRetry: true }, { location: { lat: -91, lng: 0 } }, { location: { lat: 0, lng: '0' } }]) {
    assert.equal((await get(notify, '?profile=him', data)).status, 400)
  }
  assert.equal(pushes.length, 0)
  const { owner, q } = await submit()
  const invalid = await get('/api/owner-confirm', owner, { location: { lat: 0, lng: 181 } })
  assert.equal(invalid.status, 400)
  assert.equal((await (await get('/api/check-status', q)).json()).status, 'waiting')
})

test('a waiting request with no configured phone stays private after five minutes and expires at ten', async t => {
  const id = randomUUID()
  const token = randomUUID()
  const prior = randomUUID()
  const record = age => JSON.stringify({
    token, location, notifiedAt: Date.now() - age, lastReminderAt: Date.now() - age
  })
  const { get, pushes } = await scenario(t, {
    bindings: { BARK_URL_HIM: 'https://bark.invalid/him' },
    settings: {
      ['request:him:' + id]: record(301000),
      ['request:him:' + prior]: record(601000)
    }
  })
  const q = '?profile=him&id=' + prior
  const pending = await (await get('/api/check-status', '?profile=him&id=' + id)).json()
  assert.equal(pending.expiresAt - pending.notifiedAt, 600000)
  assert.equal(pending.phone, undefined)
  assert.equal((await get('/api/check-status', q)).status, 410)
  assert.equal((await get('/api/notify', q, { isRetry: true })).status, 410)
  assert.equal((await get('/api/owner-confirm', q + '&token=' + token, {})).status, 410)
  assert.equal((await get('/api/get-location', q + '&token=' + token)).status, 410)
  assert.equal(pushes.length, 0)
})
