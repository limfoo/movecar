const LANDING_ETAGS = {"him":"W/\"cc851f1d5647553a18c0cb4c3711e6c1c48270456747b9c7240f4aa43f074fe3\"","her":"W/\"3a56231346d7f42467c6b4ad3ba725bd5ce03440fdfd472b59f96dee1aed6428\""}

addEventListener('fetch', event => {
  const result = handleRequest(event.request).catch(() => errorResponse('Request failed', 500))
  event.respondWith(result)
  if (event.request.method === 'POST') event.waitUntil(result)
})

const ACTIVE_PROFILE_KEY = 'active_profile'
const REQUEST_LIFETIME = 600000
const FIRST_REMINDER_DELAY = 180000
const REMINDER_COOLDOWN = 60000
const PHONE_DELAY = 300000
const NO_LOCATION_DELAY = 30000
const BARK_DEADLINE = 8000
const KV_CACHE_SECONDS = 30
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }
const pendingWrites = new Map()

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...PRIVATE_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...headers }
  })
}

function errorResponse(error, status) {
  return json({ error }, status)
}

function html(profile, view, fields, status = 200) {
  const content = page(profile, view).replace(/@(map|noticeTitle|notice)\b/g, (_, key) => fields[key])
  return new Response(content, {
    status,
    headers: { ...PRIVATE_HEADERS, 'Content-Type': 'text/html; charset=utf-8' }
  })
}

function isDualProfile(profile) {
  return profile === 'him' || profile === 'her'
}

function matchesEtag(header, etag) {
  if (header === null) return false
  if (header === '*') return true
  for (const [, tag] of header.matchAll(/(?:^|,)\s*(?:W\/)?"([^"]*)"\s*(?=,|$)/g)) {
    if (tag === etag.slice(3, -1)) return true
  }
  return false
}

async function setting(name, profile) {
  const key = isDualProfile(profile) ? name + '_' + profile.toUpperCase() : name
  const value = globalThis[key] ?? await MOVE_CAR_STATUS.get(key, { cacheTtl: KV_CACHE_SECONDS })
  return value == null && profile === 'him' ? setting(name) : value
}

async function switchProfile(url) {
  const expectedKey = await setting('ADMIN_SWITCH_KEY')
  if (!expectedKey) return json({ success: false, error: 'ADMIN_SWITCH_KEY 未配置' }, 500)
  if (url.searchParams.get('key') !== expectedKey) return json({ success: false, error: '无效密钥' }, 403)
  const activeProfile = url.searchParams.get('profile')
  if (!isDualProfile(activeProfile)) return json({ success: false, error: 'Invalid profile' }, 400)
  await MOVE_CAR_STATUS.put(ACTIVE_PROFILE_KEY, activeProfile)
  return json({ success: true, activeProfile })
}

async function handleRequest(request) {
  const url = new URL(request.url)
  const path = url.pathname
  const method = request.method
  if (path === '/favicon.ico') return new Response(null, { status: 204, headers: PRIVATE_HEADERS })
  if (path === '/' && method === 'GET') {
    const activeProfile = await MOVE_CAR_STATUS.get(ACTIVE_PROFILE_KEY, { cacheTtl: KV_CACHE_SECONDS })
    const profile = isDualProfile(activeProfile) ? activeProfile : 'him'
    const etag = LANDING_ETAGS[profile]
    const headers = { ...PRIVATE_HEADERS, 'Cache-Control': 'private, no-cache', 'ETag': etag }
    if (matchesEtag(request.headers.get('If-None-Match'), etag)) {
      return new Response(null, { status: 304, headers })
    }
    return new Response(page(profile, 'requester'), {
      headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' }
    })
  }
  if (path === '/admin/switch' && method === 'GET') return switchProfile(url)

  const idParam = url.searchParams.get('id')
  const token = url.searchParams.get('token')
  const isStatus = path === '/api/check-status' && method === 'GET'
  const isLocation = path === '/api/get-location' && method === 'GET'
  const isNotify = path === '/api/notify' && method === 'POST'
  const isConfirm = path === '/api/owner-confirm' && method === 'POST'
  const isOwnerPage = path === '/owner-confirm' && method === 'GET'
  if (isStatus && idParam === null) {
    return json({ status: 'waiting', ownerLocation: null, notifiedAt: null, lastReminderAt: null })
  }
  if (isLocation && idParam === null && token === null) return errorResponse('No location', 404)
  if (!isStatus && !isLocation && !isNotify && !isConfirm && !isOwnerPage) return errorResponse('Not found', 404)

  const profile = url.searchParams.get('profile')
  if (isOwnerPage) return ownerPage(profile, idParam, token)
  if (!isDualProfile(profile)) return errorResponse('Invalid profile', 400)
  if ((idParam !== null || !isNotify) && !UUID.test(idParam || '')) return errorResponse('Invalid request ID', 400)
  const id = idParam !== null ? idParam.toLowerCase() : crypto.randomUUID()
  const key = `request:${profile}:${id}`

  if (isNotify) return notify(request, url, profile, id, key, idParam !== null)
  if (isStatus) {
    const { record, confirmation } = await readRequest(key)
    if (expired(record)) return errorResponse('Request expired', 410)
    const state = publicState(id, record, confirmation)
    if (!confirmation && state.serverNow - record.notifiedAt >= PHONE_DELAY) {
      const phone = await setting('PHONE_NUMBER', profile)
      if (phone) state.phone = phone
    }
    return json(state)
  }

  if (!UUID.test(token || '')) return errorResponse('Invalid owner token', 403)
  if (isConfirm) return confirm(request, key, token)
  const record = await MOVE_CAR_STATUS.get(key, { type: 'json', cacheTtl: KV_CACHE_SECONDS })
  const problem = checkOwner(record, token)
  if (problem) return problem
  return record.location ? json(withMapLinks(record.location)) : errorResponse('No location', 404)
}

async function ownerPage(profile, id, token) {
  const invalid = { noticeTitle: '确认链接无效', notice: '请从最新的挪车通知打开确认页。' }
  if (!isDualProfile(profile)) return html('him', 'notice', invalid, 403)
  if (!UUID.test(id || '') || !UUID.test(token || '')) return html(profile, 'notice', invalid, 403)
  const { record, confirmation } = await readRequest(`request:${profile}:${id.toLowerCase()}`)
  if (expired(record)) {
    return html(profile, 'notice', {
      noticeTitle: '未找到这条请求',
      notice: '如果刚收到通知，请稍后刷新。超过 10 分钟，请让对方重新扫码。<a href="">刷新页面</a>'
    }, 410)
  }
  if (record.token !== token) return html(profile, 'notice', invalid, 403)
  if (confirmation) {
    return html(profile, 'notice', { noticeTitle: '已确认挪车', notice: '你已确认这条请求，无需再次操作。' })
  }
  const point = parseLocation(record.location)
  if (!point) return html(profile, 'owner', { map: '<p id="mapHint">对方未共享位置。</p>' })
  const { amapUrl, appleUrl } = generateMapUrls(point.lat, point.lng)
  const map = `<p id="mapHint">对方已共享位置。</p><div id="mapArea" class="links">
    <a id="amapLink" rel="noreferrer" href="${amapUrl.replaceAll('&', '&amp;')}">高德地图</a>
    <a id="appleLink" rel="noreferrer" href="${appleUrl.replaceAll('&', '&amp;')}">Apple 地图</a>
  </div>`
  return html(profile, 'owner', { map })
}

async function readRequest(key) {
  const confirmationKey = `${key}:confirmation`
  const entries = await MOVE_CAR_STATUS.get([key, confirmationKey], { type: 'json', cacheTtl: KV_CACHE_SECONDS })
  return { record: entries.get(key), confirmation: entries.get(confirmationKey) }
}

function expired(record) {
  return !record || Date.now() >= record.notifiedAt + REQUEST_LIFETIME
}

function writeRecord(key, value, notifiedAt) {
  const remaining = Math.ceil((notifiedAt + REQUEST_LIFETIME - Date.now()) / 1000)
  // KV requires at least 60 seconds. Reads enforce the exact request deadline.
  return MOVE_CAR_STATUS.put(key, JSON.stringify(value), { expirationTtl: Math.max(60, remaining) })
}

async function withRequestWrite(key, operation) {
  while (pendingWrites.has(key)) await pendingWrites.get(key)
  let release
  pendingWrites.set(key, new Promise(resolve => { release = resolve }))
  try {
    return await operation()
  } finally {
    pendingWrites.delete(key)
    release()
  }
}

function publicState(id, record, confirmation) {
  return {
    id,
    status: confirmation ? 'confirmed' : 'waiting',
    notifiedAt: record.notifiedAt,
    expiresAt: record.notifiedAt + REQUEST_LIFETIME,
    lastReminderAt: record.lastReminderAt,
    serverNow: Date.now(),
    ownerLocation: confirmation?.location
      ? { ...withMapLinks(confirmation.location), timestamp: confirmation.timestamp }
      : null
  }
}

async function readBody(request) {
  const body = await request.json().catch(() => null)
  return body && typeof body === 'object' && !Array.isArray(body) ? body : null
}

function parseLocation(location) {
  if (location == null) return null
  const { lat, lng } = location
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) return undefined
  return { lat, lng }
}

function checkOwner(record, token) {
  if (expired(record)) return errorResponse('Request expired', 410)
  if (record.token !== token) return errorResponse('Invalid owner token', 403)
  return null
}

async function confirm(request, key, token) {
  const body = await readBody(request)
  if (!body) return errorResponse('Invalid request body', 400)
  const location = parseLocation(body.location)
  if (location === undefined) return errorResponse('Invalid location', 400)

  return withRequestWrite(key, async () => {
    const { record, confirmation } = await readRequest(key)
    const problem = checkOwner(record, token)
    if (problem) return problem
    if (!confirmation) {
      await writeRecord(`${key}:confirmation`, { location, timestamp: Date.now() }, record.notifiedAt)
    }
    return json({ success: true })
  })
}

async function notify(request, url, profile, id, key, hasId) {
  const body = await readBody(request)
  if (!body || (body.message != null && typeof body.message !== 'string')
    || (body.isRetry !== undefined && typeof body.isRetry !== 'boolean')) {
    return errorResponse('Invalid request body', 400)
  }
  const location = parseLocation(body.location)
  if (location === undefined) return errorResponse('Invalid location', 400)
  if (body.isRetry && !hasId) return errorResponse('Invalid request ID', 400)

  return withRequestWrite(key, async () => {
    const { record, confirmation } = hasId ? await readRequest(key) : {}
    if ((record || body.isRetry) && expired(record)) return errorResponse('Request expired', 410)
    if (record && !body.isRetry) return json({ success: true, ...publicState(id, record, confirmation) })
    if (body.isRetry) {
      if (confirmation) return json({ error: 'Request confirmed', ...publicState(id, record, confirmation) }, 409)
      const nextReminderAt = Math.max(record.notifiedAt + FIRST_REMINDER_DELAY, record.lastReminderAt + REMINDER_COOLDOWN)
      const seconds = Math.ceil((nextReminderAt - Date.now()) / 1000)
      if (seconds > 0) return json({ error: 'Reminder cooldown' }, 429, { 'Retry-After': String(seconds) })
    }

    const barkUrl = await setting('BARK_URL', profile)
    if (!barkUrl) return json({ success: false, error: 'Bark unavailable' }, 503)
    const notification = record || {
      origin: url.origin,
      token: crypto.randomUUID(),
      location
    }
    const message = body.isRetry
      ? '再次通知：请尽快挪车'
      : (body.message || '').replace(/\s+/g, ' ').trim().slice(0, 140).replace(/[\uD800-\uDFFF]/gu, '\uFFFD')
        || '车旁有人等待'
    if (!record && !location) await new Promise(resolve => setTimeout(resolve, NO_LOCATION_DELAY))
    const delivered = await sendBark(barkUrl, profile, id, notification, message)
    if (!delivered) return json({ success: false, error: 'Bark notification failed' }, 502)

    const now = Date.now()
    notification.notifiedAt ??= now
    notification.lastReminderAt = now
    if (expired(notification)) return errorResponse('Request expired', 410)
    await writeRecord(key, notification, notification.notifiedAt)
    return json({ success: true, ...publicState(id, notification, null) })
  })
}

async function sendBark(barkUrl, profile, id, notification, message) {
  try {
    const callback = new URL('/owner-confirm', notification.origin)
    callback.searchParams.set('id', id)
    callback.searchParams.set('token', notification.token)
    callback.searchParams.set('profile', profile)

    const body = [
      '🚗 挪车请求',
      `💬 留言: ${message}`,
      notification.location ? '📍 已附带位置信息，点击查看' : '⚠️ 未提供位置信息'
    ].join('\n')
    const push = new URL(barkUrl)
    push.pathname = `${push.pathname.replace(/\/+$/, '')}/挪车请求/${encodeURIComponent(body)}`
    for (const [key, value] of Object.entries({
      group: 'MoveCar',
      level: 'critical',
      call: '1',
      sound: 'minuet',
      icon: 'https://cdn-icons-png.flaticon.com/512/741/741407.png',
      url: callback.href
    })) {
      push.searchParams.set(key, value)
    }

    const response = await fetch(push.href, { redirect: 'manual', signal: AbortSignal.timeout(BARK_DEADLINE) })
    return response.ok && (await response.json())?.code === 200
  } catch {
    return false
  }
}

function withMapLinks(location) {
  return { ...location, ...generateMapUrls(location.lat, location.lng) }
}

// WGS-84 转 GCJ-02 (中国国测局坐标系)
function wgs84ToGcj02(lat, lng) {
  const a = 6378245.0
  const ee = 0.00669342162296594323

  if (outOfChina(lat, lng)) return { lat, lng }

  let dLat = transformLat(lng - 105.0, lat - 35.0)
  let dLng = transformLng(lng - 105.0, lat - 35.0)
  const radLat = lat / 180.0 * Math.PI
  let magic = Math.sin(radLat)
  magic = 1 - ee * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / ((a * (1 - ee)) / (magic * sqrtMagic) * Math.PI)
  dLng = (dLng * 180.0) / (a / sqrtMagic * Math.cos(radLat) * Math.PI)
  return { lat: lat + dLat, lng: lng + dLng }
}

function outOfChina(lat, lng) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(y * Math.PI) + 40.0 * Math.sin(y / 3.0 * Math.PI)) * 2.0 / 3.0
  ret += (160.0 * Math.sin(y / 12.0 * Math.PI) + 320 * Math.sin(y * Math.PI / 30.0)) * 2.0 / 3.0
  return ret
}

function transformLng(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += (20.0 * Math.sin(6.0 * x * Math.PI) + 20.0 * Math.sin(2.0 * x * Math.PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(x * Math.PI) + 40.0 * Math.sin(x / 3.0 * Math.PI)) * 2.0 / 3.0
  ret += (150.0 * Math.sin(x / 12.0 * Math.PI) + 300.0 * Math.sin(x / 30.0 * Math.PI)) * 2.0 / 3.0
  return ret
}

function generateMapUrls(lat, lng) {
  const gcj = wgs84ToGcj02(lat, lng)
  return {
    amapUrl: `https://uri.amap.com/marker?position=${gcj.lng},${gcj.lat}&name=位置`,
    appleUrl: `https://maps.apple.com/?ll=${gcj.lat},${gcj.lng}&q=位置`
  }
}

const palettes = {"blue":":root{--ink: #102347;--muted: #536582;--accent: #1556d6;--bright: #246bf1;--deep: #1046c8;--tint: #edf4ff;--line: #dbe5f5;--field: #f8faff;--sky: #f6faff;--horizon: #d1e5ff;--shadow: #236ced33}","pink":":root{--ink: #471c38;--muted: #79546c;--accent: #b51c64;--bright: #d62972;--deep: #aa1556;--tint: #ffedf4;--line: #f3d9e6;--field: #fff8fb;--sky: #fff7fa;--horizon: #ffd4e7;--shadow: #d434752a}"}
const car = "<svg id=\"car\" viewBox=\"0 0 400 175\" role=\"img\" aria-label=\"银灰色理想 i6\"><defs><radialGradient id=\"shade\"><stop stop-color=\"#10131c\"/><stop offset=\".46\" stop-color=\"#10131c\" stop-opacity=\".84\"/><stop offset=\"1\" stop-color=\"#15223c\" stop-opacity=\"0\"/></radialGradient></defs><g fill=\"url(#shade)\" transform=\"rotate(1.6 204 148)\"><ellipse cx=\"198\" cy=\"147\" rx=\"195\" ry=\"20\" opacity=\".22\"/><ellipse cx=\"196\" cy=\"140\" rx=\"192\" ry=\"16\"/><ellipse cx=\"63\" cy=\"154\" rx=\"36\" ry=\"4\" opacity=\".36\"/><ellipse cx=\"250\" cy=\"155\" rx=\"44\" ry=\"5\" opacity=\".36\"/><ellipse cx=\"330\" cy=\"147\" rx=\"38\" ry=\"5\" opacity=\".36\"/></g><image href=\"data:image/webp;base64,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\" x=\"11\" y=\"9\" width=\"378\" height=\"151.2\"/><g id=\"beam\" opacity=\"0\" fill=\"none\" stroke-linecap=\"round\"><path stroke=\"#b1f6ff\" stroke-width=\"5\" opacity=\".5\" d=\"M242 60q47 2 86 1.6\"/><path stroke=\"white\" stroke-width=\"1.5\" d=\"M242 60q47 2 86 1.6\"/></g></svg>"

function renderPage(html, profile) {
  const pink = profile === 'her'
  return html.replace('@profile', profile).replace('@theme', pink ? '#b83280' : '#121a2f')
    .replace('@palette', pink ? palettes.pink : palettes.blue).replace('@car', car)
}

function page(profile, view) {
  const html = view === 'notice' ? "<!doctype html><html lang=\"zh-CN\" data-profile=\"@profile\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"@theme\"><meta name=\"referrer\" content=\"no-referrer\"><link rel=\"icon\" href=\"data:,\"><title>@noticeTitle · MoveCar</title><style>@palette:root{--out: cubic-bezier(.22,1,.36,1);--spring: cubic-bezier(.34,1.28,.64,1);--gap: clamp(16px,3.4vh,30px);color:var(--ink);background:var(--tint);font:16px/1.5 PingFang SC,Noto Sans CJK SC,Microsoft YaHei,sans-serif;-webkit-text-size-adjust:100%}*{box-sizing:border-box}[hidden]{display:none!important}body,h1,h2,p{margin:0}main{max-width:500px;min-height:100vh;min-height:100svh;margin:auto;background:#fff;overflow:hidden}header{padding:calc(var(--gap) + env(safe-area-inset-top)) 0 35px;text-align:center;background:linear-gradient(var(--sky),var(--horizon))}.row,.brand,.brand b,.brand span,.primary,a{display:flex;align-items:center;gap:8px}.row,.brand{justify-content:space-between}.brand{padding:0 6%;margin-bottom:var(--gap)}.brand b{font:italic 900 21px Arial,sans-serif;letter-spacing:-1px}.brand span{color:var(--muted);font-size:13px;gap:5px}h1{font-size:clamp(28px,8.4vw,35px);line-height:1.3;letter-spacing:.02em;outline:none}#car{display:block;width:100%;height:clamp(90px,21vh,201px);margin:4px 0 8px}article{position:relative;margin-top:-32px;padding:var(--gap) 6% max(24px,env(safe-area-inset-bottom));border-radius:30px 30px 0 0;background:#fff}h2,label{font-size:17px;font-weight:700}button,textarea,input,a{padding:0;margin:0;font:inherit;color:inherit;border:none;-webkit-tap-highlight-color:transparent}button,a,.location,input{cursor:pointer;touch-action:manipulation}button,a{transition:transform .24s var(--out),background-color .15s,color .15s}button:enabled:active,a:active{transform:scale(.97);transition-duration:70ms}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}small,p{font-size:14px;color:var(--muted)}.location{margin:var(--gap) 0;gap:12px;min-height:52px}.location span{flex:1}.location small{display:block;margin-top:3px;font-size:13px;font-weight:400}input{appearance:none;-webkit-appearance:none;width:48px;height:29px;padding:3px;background:#7586a0;border-radius:20px;transition:background-color .18s}input:before{content:\"\";display:block;width:23px;height:23px;background:#fff;border-radius:50%;transition:transform .24s var(--spring)}input:checked{background:var(--accent)}input:checked:before{transform:translate(19px)}.primary,a{width:100%;min-height:56px;justify-content:center;background:linear-gradient(165deg,var(--bright),var(--deep));box-shadow:0 5px 10px var(--shadow);border-radius:16px;font-size:17px;font-weight:700;text-decoration:none;color:#fff}.primary:disabled{color:var(--muted);background:var(--tint);box-shadow:none;cursor:default}#error:not(:empty){margin-top:16px;color:#ad2133;text-align:center}.result{text-align:center}.result p{font-size:16px}.check{display:block;margin:4px auto 18px}.links{display:flex;gap:12px;margin-top:20px}.links a{flex:1;min-height:50px;font-size:16px}.links a+a{background:var(--ink);box-shadow:none}#mapHint,#doneMsg p{margin-top:8px}.result p a{margin-top:20px}@media(max-height:720px){:root{--gap: 16px }.brand{margin-bottom:12px}#car{height:17vh}}@media(max-height:610px){:root{--gap: 12px }#car{height:15vh}.brand{margin-bottom:8px}.primary{min-height:50px}}@media(min-width:760px),(min-width:560px)and (max-height:540px){body{display:grid;place-items:center;min-height:100vh;padding:32px}main{width:100%;max-width:960px;min-height:490px;display:grid;grid-template-columns:1fr 1fr;border-radius:34px;box-shadow:0 24px 70px #20396214}header{display:flex;flex-direction:column;justify-content:center;padding:32px 0 64px}.brand{margin-bottom:auto}h1{margin-top:32px}#car{margin:24px 0 auto;height:auto}article{align-self:center;margin:0;padding:clamp(24px,3.5vw,44px)}}@media(min-width:560px)and (max-height:540px){body{padding:12px max(16px,env(safe-area-inset-left),env(safe-area-inset-right))}main{min-height:0;grid-template-columns:1fr minmax(310px,1fr);border-radius:24px}.brand{flex-wrap:wrap;row-gap:8px}header{padding:16px 0}h1{margin-top:16px;font-size:28px}#car{height:auto;margin:12px 0 auto}article{padding:14px 18px}}@media(prefers-reduced-motion:no-preference){.result{animation:rise .26s var(--out)}.check path{stroke-dasharray:1;animation:draw .38s var(--out) both}#car.sent #beam{animation:light .56s ease-out}@keyframes rise{0%{opacity:.45;transform:translateY(7px)}}@keyframes draw{0%{stroke-dashoffset:1}}@keyframes light{0%,to{opacity:0}35%{opacity:1}}}@media(prefers-reduced-motion:reduce){*,*:before,*:after{transition:none!important;animation:none!important}}</style></head><body><main><header><div class=\"brand\"><b><svg aria-hidden=\"true\" viewBox=\"0 0 29 17\" width=\"29\"><path fill=\"var(--accent)\" d=\"M0 17 8 0h7L7 17zm10 0 8-17h7l-8 17zm10 0 6-13 3 13Z\"/></svg>MoveCar</b><span><svg aria-hidden=\"true\" width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"><path d=\"M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6\"/></svg>仅本次请求可见</span></div><h1 id=\"title\" aria-live=\"polite\" tabindex=\"-1\">@noticeTitle</h1>@car</header><article><section class=\"result\"><p>@notice</p></section><p id=\"error\" role=\"alert\"></p></article></main></body></html>"
    : view === 'owner' ? "<!doctype html><html lang=\"zh-CN\" data-profile=\"@profile\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"@theme\"><meta name=\"referrer\" content=\"no-referrer\"><link rel=\"icon\" href=\"data:,\"><title>收到挪车请求 · MoveCar</title><style>@palette:root{--out: cubic-bezier(.22,1,.36,1);--spring: cubic-bezier(.34,1.28,.64,1);--gap: clamp(16px,3.4vh,30px);color:var(--ink);background:var(--tint);font:16px/1.5 PingFang SC,Noto Sans CJK SC,Microsoft YaHei,sans-serif;-webkit-text-size-adjust:100%}*{box-sizing:border-box}[hidden]{display:none!important}body,h1,h2,p{margin:0}main{max-width:500px;min-height:100vh;min-height:100svh;margin:auto;background:#fff;overflow:hidden}header{padding:calc(var(--gap) + env(safe-area-inset-top)) 0 35px;text-align:center;background:linear-gradient(var(--sky),var(--horizon))}.row,.brand,.brand b,.brand span,.primary,a{display:flex;align-items:center;gap:8px}.row,.brand{justify-content:space-between}.brand{padding:0 6%;margin-bottom:var(--gap)}.brand b{font:italic 900 21px Arial,sans-serif;letter-spacing:-1px}.brand span{color:var(--muted);font-size:13px;gap:5px}h1{font-size:clamp(28px,8.4vw,35px);line-height:1.3;letter-spacing:.02em;outline:none}#car{display:block;width:100%;height:clamp(90px,21vh,201px);margin:4px 0 8px}article{position:relative;margin-top:-32px;padding:var(--gap) 6% max(24px,env(safe-area-inset-bottom));border-radius:30px 30px 0 0;background:#fff}h2,label{font-size:17px;font-weight:700}button,textarea,input,a{padding:0;margin:0;font:inherit;color:inherit;border:none;-webkit-tap-highlight-color:transparent}button,a,.location,input{cursor:pointer;touch-action:manipulation}button,a{transition:transform .24s var(--out),background-color .15s,color .15s}button:enabled:active,a:active{transform:scale(.97);transition-duration:70ms}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}small,p{font-size:14px;color:var(--muted)}.location{margin:var(--gap) 0;gap:12px;min-height:52px}.location span{flex:1}.location small{display:block;margin-top:3px;font-size:13px;font-weight:400}input{appearance:none;-webkit-appearance:none;width:48px;height:29px;padding:3px;background:#7586a0;border-radius:20px;transition:background-color .18s}input:before{content:\"\";display:block;width:23px;height:23px;background:#fff;border-radius:50%;transition:transform .24s var(--spring)}input:checked{background:var(--accent)}input:checked:before{transform:translate(19px)}.primary,a{width:100%;min-height:56px;justify-content:center;background:linear-gradient(165deg,var(--bright),var(--deep));box-shadow:0 5px 10px var(--shadow);border-radius:16px;font-size:17px;font-weight:700;text-decoration:none;color:#fff}.primary:disabled{color:var(--muted);background:var(--tint);box-shadow:none;cursor:default}#error:not(:empty){margin-top:16px;color:#ad2133;text-align:center}.result{text-align:center}.result p{font-size:16px}.check{display:block;margin:4px auto 18px}.links{display:flex;gap:12px;margin-top:20px}.links a{flex:1;min-height:50px;font-size:16px}.links a+a{background:var(--ink);box-shadow:none}#mapHint,#doneMsg p{margin-top:8px}.result p a{margin-top:20px}@media(max-height:720px){:root{--gap: 16px }.brand{margin-bottom:12px}#car{height:17vh}}@media(max-height:610px){:root{--gap: 12px }#car{height:15vh}.brand{margin-bottom:8px}.primary{min-height:50px}}@media(min-width:760px),(min-width:560px)and (max-height:540px){body{display:grid;place-items:center;min-height:100vh;padding:32px}main{width:100%;max-width:960px;min-height:490px;display:grid;grid-template-columns:1fr 1fr;border-radius:34px;box-shadow:0 24px 70px #20396214}header{display:flex;flex-direction:column;justify-content:center;padding:32px 0 64px}.brand{margin-bottom:auto}h1{margin-top:32px}#car{margin:24px 0 auto;height:auto}article{align-self:center;margin:0;padding:clamp(24px,3.5vw,44px)}}@media(min-width:560px)and (max-height:540px){body{padding:12px max(16px,env(safe-area-inset-left),env(safe-area-inset-right))}main{min-height:0;grid-template-columns:1fr minmax(310px,1fr);border-radius:24px}.brand{flex-wrap:wrap;row-gap:8px}header{padding:16px 0}h1{margin-top:16px;font-size:28px}#car{height:auto;margin:12px 0 auto}article{padding:14px 18px}}@media(prefers-reduced-motion:no-preference){.result{animation:rise .26s var(--out)}.check path{stroke-dasharray:1;animation:draw .38s var(--out) both}#car.sent #beam{animation:light .56s ease-out}@keyframes rise{0%{opacity:.45;transform:translateY(7px)}}@keyframes draw{0%{stroke-dashoffset:1}}@keyframes light{0%,to{opacity:0}35%{opacity:1}}}@media(prefers-reduced-motion:reduce){*,*:before,*:after{transition:none!important;animation:none!important}}</style></head><body><main><header><div class=\"brand\"><b><svg aria-hidden=\"true\" viewBox=\"0 0 29 17\" width=\"29\"><path fill=\"var(--accent)\" d=\"M0 17 8 0h7L7 17zm10 0 8-17h7l-8 17zm10 0 6-13 3 13Z\"/></svg>MoveCar</b><span><svg aria-hidden=\"true\" width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"><path d=\"M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6\"/></svg>仅本次请求可见</span></div><h1 id=\"title\" aria-live=\"polite\" tabindex=\"-1\">收到挪车请求</h1>@car</header><article><section id=\"mainView\"><h2>请求者的位置</h2>@map<label class=\"location row\"><svg width=\"24\" height=\"26\" viewBox=\"0 0 24 26\" stroke=\"var(--accent)\" stroke-width=\"2\" fill=\"none\" aria-hidden=\"true\"><path d=\"M21 11Q21 16 12 24 3 16 3 11a9 9 0 1 1 18 0Z\"/><circle cx=\"12\" cy=\"11\" r=\"3\"/></svg><span><strong id=\"locTitle\">共享我的位置</strong><small id=\"locStatus\" role=\"status\">仅在确认时分享一次</small></span><input type=\"checkbox\" id=\"locationToggle\" role=\"switch\" aria-labelledby=\"locTitle\" aria-describedby=\"locStatus\"></label><button class=\"primary\" id=\"confirmBtn\">我已知晓，正在前往</button></section><section id=\"doneMsg\" class=\"result\" hidden><svg class=\"check\" aria-hidden=\"true\" width=\"70\" height=\"70\" viewBox=\"0 0 52 52\"><circle cx=\"26\" cy=\"26\" r=\"26\" fill=\"var(--tint)\"/><path d=\"m14 26 8 8 16-17\" pathLength=\"1\" fill=\"none\" stroke=\"var(--accent)\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg><h2>已告知对方你正在赶来</h2><p>请注意安全，停车后再操作手机。</p></section><p id=\"error\" role=\"alert\"></p><noscript>请开启 JavaScript 后重新打开本页。</noscript></article></main><script>(()=>{const o=t=>document.getElementById(t),g=o(\"title\"),p=o(\"error\"),y=o(\"mainView\");function s(t,n){t.textContent!==n&&(t.textContent=n)}function m(t,n){t.hidden===n&&(t.hidden=!n)}function T(t){g.textContent!==t&&(g.textContent=t,g.focus({preventScroll:!0}))}function x(t){return t&&Number.isFinite(t.lat)&&Math.abs(t.lat)<=90&&Number.isFinite(t.lng)&&Math.abs(t.lng)<=180}function B(t,n){const a=o(\"locationToggle\"),i=o(\"locStatus\"),d=i.textContent,e={point:null,pending:!1,reset:h};let r=0,u;function h(){r++,clearTimeout(u),a.checked=!1,e.point=null,e.pending=!1,s(i,d),t(e)}return a.checked=!1,a.addEventListener(\"change\",()=>{if(!a.checked){h();return}const U=++r;e.point=null,e.pending=!0,s(i,\"正在获取位置…\"),t(e);function f(c){U===r&&(r++,clearTimeout(u),e.point=c,e.pending=!1,a.checked=!!c,s(i,c?\"已获取位置，本次提交时会共享。\":\"未获取到位置。\"+n),t(e))}u=setTimeout(()=>f(null),8e3);try{navigator.geolocation.getCurrentPosition(({coords:c})=>{const b={lat:c.latitude,lng:c.longitude};f(x(b)?b:null)},()=>f(null),{timeout:8e3})}catch{f(null)}}),e}async function C(t,n,a=1e4,i=new AbortController){const d=setTimeout(()=>i.abort(),a);try{const e={signal:i.signal,mode:\"same-origin\",redirect:\"error\"};n&&(e.method=\"POST\",e.headers={\"Content-Type\":\"application/json\"},e.body=JSON.stringify(n));const r=await fetch(t,e),u=await r.json().catch(()=>null);return{response:r,data:u}}finally{clearTimeout(d)}}const l=o(\"confirmBtn\"),w=o(\"locationToggle\"),k=B(t=>{l.disabled=t.pending},\"仍可确认挪车。\");l.addEventListener(\"click\",async()=>{if(!l.disabled){l.disabled=!0,w.disabled=!0,s(l,\"正在确认…\"),s(p,\"\");try{const{response:t,data:n}=await C(\"/api/owner-confirm\"+location.search,{location:k.point});if(t.status===400||t.status===403||t.status===410){const a=t.status===410;m(y,!1),s(p,a?\"请打开最新的挪车通知。\":\"请从挪车通知打开确认页。\"),T(a?\"请求已过期\":\"确认链接无效\");return}if(!t.ok||n?.success!==!0)throw new Error;m(y,!1),k.reset(),m(o(\"doneMsg\"),!0),T(\"已确认挪车\")}catch{w.disabled=!1,l.disabled=!1,s(l,\"我已知晓，正在前往\"),s(p,\"暂时无法确认是否已送达，请再次点击确认。\")}}});})();</script></body></html>"
    : "<!doctype html><html lang=\"zh-CN\" data-profile=\"@profile\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"@theme\"><meta name=\"referrer\" content=\"no-referrer\"><link rel=\"icon\" href=\"data:,\"><title>呼叫车主挪车 · MoveCar</title><style>@palette:root{--out: cubic-bezier(.22,1,.36,1);--spring: cubic-bezier(.34,1.28,.64,1);--gap: clamp(16px,3.4vh,30px);color:var(--ink);background:var(--tint);font:16px/1.5 PingFang SC,Noto Sans CJK SC,Microsoft YaHei,sans-serif;-webkit-text-size-adjust:100%}*{box-sizing:border-box}[hidden]{display:none!important}body,h1,h2,p{margin:0}main{max-width:500px;min-height:100vh;min-height:100svh;margin:auto;background:#fff;overflow:hidden}header{padding:calc(var(--gap) + env(safe-area-inset-top)) 0 35px;text-align:center;background:linear-gradient(var(--sky),var(--horizon))}.row,.brand,.brand b,.brand span,.primary,a{display:flex;align-items:center;gap:8px}.row,.brand{justify-content:space-between}.brand{padding:0 6%;margin-bottom:var(--gap)}.brand b{font:italic 900 21px Arial,sans-serif;letter-spacing:-1px}.brand span{color:var(--muted);font-size:13px;gap:5px}h1{font-size:clamp(28px,8.4vw,35px);line-height:1.3;letter-spacing:.02em;outline:none}#car{display:block;width:100%;height:clamp(90px,21vh,201px);margin:4px 0 8px}article{position:relative;margin-top:-32px;padding:var(--gap) 6% max(24px,env(safe-area-inset-bottom));border-radius:30px 30px 0 0;background:#fff}h2,label{font-size:17px;font-weight:700}button,textarea,input,a{padding:0;margin:0;font:inherit;color:inherit;border:none;-webkit-tap-highlight-color:transparent}button,a,.location,input{cursor:pointer;touch-action:manipulation}button,a{transition:transform .24s var(--out),background-color .15s,color .15s}button:enabled:active,a:active{transform:scale(.97);transition-duration:70ms}:focus-visible{outline:3px solid var(--accent);outline-offset:3px}small,p{font-size:14px;color:var(--muted)}.location{margin:var(--gap) 0;gap:12px;min-height:52px}.location span{flex:1}.location small{display:block;margin-top:3px;font-size:13px;font-weight:400}input{appearance:none;-webkit-appearance:none;width:48px;height:29px;padding:3px;background:#7586a0;border-radius:20px;transition:background-color .18s}input:before{content:\"\";display:block;width:23px;height:23px;background:#fff;border-radius:50%;transition:transform .24s var(--spring)}input:checked{background:var(--accent)}input:checked:before{transform:translate(19px)}.primary,a{width:100%;min-height:56px;justify-content:center;background:linear-gradient(165deg,var(--bright),var(--deep));box-shadow:0 5px 10px var(--shadow);border-radius:16px;font-size:17px;font-weight:700;text-decoration:none;color:#fff}.primary:disabled{color:var(--muted);background:var(--tint);box-shadow:none;cursor:default}#error:not(:empty){margin-top:16px;color:#ad2133;text-align:center}.result{text-align:center}.result p{font-size:16px}.check{display:block;margin:4px auto 18px}.links{display:flex;gap:12px;margin-top:20px}.links a{flex:1;min-height:50px;font-size:16px}.links a+a{background:var(--ink);box-shadow:none}#mapHint,#doneMsg p{margin-top:8px}.result p a{margin-top:20px}@media(max-height:720px){:root{--gap: 16px }.brand{margin-bottom:12px}#car{height:17vh}}@media(max-height:610px){:root{--gap: 12px }#car{height:15vh}.brand{margin-bottom:8px}.primary{min-height:50px}}@media(min-width:760px),(min-width:560px)and (max-height:540px){body{display:grid;place-items:center;min-height:100vh;padding:32px}main{width:100%;max-width:960px;min-height:490px;display:grid;grid-template-columns:1fr 1fr;border-radius:34px;box-shadow:0 24px 70px #20396214}header{display:flex;flex-direction:column;justify-content:center;padding:32px 0 64px}.brand{margin-bottom:auto}h1{margin-top:32px}#car{margin:24px 0 auto;height:auto}article{align-self:center;margin:0;padding:clamp(24px,3.5vw,44px)}}@media(min-width:560px)and (max-height:540px){body{padding:12px max(16px,env(safe-area-inset-left),env(safe-area-inset-right))}main{min-height:0;grid-template-columns:1fr minmax(310px,1fr);border-radius:24px}.brand{flex-wrap:wrap;row-gap:8px}header{padding:16px 0}h1{margin-top:16px;font-size:28px}#car{height:auto;margin:12px 0 auto}article{padding:14px 18px}}@media(prefers-reduced-motion:no-preference){.result{animation:rise .26s var(--out)}.check path{stroke-dasharray:1;animation:draw .38s var(--out) both}#car.sent #beam{animation:light .56s ease-out}@keyframes rise{0%{opacity:.45;transform:translateY(7px)}}@keyframes draw{0%{stroke-dashoffset:1}}@keyframes light{0%,to{opacity:0}35%{opacity:1}}}@media(prefers-reduced-motion:reduce){*,*:before,*:after{transition:none!important;animation:none!important}}.chips{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:14px 0 12px}.chips button{color:var(--accent);background:var(--tint);border-radius:12px;font-weight:600;font-size:clamp(13px,3.6vw,15px);min-height:44px}.chips [aria-pressed=true]{background:var(--accent);color:#fff}textarea{width:100%;display:block;resize:vertical;border:1px solid var(--line);border-radius:16px;background:var(--field);height:clamp(74px,13vh,115px);padding:13px}textarea::placeholder{color:var(--muted)}#clock{position:relative;display:grid;place-content:center;width:172px;aspect-ratio:1;margin:16px auto;color:var(--accent)}#clock svg{position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%}#digits{font:700 38px/1.2 Arial,sans-serif;font-variant-numeric:tabular-nums;overflow:hidden}#digits span{display:inline-block;animation:digit .22s var(--out)}@keyframes digit{0%{opacity:.4;transform:translateY(-.25em)}}#meter{transition:stroke-dashoffset .5s var(--out)}#clockLabel{font-size:12px;margin-top:3px}#note{white-space:pre-wrap;overflow-wrap:anywhere;margin:20px 0 0;padding:14px;text-align:left;border-radius:15px;background:var(--field)}#actionCard{margin-top:var(--gap)}#phoneBtn{margin-top:12px;background:var(--ink);box-shadow:none}@media(max-height:720px){.chips{margin:10px 0}textarea{height:76px}#clock{width:144px}}@media(max-height:610px){textarea{height:66px;padding:8px}#clock{width:130px;margin:8px auto}}@media(pointer:coarse){textarea{resize:none}}@media(min-width:560px)and (max-width:920px){.chips button{font-size:13px}}</style></head><body><main><header><div class=\"brand\"><b><svg aria-hidden=\"true\" viewBox=\"0 0 29 17\" width=\"29\"><path fill=\"var(--accent)\" d=\"M0 17 8 0h7L7 17zm10 0 8-17h7l-8 17zm10 0 6-13 3 13Z\"/></svg>MoveCar</b><span><svg aria-hidden=\"true\" width=\"17\" height=\"17\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"><path d=\"M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6\"/></svg>无需提供手机号</span></div><h1 id=\"title\" aria-live=\"polite\" tabindex=\"-1\">呼叫车主挪车</h1>@car</header><article><section id=\"mainView\"><div class=\"row\"><label for=\"msgInput\">给车主留言</label><small>选填</small></div><div class=\"chips\" id=\"chips\" role=\"group\" aria-label=\"快捷留言\"><button aria-pressed=\"false\" data-text=\"您好，您的车挡住我了，麻烦挪一下。\">挡住通道</button><button aria-pressed=\"false\" data-text=\"我就在车旁，麻烦尽快处理，谢谢。\">我在现场</button><button aria-pressed=\"false\" data-text=\"电话暂时联系不上，看到后请过来挪一下车。\">联系不上</button><button aria-pressed=\"false\" data-text=\"您好，这里暂时不能停车，麻烦挪一下。\">临停提醒</button></div><textarea id=\"msgInput\" maxlength=\"140\" rows=\"3\" placeholder=\"可以补充车位号或附近的地标\"></textarea><label class=\"location row\"><svg width=\"24\" height=\"26\" viewBox=\"0 0 24 26\" stroke=\"var(--accent)\" stroke-width=\"2\" fill=\"none\" aria-hidden=\"true\"><path d=\"M21 11Q21 16 12 24 3 16 3 11a9 9 0 1 1 18 0Z\"/><circle cx=\"12\" cy=\"11\" r=\"3\"/></svg><span><strong id=\"locTitle\">共享我的位置</strong><small id=\"locStatus\" role=\"status\">共享即发，否则延迟 30 秒</small></span><input type=\"checkbox\" id=\"locationToggle\" role=\"switch\" aria-labelledby=\"locTitle\" aria-describedby=\"locStatus\"></label><button class=\"primary\" id=\"notifyBtn\"><svg width=\"21\" height=\"21\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M5 11a7 7 0 1 1 14 0q0 4 2 6H3q2-2 2-6Zm5 9q2 2 4 0M12 2v2\"/></svg><span id=\"verb\">通知车主</span></button></section><section id=\"successView\" class=\"result\" hidden><p id=\"waitingText\" role=\"status\"></p><div id=\"clock\" role=\"timer\" aria-labelledby=\"clockLabel\"><svg viewBox=\"0 0 120 120\" fill=\"none\" aria-hidden=\"true\"><circle cx=\"60\" cy=\"60\" r=\"55\" stroke=\"currentColor\" stroke-opacity=\".24\" stroke-dasharray=\"1 5\"/><circle cx=\"60\" cy=\"60\" r=\"48\" stroke=\"var(--tint)\" stroke-width=\"4\"/><circle id=\"meter\" cx=\"60\" cy=\"60\" r=\"48\" pathLength=\"100\" stroke=\"currentColor\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-dasharray=\"100\" transform=\"rotate(-90 60 60)\"/></svg><div id=\"digits\"></div><small id=\"clockLabel\"></small></div><blockquote id=\"note\" hidden></blockquote><div id=\"actionCard\" hidden><button class=\"primary\" id=\"retryBtn\" disabled>再次通知车主</button><a id=\"phoneBtn\" class=\"primary\" hidden>直接拨打电话</a></div></section><section id=\"ownerFeedback\" class=\"result\" hidden><svg class=\"check\" aria-hidden=\"true\" width=\"70\" height=\"70\" viewBox=\"0 0 52 52\"><circle cx=\"26\" cy=\"26\" r=\"26\" fill=\"var(--tint)\"/><path d=\"m14 26 8 8 16-17\" pathLength=\"1\" fill=\"none\" stroke=\"var(--accent)\" stroke-width=\"4\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg><p id=\"feedbackText\"></p><div id=\"ownerMapLinks\" class=\"links\" hidden><a id=\"ownerAmapLink\" rel=\"noreferrer\">高德地图</a><a id=\"ownerAppleLink\" rel=\"noreferrer\">Apple 地图</a></div></section><p id=\"error\" role=\"alert\"></p><noscript>请开启 JavaScript 后重新打开本页。</noscript></article></main><script>(()=>{const r=e=>document.getElementById(e),U=r(\"title\"),m=r(\"error\"),V=r(\"mainView\"),re=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;function f(e,t){e.textContent!==t&&(e.textContent=t)}function u(e,t){e.hidden===t&&(e.hidden=!t)}function x(e){U.textContent!==e&&(U.textContent=e,U.focus({preventScroll:!0}))}function Z(e){return e&&Number.isFinite(e.lat)&&Math.abs(e.lat)<=90&&Number.isFinite(e.lng)&&Math.abs(e.lng)<=180}function ae(e,t,s,n){const a=Z(n)&&typeof n.amapUrl==\"string\"&&n.amapUrl.startsWith(\"https://uri.amap.com/\")&&typeof n.appleUrl==\"string\"&&n.appleUrl.startsWith(\"https://maps.apple.com/\");return a&&(t.href=n.amapUrl,s.href=n.appleUrl),u(e,!!a),!!a}function le(e,t){const s=r(\"locationToggle\"),n=r(\"locStatus\"),a=n.textContent,o={point:null,pending:!1,reset:d};let c=0,l;function d(){c++,clearTimeout(l),s.checked=!1,o.point=null,o.pending=!1,f(n,a),e(o)}return s.checked=!1,s.addEventListener(\"change\",()=>{if(!s.checked){d();return}const y=++c;o.point=null,o.pending=!0,f(n,\"正在获取位置…\"),e(o);function S(w){y===c&&(c++,clearTimeout(l),o.point=w,o.pending=!1,s.checked=!!w,f(n,w?\"已获取位置，本次提交时会共享。\":\"未获取到位置。\"+t),e(o))}l=setTimeout(()=>S(null),8e3);try{navigator.geolocation.getCurrentPosition(({coords:w})=>{const G={lat:w.latitude,lng:w.longitude};S(Z(G)?G:null)},()=>S(null),{timeout:8e3})}catch{S(null)}}),o}async function j(e,t,s=1e4,n=new AbortController){const a=setTimeout(()=>n.abort(),s);try{const o={signal:n.signal,mode:\"same-origin\",redirect:\"error\"};t&&(o.method=\"POST\",o.headers={\"Content-Type\":\"application/json\"},o.body=JSON.stringify(t));const c=await fetch(e,o),l=await c.json().catch(()=>null);return{response:c,data:l}}finally{clearTimeout(a)}}const _=document.documentElement.dataset.profile,M=\"movecar:\"+_,ee=U.textContent,h=r(\"msgInput\"),N=r(\"notifyBtn\"),R=r(\"retryBtn\"),b=r(\"phoneBtn\"),q=r(\"successView\"),F=r(\"waitingText\"),L=r(\"actionCard\"),te=r(\"clock\"),Q=r(\"digits\"),X=r(\"meter\"),ce=r(\"clockLabel\"),ne=r(\"car\"),g=le(E,\"仍可发送通知，将延迟 30 秒。\");let D=h.value,k,i,T,P,p;function O(e){k!==e&&(k?.setAttribute(\"aria-pressed\",\"false\"),e?.setAttribute(\"aria-pressed\",\"true\"),k=e)}r(\"chips\").addEventListener(\"click\",e=>{const t=e.target.closest(\"button\");t&&(k===t?(h.value=D,O()):(k||(D=h.value),h.value=t.dataset.text,O(t)))});h.addEventListener(\"input\",()=>{D=h.value,O()});function E(e){const t=e.pending||!!(i&&i.phase!==\"draft\");N.disabled!==t&&(N.disabled=t),f(r(\"verb\"),e.point?\"立即通知车主\":\"通知车主\")}function fe(){if(crypto.randomUUID)return crypto.randomUUID();const e=crypto.getRandomValues(new Uint8Array(16));e[6]=e[6]&15|64,e[8]=e[8]&63|128;const t=Array.from(e,s=>s.toString(16).padStart(2,\"0\")).join(\"\");return[t.slice(0,8),t.slice(8,12),t.slice(12,16),t.slice(16,20),t.slice(20)].join(\"-\")}function J(e,t){return\"/api/\"+e+\"?id=\"+t+\"&profile=\"+_}function B(e){try{if(e===void 0)return JSON.parse(sessionStorage.getItem(M));e===null?sessionStorage.removeItem(M):sessionStorage.setItem(M,JSON.stringify(e))}catch{}}function ie(e){return{id:e,phase:\"draft\",cooldownUntil:0,posting:!1,server:null}}function se(e){u(V,!1),u(q,!0),f(r(\"note\"),e),u(r(\"note\"),!!e)}function Y(e,t,s){if(u(te,e>0),e<=0)return;const n=Math.ceil(e/1e3),a=Math.floor(n/60)+\":\"+String(n%60).padStart(2,\"0\");for(let c=0;c<a.length;c++){const l=Q.children[c];if(l?.textContent===a[c])continue;const d=document.createElement(\"span\");d.textContent=a[c],l?l.replaceWith(d):Q.append(d)}const o=String(Math.max(0,Math.round((1-e/t)*100)));X.style.strokeDashoffset!==o&&(X.style.strokeDashoffset=o),f(ce,s)}function W(e,t=performance.now()){return e.now+t-e.seen}function ue(e){return Math.max(e.server.notifiedAt+18e4,e.server.lastReminderAt+6e4,e.cooldownUntil)}function v(){if(i?.phase===\"sending\"){const y=i.sendAt-performance.now();x(y>0?\"通知即将发出\":\"正在发送通知\"),f(F,y>0?\"未共享位置，请保持页面打开。\":\"正在发送给车主，请稍候。\"),Y(y,3e4,\"距离发送\"),u(L,!1);return}if(i?.phase!==\"waiting\")return;if(x(\"等待车主确认\"),!i.server){u(te,!1),u(L,!1),f(F,\"正在查看这条通知的最新状态。\");return}const e=i.server,t=W(e),s=t-e.notifiedAt,n=ue(i)-t,a=!i.interrupted&&performance.now()<i.deadline,o=a&&s>=3e5?e.phone:\"\",c=a&&!i.posting&&n<=0;let l;i.posting?l=\"正在再次提醒车主…\":a?o?l=\"车主暂未回应，可以电话联系。\":c?l=\"车主暂未回应，可以再次提醒。\":e.lastReminderAt>e.notifiedAt?l=\"已再次提醒车主，请稍候。\":i.cooldownUntil>t?l=\"提醒间隔未到，倒计时结束后可再次提醒。\":s>=6e4?l=\"车主暂未回应，请稍候。\":l=\"通知已发出，请等待车主确认。\":l=\"正在核对车主的确认状态。\",f(F,l);const d=i.cooldownUntil>t||e.lastReminderAt>e.notifiedAt;Y(n,d?6e4:18e4,\"后可再次提醒\"),R.disabled===c&&(R.disabled=!c),o&&b.getAttribute(\"href\")!==\"tel:\"+o&&(b.href=\"tel:\"+o),o||b.removeAttribute(\"href\"),u(b,!!o),u(L,!0)}function $(){clearInterval(T),v(),document.hidden||(T=setInterval(v,1e3))}function H(){clearTimeout(P),p?.abort(),p=null}function C(e=3e3){clearTimeout(P),!(document.hidden||i?.phase!==\"waiting\"||i.posting||p)&&(P=setTimeout(pe,e))}function oe(){clearInterval(T),H(),B(null),i=null,b.removeAttribute(\"href\"),u(q,!1),u(L,!1)}function K(e){oe(),ne.classList.remove(\"sent\"),g.reset(),u(V,!0),f(m,e),x(ee)}function z(){K(\"这条挪车请求已过期。仍需挪车时，可重新发出通知。\")}function de(e){oe();const t=ae(r(\"ownerMapLinks\"),r(\"ownerAmapLink\"),r(\"ownerAppleLink\"),e);f(r(\"feedbackText\"),t?\"车主正在赶来，已与你共享位置。\":\"车主正在赶来，未共享位置。\"),f(m,\"\"),u(r(\"ownerFeedback\"),!0),x(\"车主已确认\")}function I(e,t,s){if(t?.id!==e.id||t.status!==\"waiting\"&&t.status!==\"confirmed\"||!Number.isFinite(t.notifiedAt)||!Number.isFinite(t.lastReminderAt)||!Number.isFinite(t.serverNow)||!Number.isFinite(t.expiresAt)||t.expiresAt<=t.notifiedAt||t.notifiedAt>t.lastReminderAt||t.lastReminderAt>t.serverNow)throw new Error;const n=!e.server;if(n&&ne.classList.add(\"sent\"),t.status===\"confirmed\"){de(t.ownerLocation);return}const a=e.server,o=performance.now(),c=typeof t.phone==\"string\"?t.phone.replace(/[\\s().-]/g,\"\"):\"\",l=/^\\+?\\d+$/.test(c)?c:\"\";if(e.server={notifiedAt:a?.notifiedAt??t.notifiedAt,lastReminderAt:Math.max(a?.lastReminderAt??0,t.lastReminderAt),now:Math.max(a?W(a,o):0,t.serverNow),seen:o,phone:l||!s&&a?.phone||\"\"},e.phase=\"waiting\",(n||e.interrupted)&&f(m,\"\"),e.interrupted=!1,n){const d=t.expiresAt-t.serverNow;e.deadline=o+d,B({id:e.id,expires:Date.now()+d})}v()}async function pe(){const e=i,t=new AbortController;p=t;try{const{response:s,data:n}=await j(J(\"check-status\",e.id),null,1e4,t);if(p!==t||i!==e)return;if(s.status===410){if(performance.now()<e.deadline)throw new Error;z()}else if(s.status===400||s.status===403)K(\"请求链接无效。请重新发出通知。\");else if(s.ok)I(e,n,!0);else throw new Error}catch{p===t&&i===e&&(e.interrupted=!0,f(m,\"暂时无法获取通知状态，正在重试。\"),v())}finally{p===t&&(p=null,C())}}N.addEventListener(\"click\",async()=>{if(N.disabled)return;i??(i=ie(fe()));const e=i,t=h.value.trim(),s=g.point;e.phase=\"sending\",e.firstMessage??(e.firstMessage=t),e.sendAt=performance.now()+(s?0:3e4),E(g),f(m,\"\"),se(e.firstMessage===t?t:\"\"),$();try{const{response:n,data:a}=await j(J(\"notify\",e.id),{message:t,location:s},5e4);if(i!==e)return;if(n.status===410)z();else if(n.status===400||n.status===403)K(\"请求无效。请重新发出通知。\");else{if(!n.ok||a?.success!==!0)throw new Error;I(e,a,!1),i===e&&(g.reset(),C())}}catch{if(i!==e)return;clearInterval(T),e.phase=\"draft\",u(q,!1),u(V,!0),E(g),f(m,\"暂时无法确认通知是否发出，请重试。\"),x(ee)}});R.addEventListener(\"click\",async()=>{if(R.disabled)return;const e=i;e.posting=!0,H(),f(m,\"\"),v();try{const{response:t,data:s}=await j(J(\"notify\",e.id),{isRetry:!0});if(i!==e)return;if(t.status===410){if(performance.now()<e.deadline){e.interrupted=!0;return}z()}else if(t.status===409)I(e,s,!1);else if(t.status===429){const n=Number(t.headers.get(\"Retry-After\"));e.cooldownUntil=W(e.server)+(n>0?n*1e3:3e3)}else{if(!t.ok||s?.success!==!0)throw new Error;I(e,s,!1)}}catch{i===e&&f(m,\"暂时无法确认提醒是否发出，请稍后重试。\")}finally{i===e&&(e.posting=!1,v(),C(0))}});document.addEventListener(\"visibilitychange\",()=>{document.hidden?(clearInterval(T),H()):(i?.phase===\"sending\"||i?.phase===\"waiting\")&&($(),C(0))});const A=B();re.test(A?.id||\"\")&&Number.isFinite(A.expires)?(i=ie(A.id.toLowerCase()),i.phase=\"waiting\",i.deadline=performance.now()+A.expires-Date.now(),E(g),se(\"\"),$(),C(0)):A&&B(null);})();</script></body></html>"
  return renderPage(html, profile)
}
