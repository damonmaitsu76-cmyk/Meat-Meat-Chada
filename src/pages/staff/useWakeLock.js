import { useEffect } from 'react'

// Keeps a tablet's screen on while a staff page is open. A sleeping screen drops the live
// connection and cannot ring the request alarm. The browser lets go of the lock whenever the tab
// is hidden, so it is asked for again each time the tab comes back. Browsers without the
// Screen Wake Lock API, or that refuse it (low battery, no HTTPS), simply keep their normal timeout.
export default function useWakeLock() {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return undefined
    let lock = null
    let stopped = false

    async function request() {
      if (stopped || document.hidden || (lock && !lock.released)) return
      try {
        lock = await navigator.wakeLock.request('screen')
        if (stopped) lock.release().catch(() => {})
      } catch {
        lock = null // refused: nothing to do, the screen sleeps as usual
      }
    }

    const onVisible = () => { if (!document.hidden) request() }
    request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', onVisible)
      if (lock && !lock.released) lock.release().catch(() => {})
    }
  }, [])
}
