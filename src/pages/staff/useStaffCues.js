import { useEffect } from 'react'
import { supabase } from '../../supabaseClient.js'
import { getToasts, subscribeToasts } from '../../components/toast.js'
import { playCue } from '../../lib/cues.js'
import useCueUnlock from '../../lib/useCueUnlock.js'

const PRESENCE_POLL_MS = 10000

let channelSeq = 0

// The staff cues (see lib/cues.js), on every staff screen:
//   a new online reservation          -> 11am
//   someone at an unseated table's menu -> 12pm, once when the table lights up
//   any green confirmation            -> 9am
export default function useStaffCues() {
  useCueUnlock()

  // New online reservations arrive as 'pending'.
  useEffect(() => {
    const channel = supabase
      .channel(`staff-cues-${++channelSeq}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'reservations' }, (payload) => {
        if (payload.new?.status === 'pending') playCue('reservation')
      })
      .subscribe()
    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  // A table lights up: play once for each table that was not lit at the last check. Tables that
  // are already lit when the screen opens stay quiet.
  useEffect(() => {
    let lit = null
    let cancelled = false
    const check = () => {
      if (document.hidden) return
      supabase.rpc('get_table_presence').then(({ data, error }) => {
        if (cancelled || error) return
        const now = new Set((data || []).map((row) => row.table_id))
        if (lit && [...now].some((id) => !lit.has(id))) playCue('present')
        lit = now
      })
    }
    check()
    const timer = setInterval(check, PRESENCE_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  // Every green confirmation ("Saved", "Table 3 added", ...) gets the short chime.
  useEffect(() => {
    let lastId = getToasts().reduce((max, item) => Math.max(max, item.id), 0)
    return subscribeToasts(() => {
      const fresh = getToasts().filter((item) => item.id > lastId)
      if (fresh.length === 0) return
      lastId = Math.max(...fresh.map((item) => item.id))
      if (fresh.some((item) => item.tone === 'ok')) playCue('success')
    })
  }, [])
}
