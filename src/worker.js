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
