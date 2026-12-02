// A random version 4 UUID. crypto.randomUUID only exists on https pages and localhost, but the
// QR menu is also opened over plain http while testing on a phone, so fall back to getRandomValues.
export function newToken() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === 'function') return cryptoApi.randomUUID()

  const bytes = cryptoApi.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// This browser's id for the QR menu: the dashboard counts it as "someone at the menu", and staff
// can block it for a while. Kept across visits in localStorage. A browser that refuses it (some
// private modes, storage turned off) keeps it in sessionStorage instead, so a reload is still
// the same phone; only with no storage at all does each page load get a new id.
const DEVICE_KEY = 'chada-device'
let deviceId = null

function readOrCreate(storage) {
  const saved = storage.getItem(DEVICE_KEY)
  if (saved) return saved
  const fresh = newToken()
  storage.setItem(DEVICE_KEY, fresh)
  return fresh
}

export function getDeviceId() {
  if (deviceId) return deviceId
  for (const name of ['localStorage', 'sessionStorage']) {
    try {
      deviceId = readOrCreate(globalThis[name])
      return deviceId
    } catch {
      // this storage is missing or refuses writes: try the next one
    }
  }
  deviceId = newToken()
  return deviceId
}
