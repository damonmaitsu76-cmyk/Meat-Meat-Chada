// A small store for toasts: short messages that slide in, stay a few seconds and leave on their
// own. Toaster.jsx draws them. Use them for "it worked" messages that need no answer; errors that
// the person must read or act on stay on the page (Notice).
//   toast('Table 3 added.')
//   toast('Approved Ana for Table 4.', { action: { label: 'Text the ID', href: 'sms:...' } })
//   toast('Could not save.', { tone: 'warn' })
const DEFAULT_MS = 4500
const ACTION_MS = 9000 // long enough to reach the button
const MAX_SHOWN = 3

let toasts = []
let nextId = 1
const listeners = new Set()
const emit = () => listeners.forEach((listener) => listener())

export function subscribeToasts(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getToasts() {
  return toasts
}

export function toast(message, { tone = 'ok', action = null, duration } = {}) {
  if (!message) return 0
  const id = nextId++
  const item = { id, message, tone, action, duration: duration ?? (action ? ACTION_MS : DEFAULT_MS) }
  // The newest is on top. Old ones beyond the limit go at once, so the stack never grows.
  toasts = [item, ...toasts].slice(0, MAX_SHOWN)
  emit()
  return id
}

export function dismissToast(id) {
  const before = toasts.length
  toasts = toasts.filter((item) => item.id !== id)
  if (toasts.length !== before) emit()
}

// Only for tests.
export function clearToasts() {
  toasts = []
  emit()
}
