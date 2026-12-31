const $ = id => document.getElementById(id)
const title = $('title')
const error = $('error')
const mainView = $('mainView')
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function setText(element, text) {
  if (element.textContent !== text) element.textContent = text
}

function show(element, visible) {
  if (element.hidden === visible) element.hidden = !visible
}

function setHeading(text) {
  if (title.textContent === text) return
  title.textContent = text
  title.focus({ preventScroll: true })
}

function validPoint(point) {
  return point && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90
    && Number.isFinite(point.lng) && Math.abs(point.lng) <= 180
}

function mapLinks(area, amap, apple, point) {
  const valid = validPoint(point) && typeof point.amapUrl === 'string' && point.amapUrl.startsWith('https://uri.amap.com/')
    && typeof point.appleUrl === 'string' && point.appleUrl.startsWith('https://maps.apple.com/')
  if (valid) {
    amap.href = point.amapUrl
    apple.href = point.appleUrl
  }
  show(area, Boolean(valid))
  return Boolean(valid)
}

function locationAccess(onChange, withoutLocation) {
  const toggle = $('locationToggle')
  const status = $('locStatus')
  const initialText = status.textContent
  const state = { point: null, pending: false, reset }
  let lookup = 0
  let timer

  function reset() {
    lookup++
    clearTimeout(timer)
    toggle.checked = false
    state.point = null
    state.pending = false
    setText(status, initialText)
    onChange(state)
  }

  toggle.checked = false
  toggle.addEventListener('change', () => {
    if (!toggle.checked) {
      reset()
      return
    }

    const current = ++lookup
    state.point = null
    state.pending = true
    setText(status, '正在获取位置…')
    onChange(state)

    function finish(point) {
      if (current !== lookup) return
      lookup++
      clearTimeout(timer)
      state.point = point
      state.pending = false
      toggle.checked = Boolean(point)
      setText(status, point ? '已获取位置，本次提交时会共享。' : '未获取到位置。' + withoutLocation)
      onChange(state)
    }

    timer = setTimeout(() => finish(null), 8000)
    try {
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        const point = { lat: coords.latitude, lng: coords.longitude }
        finish(validPoint(point) ? point : null)
      }, () => finish(null), { timeout: 8000 })
    } catch {
      finish(null)
    }
  })
  return state
}

async function requestJSON(path, body, timeout = 10000, controller = new AbortController()) {
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    const options = { signal: controller.signal, mode: 'same-origin', redirect: 'error' }
    if (body) {
      options.method = 'POST'
      options.headers = { 'Content-Type': 'application/json' }
      options.body = JSON.stringify(body)
    }
    const response = await fetch(path, options)
    const data = await response.json().catch(() => null)
    return { response, data }
  } finally {
    clearTimeout(timer)
  }
}
