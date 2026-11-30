import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient.js'

// What every guest page may know (see get_public_info in supabase/sql/schema.sql): the biggest
// party one table seats, and the restaurant's phone number and Facebook page from Settings.
// Fetched once per visit and shared by every page that asks.
let cached = null
let pending = null

function fetchInfo() {
  if (!pending) {
    pending = supabase.rpc('get_public_info').then(({ data, error }) => {
      pending = null
      if (error || !data) return null
      cached = {
        maxPartySize: Number(data.max_party_size) || 0,
        phone: String(data.contact_phone || '').trim(),
        facebook: String(data.contact_facebook || '').trim(),
      }
      return cached
    })
  }
  return pending
}

// null until it has loaded (or when it could not load: pages then fall back to their defaults).
export default function usePublicInfo() {
  const [info, setInfo] = useState(cached)
  useEffect(() => {
    if (cached) return undefined
    let active = true
    fetchInfo().then((result) => { if (active && result) setInfo(result) })
    return () => { active = false }
  }, [])
  return info
}

// 'tel:09171234567' from '0917 123 4567'. Keeps a leading + for international numbers.
export function telHref(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '')
  return digits ? `tel:${digits}` : ''
}

// Only a real Facebook or Messenger address becomes a link; anything else is ignored.
export function facebookHref(url) {
  const value = String(url || '').trim()
  return /^https:\/\/((www|m|web)\.)?(facebook\.com|fb\.com|fb\.me|m\.me)\/\S+$/i.test(value) ? value : ''
}

// true once the restaurant has entered a phone number or a Facebook page.
export function hasContact(info) {
  return Boolean(telHref(info?.phone) || facebookHref(info?.facebook))
}
