import { useEffect, useRef } from 'react'

// Runs `retry` when the browser comes back online, and when the tab is shown again after being
// hidden (a phone in a pocket, a laptop waking up), but only while the page has an error to clear.
// Nothing runs on a page that is fine, so a healthy page makes no extra requests.
export function useRetryOnReconnect(retry, hasError) {
  const latest = useRef(retry)
  useEffect(() => {
    latest.current = retry
  }, [retry])

  useEffect(() => {
    if (!hasError) return undefined
    const again = () => {
      if (!document.hidden && navigator.onLine !== false) latest.current()
    }
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [hasError])
}
