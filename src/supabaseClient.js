import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY

// Missing settings used to throw while the app was still loading, which left a blank page.
// Now the app starts, and main.jsx shows this message on a proper error screen instead.
export const configError = !url || !key
  ? 'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Check your .env file (or the build settings) and build again.'
  : ''

// Any use of the client without settings throws the same message, so the error screen shows it.
const missing = new Proxy({}, { get() { throw new Error(configError) } })

export const supabase = configError ? missing : createClient(url, key)

// For a call made while the page is closing (tab closed, reload, leaving the page). The usual
// client's request can be cut off when the page goes away; a keepalive request is still sent.
// Its answer is never read, and a failure is ignored: nothing waits for it.
export function rpcOnExit(name, args) {
  if (configError) return
  try {
    fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      keepalive: true,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    }).catch(() => {})
  } catch {
    // an old browser without keepalive: the dashboard drops the phone a minute later instead
  }
}
