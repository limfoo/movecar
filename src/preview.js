const point = { lat: 31.23, lng: 121.47 }
const navigator = { geolocation: { getCurrentPosition(done) {
  done({ coords: { latitude: point.lat, longitude: point.lng } })
} } }
const location = { search: '' }
const sessionStorage = { getItem() {}, setItem() {}, removeItem() {} }
let receipt
async function fetch(path, options) {
  const url = new URL(path, 'https://demo.invalid')
  const data = options.body && JSON.parse(options.body)
  if (url.pathname === '/api/owner-confirm') return new Response('{"success":true}')
  if (data) {
    if (!data.location) await new Promise(done => setTimeout(done, 30000))
    const now = Date.now()
    receipt = { id: url.searchParams.get('id'), notifiedAt: now, lastReminderAt: now, expiresAt: now + 600000 }
  }
  const serverNow = Date.now()
  return new Response(JSON.stringify({
    ...receipt, success: true, serverNow, ownerLocation: null,
    status: serverNow - receipt.notifiedAt >= 5000 ? 'confirmed' : 'waiting'
  }))
}
