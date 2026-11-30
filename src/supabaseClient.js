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
