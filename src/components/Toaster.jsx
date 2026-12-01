import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { CircleCheck, Info, TriangleAlert, X } from 'lucide-react'
import { dismissToast, getToasts, subscribeToasts } from './toast.js'

const EXIT_MS = 200 // keep in step with --t-exit in tokens.css
const ICONS = { ok: CircleCheck, warn: TriangleAlert }

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// A white card with a coloured mark, so it stands out on the dark header and on the page alike.
// The thin bar along the bottom runs down while the toast waits; a pointer over it or focus
// inside it holds the bar, and the toast leaves when the bar runs out.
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

  // Without motion there is no running bar, so a timer counts down instead (and starts again
  // after a pause).
  useEffect(() => {
    if (!reducedMotion() || paused || leaving) return undefined
    const timer = setTimeout(leave, item.duration)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restarts only when pause or leave changes
  }, [paused, leaving, item.duration])

  const { action } = item
  const Icon = ICONS[item.tone] || Info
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
      <span className="toast-icon" aria-hidden="true"><Icon size={20} strokeWidth={2.25} /></span>
      <p className="toast-text">{item.message}</p>
      {action && (action.href
        ? <a className="toast-action" href={action.href} onClick={leave}>{action.label}</a>
        : <button className="toast-action" type="button" onClick={() => { action.onClick(); leave() }}>{action.label}</button>)}
      <button className="toast-close" type="button" aria-label="Dismiss" onClick={leave}><X size={18} aria-hidden="true" /></button>
      <span
        className="toast-timer"
        aria-hidden="true"
        style={{ animationDuration: `${item.duration}ms`, animationPlayState: paused || leaving ? 'paused' : 'running' }}
        onAnimationEnd={(event) => { event.stopPropagation(); leave() }}
      />
    </li>
  )
}

// Mount once, next to <App />. On the staff side of a wide screen the toasts sit in the bottom
// right corner, away from the header and the nav; elsewhere they drop in at the top.
export default function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts)
  const { pathname } = useLocation()
  const staff = pathname.startsWith('/staff')
  return (
    <section className={`toaster ${staff ? 'toaster-corner' : ''}`.trim()} aria-label="Notifications">
      <ol className="toast-list">
        {items.map((item) => <Toast key={item.id} item={item} />)}
      </ol>
    </section>
  )
}
