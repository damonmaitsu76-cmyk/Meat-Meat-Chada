// Customer screens show only messages the database wrote for guests (error code P0001, like
// "That time slot is no longer available"). Anything else, such as a missing function, a dropped
// connection or a constraint name, becomes one plain sentence, so schema details never reach a
// guest's phone.
const GENERIC = 'Something went wrong on our side. Please try again, or ask a staff member for help.'
const OFFLINE = 'We could not reach the server. Check your internet connection and try again.'

// A request that never got an answer: no internet, the server asleep or blocked, the tab woken
// from sleep. supabase-js passes the browser's own words through ("TypeError: Failed to fetch"),
// and an Edge Function call says "Failed to send a request to the Edge Function".
const NETWORK = /failed to fetch|networkerror|network request failed|load failed|failed to send a request|fetch failed/i

export function isNetworkError(error) {
  if (!error) return false
  return NETWORK.test(String(error.message || error)) || error.name === 'FunctionsFetchError'
}

export function friendlyError(error) {
  if (!error) return ''
  const message = String(error.message || '')
  if (error.code === 'P0001' && message) return message
  if (isNetworkError(error)) return OFFLINE
  return GENERIC
}

// Staff screens keep the database's own words (staff need "Table 4 already exists"), but a
// dropped connection reads as one calm sentence instead of the browser's "TypeError: Failed to
// fetch". The pages retry by themselves when the connection comes back (useRetryOnReconnect).
export const STAFF_OFFLINE = 'Cannot reach the server. Check the Wi-Fi or mobile data. This page tries again by itself when you are back online.'

export function staffError(error) {
  if (!error) return ''
  if (isNetworkError(error)) return STAFF_OFFLINE
  const message = String(error.message || error).replace(/^(Type|Range|Syntax)?Error:\s*/, '').trim()
  return message || 'Something went wrong. Try again.'
}
