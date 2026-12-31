const profile = document.documentElement.dataset.profile
const storageKey = 'movecar:' + profile
const composeHeading = title.textContent
const input = $('msgInput')
const notifyBtn = $('notifyBtn')
const retryBtn = $('retryBtn')
const phoneBtn = $('phoneBtn')
const successView = $('successView')
const waitingText = $('waitingText')
const actionCard = $('actionCard')
const clock = $('clock')
const digits = $('digits')
const meter = $('meter')
const clockLabel = $('clockLabel')
const car = $('car')
const share = locationAccess(updateCompose, '仍可发送通知，将延迟 30 秒。')
let draft = input.value
let selectedChip
let request
let tickTimer
let pollTimer
let activePoll

function selectChip(selected) {
  if (selectedChip === selected) return
  selectedChip?.setAttribute('aria-pressed', 'false')
  selected?.setAttribute('aria-pressed', 'true')
  selectedChip = selected
}

$('chips').addEventListener('click', event => {
  const chip = event.target.closest('button')
  if (!chip) return
  if (selectedChip === chip) {
    input.value = draft
    selectChip()
  } else {
    if (!selectedChip) draft = input.value
    input.value = chip.dataset.text
    selectChip(chip)
  }
})

input.addEventListener('input', () => {
  draft = input.value
  selectChip()
})

function updateCompose(state) {
  const disabled = state.pending || Boolean(request && request.phase !== 'draft')
  if (notifyBtn.disabled !== disabled) notifyBtn.disabled = disabled
  setText($('verb'), state.point ? '立即通知车主' : '通知车主')
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function endpoint(name, id) {
  return '/api/' + name + '?id=' + id + '&profile=' + profile
}

function storedRequest(value) {
  try {
    if (value === undefined) return JSON.parse(sessionStorage.getItem(storageKey))
    if (value === null) sessionStorage.removeItem(storageKey)
    else sessionStorage.setItem(storageKey, JSON.stringify(value))
  } catch {}
}

function createRequest(id) {
  return { id, phase: 'draft', cooldownUntil: 0, posting: false, server: null }
}

function showResult(message) {
  show(mainView, false)
  show(successView, true)
  setText($('note'), message)
  show($('note'), Boolean(message))
}

function showClock(remaining, duration, label) {
  show(clock, remaining > 0)
  if (remaining <= 0) return
  const seconds = Math.ceil(remaining / 1000)
  const value = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
  for (let i = 0; i < value.length; i++) {
    const old = digits.children[i]
    if (old?.textContent === value[i]) continue
    const next = document.createElement('span')
    next.textContent = value[i]
    if (old) old.replaceWith(next)
    else digits.append(next)
  }
  const offset = String(Math.max(0, Math.round((1 - remaining / duration) * 100)))
  if (meter.style.strokeDashoffset !== offset) meter.style.strokeDashoffset = offset
  setText(clockLabel, label)
}

function currentServerTime(server, now = performance.now()) {
  return server.now + now - server.seen
}

function reminderTime(current) {
  return Math.max(current.server.notifiedAt + 180000, current.server.lastReminderAt + 60000, current.cooldownUntil)
}

function render() {
  if (request?.phase === 'sending') {
    const remaining = request.sendAt - performance.now()
    setHeading(remaining > 0 ? '通知即将发出' : '正在发送通知')
    setText(waitingText, remaining > 0 ? '未共享位置，请保持页面打开。' : '正在发送给车主，请稍候。')
    showClock(remaining, 30000, '距离发送')
    show(actionCard, false)
    return
  }
  if (request?.phase !== 'waiting') return
  setHeading('等待车主确认')
  if (!request.server) {
    show(clock, false)
    show(actionCard, false)
    setText(waitingText, '正在查看这条通知的最新状态。')
    return
  }

  const server = request.server
  const now = currentServerTime(server)
  const elapsed = now - server.notifiedAt
  const remaining = reminderTime(request) - now
  const fresh = !request.interrupted && performance.now() < request.deadline
  const phone = fresh && elapsed >= 300000 ? server.phone : ''
  const ready = fresh && !request.posting && remaining <= 0
  let hint
  if (request.posting) hint = '正在再次提醒车主…'
  else if (!fresh) hint = '正在核对车主的确认状态。'
  else if (phone) hint = '车主暂未回应，可以电话联系。'
  else if (ready) hint = '车主暂未回应，可以再次提醒。'
  else if (server.lastReminderAt > server.notifiedAt) hint = '已再次提醒车主，请稍候。'
  else if (request.cooldownUntil > now) hint = '提醒间隔未到，倒计时结束后可再次提醒。'
  else if (elapsed >= 60000) hint = '车主暂未回应，请稍候。'
  else hint = '通知已发出，请等待车主确认。'
  setText(waitingText, hint)

  const cooling = request.cooldownUntil > now || server.lastReminderAt > server.notifiedAt
  showClock(remaining, cooling ? 60000 : 180000, '后可再次提醒')
  if (retryBtn.disabled === ready) retryBtn.disabled = !ready
  if (phone && phoneBtn.getAttribute('href') !== 'tel:' + phone) phoneBtn.href = 'tel:' + phone
  if (!phone) phoneBtn.removeAttribute('href')
  show(phoneBtn, Boolean(phone))
  show(actionCard, true)
}

function startTicks() {
  clearInterval(tickTimer)
  render()
  if (!document.hidden) tickTimer = setInterval(render, 1000)
}

function stopPolling() {
  clearTimeout(pollTimer)
  activePoll?.abort()
  activePoll = null
}

function schedulePoll(delay = 3000) {
  clearTimeout(pollTimer)
  if (document.hidden || request?.phase !== 'waiting' || request.posting || activePoll) return
  pollTimer = setTimeout(checkStatus, delay)
}

function endRequest() {
  clearInterval(tickTimer)
  stopPolling()
  storedRequest(null)
  request = null
  phoneBtn.removeAttribute('href')
  show(successView, false)
  show(actionCard, false)
}

function returnToCompose(message) {
  endRequest()
  car.classList.remove('sent')
  share.reset()
  show(mainView, true)
  setText(error, message)
  setHeading(composeHeading)
}

function expire() {
  returnToCompose('这条挪车请求已过期。仍需挪车时，可重新发出通知。')
}

function showConfirmed(point) {
  endRequest()
  const mapped = mapLinks($('ownerMapLinks'), $('ownerAmapLink'), $('ownerAppleLink'), point)
  setText($('feedbackText'), mapped ? '车主正在赶来，已与你共享位置。' : '车主正在赶来，未共享位置。')
  setText(error, '')
  show($('ownerFeedback'), true)
  setHeading('车主已确认')
}

function applyStatus(current, data, fromPoll) {
  if (data?.id !== current.id || (data.status !== 'waiting' && data.status !== 'confirmed')
    || !Number.isFinite(data.notifiedAt) || !Number.isFinite(data.lastReminderAt) || !Number.isFinite(data.serverNow)
    || !Number.isFinite(data.expiresAt) || data.expiresAt <= data.notifiedAt
    || data.notifiedAt > data.lastReminderAt || data.lastReminderAt > data.serverNow) {
    throw new Error()
  }
  const firstStatus = !current.server
  if (firstStatus) car.classList.add('sent')
  if (data.status === 'confirmed') {
    showConfirmed(data.ownerLocation)
    return
  }
  const previous = current.server
  const seen = performance.now()
  const rawPhone = typeof data.phone === 'string' ? data.phone.replace(/[\s().-]/g, '') : ''
  const phone = /^\+?\d+$/.test(rawPhone) ? rawPhone : ''
  current.server = {
    notifiedAt: previous?.notifiedAt ?? data.notifiedAt,
    lastReminderAt: Math.max(previous?.lastReminderAt ?? 0, data.lastReminderAt),
    now: Math.max(previous ? currentServerTime(previous, seen) : 0, data.serverNow),
    seen,
    phone: phone || (!fromPoll && previous?.phone) || ''
  }
  current.phase = 'waiting'
  if (firstStatus || current.interrupted) setText(error, '')
  current.interrupted = false
  if (firstStatus) {
    const ttl = data.expiresAt - data.serverNow
    current.deadline = seen + ttl
    storedRequest({ id: current.id, expires: Date.now() + ttl })
  }
  render()
}

async function checkStatus() {
  const current = request
  const controller = new AbortController()
  activePoll = controller
  try {
    const { response, data } = await requestJSON(endpoint('check-status', current.id), null, 10000, controller)
    if (activePoll !== controller || request !== current) return
    if (response.status === 410) {
      if (performance.now() < current.deadline) throw new Error()
      expire()
    } else if (response.status === 400 || response.status === 403) returnToCompose('请求链接无效。请重新发出通知。')
    else if (response.ok) applyStatus(current, data, true)
    else throw new Error()
  } catch {
    if (activePoll === controller && request === current) {
      current.interrupted = true
      setText(error, '暂时无法获取通知状态，正在重试。')
      render()
    }
  } finally {
    if (activePoll === controller) {
      activePoll = null
      schedulePoll()
    }
  }
}

notifyBtn.addEventListener('click', async () => {
  if (notifyBtn.disabled) return
  request ??= createRequest(newId())
  const current = request
  const message = input.value.trim()
  const location = share.point
  current.phase = 'sending'
  current.firstMessage ??= message
  current.sendAt = performance.now() + (location ? 0 : 30000)
  updateCompose(share)
  setText(error, '')
  showResult(current.firstMessage === message ? message : '')
  startTicks()

  try {
    const { response, data } = await requestJSON(endpoint('notify', current.id), { message, location }, 50000)
    if (request !== current) return
    if (response.status === 410) {
      expire()
    } else if (response.status === 400 || response.status === 403) {
      returnToCompose('请求无效。请重新发出通知。')
    } else {
      if (!response.ok || data?.success !== true) throw new Error()
      applyStatus(current, data, false)
      if (request === current) {
        share.reset()
        schedulePoll()
      }
    }
  } catch {
    if (request !== current) return
    clearInterval(tickTimer)
    current.phase = 'draft'
    show(successView, false)
    show(mainView, true)
    updateCompose(share)
    setText(error, '暂时无法确认通知是否发出，请重试。')
    setHeading(composeHeading)
  }
})

retryBtn.addEventListener('click', async () => {
  if (retryBtn.disabled) return
  const current = request
  current.posting = true
  stopPolling()
  setText(error, '')
  render()

  try {
    const { response, data } = await requestJSON(endpoint('notify', current.id), { isRetry: true })
    if (request !== current) return
    if (response.status === 410) {
      if (performance.now() < current.deadline) {
        current.interrupted = true
        return
      }
      expire()
    } else if (response.status === 409) {
      applyStatus(current, data, false)
    } else if (response.status === 429) {
      const wait = Number(response.headers.get('Retry-After'))
      current.cooldownUntil = currentServerTime(current.server) + (wait > 0 ? wait * 1000 : 3000)
    } else {
      if (!response.ok || data?.success !== true) throw new Error()
      applyStatus(current, data, false)
    }
  } catch {
    if (request === current) setText(error, '暂时无法确认提醒是否发出，请稍后重试。')
  } finally {
    if (request === current) {
      current.posting = false
      render()
      schedulePoll(0)
    }
  }
})

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearInterval(tickTimer)
    stopPolling()
  } else if (request?.phase === 'sending' || request?.phase === 'waiting') {
    startTicks()
    schedulePoll(0)
  }
})

const previous = storedRequest()
if (UUID.test(previous?.id || '') && Number.isFinite(previous.expires)) {
  request = createRequest(previous.id.toLowerCase())
  request.phase = 'waiting'
  request.deadline = performance.now() + previous.expires - Date.now()
  updateCompose(share)
  showResult('')
  startTicks()
  schedulePoll(0)
} else if (previous) {
  storedRequest(null)
}
