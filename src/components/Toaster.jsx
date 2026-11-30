import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { dismissToast, getToasts, subscribeToasts } from './toast.js'

const EXIT_MS = 200 // keep in step with --t-exit in tokens.css

function Toast({ item }) {
  const [leaving, setLeaving] = useState(false)
  const [paused, setPaused] = useState(false)
  const done = useRef(false)

  function finish() {
    if (done.current) return
    done.current = true
    dismissToast(item.id)
  }

  // Slide out first, then leave the store. Without motion the animation never ends, so a timer
  // finishes the job either way.
  function leave() {
    if (leaving) return
    setLeaving(true)
    setTimeout(finish, EXIT_MS + 80)
  }

  // Count down while nobody is reading it: a pointer over it or focus inside it pauses the timer.
  useEffect(() => {
    if (paused || leaving) return undefined
    const timer = setTimeout(leave, item.duration)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restarts only when pause or leave changes
  }, [paused, leaving, item.duration])

  const { action } = item
  return (
    <li
      className={`toast toast-${item.tone} ${leaving ? 'leaving' : ''}`.trim()}
      role={item.tone === 'warn' ? 'alert' : 'status'}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false) }}
      onAnimationEnd={(event) => { if (leaving && event.target === event.currentTarget) finish() }}
    >
      <p className="toast-text">{item.message}</p>
      {action && (action.href
        ? <a className="toast-action" href={action.href} onClick={leave}>{action.label}</a>
        : <button className="toast-action" type="button" onClick={() => { action.onClick(); leave() }}>{action.label}</button>)}
      <button className="toast-close" type="button" aria-label="Dismiss" onClick={leave}>×</button>
    </li>
  )
}

// Mount once, next to <App />.
export default function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts)
  return (
    <section className="toaster" aria-label="Notifications">
      <ol className="toast-list">
        {items.map((item) => <Toast key={item.id} item={item} />)}
      </ol>
    </section>
  )
}
