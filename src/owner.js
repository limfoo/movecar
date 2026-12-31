const confirmBtn = $('confirmBtn')
const toggle = $('locationToggle')
const share = locationAccess(state => { confirmBtn.disabled = state.pending }, '仍可确认挪车。')

confirmBtn.addEventListener('click', async () => {
  if (confirmBtn.disabled) return
  confirmBtn.disabled = true
  toggle.disabled = true
  setText(confirmBtn, '正在确认…')
  setText(error, '')
  try {
    const { response, data } = await requestJSON('/api/owner-confirm' + location.search, { location: share.point })
    if (response.status === 400 || response.status === 403 || response.status === 410) {
      const expired = response.status === 410
      show(mainView, false)
      setText(error, expired ? '请打开最新的挪车通知。' : '请从挪车通知打开确认页。')
      setHeading(expired ? '请求已过期' : '确认链接无效')
      return
    }
    if (!response.ok || data?.success !== true) throw new Error()
    show(mainView, false)
    share.reset()
    show($('doneMsg'), true)
    setHeading('已确认挪车')
  } catch {
    toggle.disabled = false
    confirmBtn.disabled = false
    setText(confirmBtn, '我已知晓，正在前往')
    setText(error, '暂时无法确认是否已送达，请再次点击确认。')
  }
})
