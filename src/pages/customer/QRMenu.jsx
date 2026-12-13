import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { confirmDialog } from '../../components/dialogs.js'
import { toast } from '../../components/toast.js'
import { EmptyState, Notice, Skeleton, StatusChip, Stepper } from '../../components/ui.jsx'
import { rpcOnExit, supabase } from '../../supabaseClient.js'
import { friendlyError } from '../../lib/errors.js'
import { ghostOnLeave } from '../../lib/exitGhost.js'
import { getDeviceId, newToken } from '../../lib/token.js'
import { playCue } from '../../lib/cues.js'
import useCueUnlock from '../../lib/useCueUnlock.js'
import { groupByCategory, orderAgain } from '../../lib/tray.js'
import { PRICE_PER_PERSON, peso } from '../../lib/price.js'
import { REQUEST_LABEL, REQUEST_STEPS } from '../../lib/vocab.js'

const MAX_QTY = 20
const SEAT_FIRST = 'Ordering opens once staff seat your table. Please ask a staff member.'
// On the menu itself the guest also learns that staff can see them waiting.
const SEAT_FIRST_SEEN = 'Ordering opens once staff seat your table. Staff can see that you have the menu open, so someone will come over.'
const BLOCKED = 'This menu is closed on this phone for now. Please ask a staff member for help.'
const PRESENCE_MS = 20000 // the dashboard treats a phone as gone after a minute without a report
const READY_POLL_MS = 8000 // away from the Status screen, how often to look for a ready order
const MAX_LINES = 100 // different dishes in one request; the database allows the same
const POLL_MS = 4000
const MENU_POLL_MS = 10000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function formatTime(iso) {
  return new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
}

function MenuView({ categories, items, tray, onAdd, onChangeQty, tableNumber }) {
  // Guests see only the categories that have dishes, in the manager's order.
  const shown = categories.filter((c) => items.some((item) => item.category === c.key))
  const [picked, setPicked] = useState(null)
  const category = shown.some((c) => c.key === picked) ? picked : shown[0]?.key
  const visible = items.filter((item) => item.category === category)

  return (
    <>
      <h1 className="sr-only">Menu for Table {tableNumber}</h1>
      <p className="price-line menu-price"><strong>{peso(PRICE_PER_PERSON)}</strong> per person · unlimited grill</p>
      <p className="self-serve"><strong>Everything else is self-service.</strong> Use this menu only for what staff bring to your table.</p>
      <div className="tabs menu-tabs" style={shown.length > 1 ? undefined : { display: 'none' }} role="tablist" aria-label="Menu categories" onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const currentIndex = shown.findIndex((item) => item.key === category)
        const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? shown.length - 1 : (currentIndex + (event.key === 'ArrowRight' ? 1 : -1) + shown.length) % shown.length
        const next = shown[nextIndex]
        setPicked(next.key)
        event.currentTarget.querySelectorAll('[role="tab"]')[nextIndex]?.focus()
      }}>
        {shown.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={category === item.key}
            aria-controls="menu-category-panel"
            id={`menu-category-${item.key}`}
            tabIndex={category === item.key ? 0 : -1}
            className={`tab ${category === item.key ? 'active' : ''}`}
            onClick={() => setPicked(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <ul className="menu-list" id="menu-category-panel" role={shown.length > 1 ? 'tabpanel' : undefined} aria-labelledby={shown.length > 1 ? `menu-category-${category}` : undefined}>
        {visible.length === 0 && <li className="menu-empty">No dishes in this category.</li>}
        {visible.map((item) => {
          const quantity = tray[item.item_id] || 0
          return (
            <li key={item.item_id} className={`menu-row ${item.is_available ? '' : 'unavailable'}`}>
              {item.photo_url && <img className="menu-photo" src={item.photo_url} alt="" width="48" height="48" loading="lazy" />}
              <span className="menu-name">{item.item_name}</span>
              {item.is_available ? (
                quantity > 0 ? (
                  <Stepper
                    value={quantity}
                    label={item.item_name}
                    max={MAX_QTY}
                    onChange={(delta) => onChangeQty(item.item_id, delta)}
                  />
                ) : (
                  <button type="button" className="btn secondary small" onClick={() => onAdd(item.item_id)}>
                    Add
                  </button>
                )
              ) : (
                <span className="out-for-now">Out for now</span>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function TrayView({ categories, itemsById, tray, note, setNote, notice, onChangeQty, onClear, onSend, sending, error, onBrowse, canOrder }) {
  const lines = Object.entries(tray)
    .map(([id, quantity]) => ({ id: Number(id), quantity, item: itemsById[id] }))
    .filter((line) => line.item)
  const hasUnavailable = lines.some((line) => !line.item.is_available)
  const tooMany = lines.length > MAX_LINES
  const itemCount = lines.reduce((total, line) => total + line.quantity, 0)
  const groups = groupByCategory(lines, categories)
  const skippedNotice = notice ? <Notice tone="warn">{notice}</Notice> : null

  if (lines.length === 0) {
    return (
      <>
        {skippedNotice}
        <EmptyState action={<button className="btn" type="button" onClick={onBrowse}>Browse the menu</button>}>Your tray is empty. Add dishes from the menu to start a request.</EmptyState>
      </>
    )
  }

  return (
    <>
      {skippedNotice}
      <div className="tray-head">
        <h1 className="customer-title">Your tray · {itemCount} {itemCount === 1 ? 'item' : 'items'}</h1>
        <button className="btn ghost small" type="button" onClick={onClear}>Clear tray</button>
      </div>

      {groups.map((group) => (
        <section className="tray-group" key={group.key} aria-labelledby={`tray-${group.key}`}>
          <h2 className="tray-group-title" id={`tray-${group.key}`}>{group.label}</h2>
          <ul className="menu-list">
            {group.lines.map(({ id, quantity, item }) => (
              <li key={id} className={`menu-row ${item.is_available ? '' : 'unavailable'}`}>
                <div className="row-main">
                  <span className="menu-name">{item.item_name}</span>
                  {!item.is_available && <span className="out-for-now">No longer available</span>}
                </div>
                <Stepper
                  value={quantity}
                  label={item.item_name}
                  max={MAX_QTY}
                  onChange={(delta) => onChangeQty(id, delta)}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      <label className="field">
        <span>Note for staff (optional)</span>
        <textarea
          rows={3}
          maxLength={300}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. no spice, extra lettuce"
        />
      </label>

      {hasUnavailable && <p className="error">Remove dishes that are no longer available before sending.</p>}
      {tooMany && <p className="error">One request holds up to {MAX_LINES} different dishes. Remove some and send them in a second request.</p>}
      {!canOrder && <Notice tone="warn">{SEAT_FIRST}</Notice>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="tray-submit" ref={ghostOnLeave}>
        <button className="btn full" type="button" disabled={sending || hasUnavailable || tooMany || !canOrder} onClick={onSend}>
          {sending ? 'Sending…' : 'Send request'}
        </button>
      </div>
    </>
  )
}

function StatusView({ qrToken, onOrderAgain, onRequests }) {
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let cancelled = false
    const safeLoad = async () => {
      if (document.hidden) return
      const { data, error: requestError } = await supabase.rpc('get_table_requests', { p_qr_token: qrToken })
      if (cancelled) return
      if (requestError) setError(friendlyError(requestError))
      else {
        setRequests(data)
        setError('')
        onRequests(data)
      }
    }
    safeLoad()
    const timer = setInterval(safeLoad, POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [qrToken, refresh, onRequests])

  return (
    <>
      <h1 className="customer-title">Request status</h1>
      {error && <Notice tone="warn" action={<button type="button" className="btn secondary small" onClick={() => { setRequests(null); setRefresh((value) => value + 1) }}>Try again</button>}>{error}</Notice>}
      {requests === null && !error && <Skeleton label="Loading your requests" variant="cards" count={2} />}
      {requests?.length === 0 && <EmptyState>No requests yet. Send one from your tray and it will show up here.</EmptyState>}

      <ul className="list request-list">
        {(requests || []).map((request) => {
          const activeIndex = REQUEST_STEPS.indexOf(request.status)
          return (
            <li key={request.request_number} className="request ticket-card">
              <div className="request-head">
                <strong className="ticket">{request.request_number}</strong>
                <StatusChip status={request.status} />
              </div>
              <ol className={`request-progress ${request.status === 'served' ? 'served' : ''}`} aria-label={`Request progress: ${REQUEST_LABEL[request.status] || request.status}`}>
                {REQUEST_STEPS.map((status, index) => (
                  <li key={status} className={index <= activeIndex ? 'filled' : ''} aria-current={index === activeIndex ? 'step' : undefined}>
                    <span className="sr-only">{REQUEST_LABEL[status]}</span>
                  </li>
                ))}
              </ol>
              <ul className="request-items">
                {request.items.map((item) => <li key={item.item_name}><span>{item.quantity}</span> × {item.item_name}</li>)}
              </ul>
              <p className="request-time">Sent at {formatTime(request.created_at)}</p>
              {request.items.length > 0 && (
                <div className="ticket-actions">
                  <button type="button" className="btn secondary small" onClick={() => onOrderAgain(request.items)}>Order again</button>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

export default function QRMenu() {
  const { qrToken } = useParams()
  const validToken = UUID_RE.test(qrToken || '')
  const [menu, setMenu] = useState(null)
  const [fetchError, setFetchError] = useState('')
  const [view, setView] = useState('menu')
  const [tray, setTray] = useState({})
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [trayNotice, setTrayNotice] = useState('')
  const [blocked, setBlocked] = useState(false) // staff said nobody was at this table
  const [watching, setWatching] = useState(false) // a request of this table is still on its way
  useCueUnlock()

  // Each request's last known status. An order that turns Ready plays the "ready" chime, once.
  // A request seen for the first time as Ready stays quiet: it may be an old one.
  const seenStatus = useRef(new Map())
  const noteRequests = useCallback((list) => {
    let ready = false
    for (const request of list || []) {
      const before = seenStatus.current.get(request.request_number)
      if (before && before !== 'ready' && request.status === 'ready') ready = true
      seenStatus.current.set(request.request_number, request.status)
    }
    if (ready) playCue('ready')
    setWatching((list || []).some((request) => request.status === 'sent' || request.status === 'accepted'))
  }, [])
  // One token per tray. If the reply to "Send request" is lost and the guest taps again, the
  // database sees the same token and returns the first request instead of making a second one.
  // Changing the tray or the note starts a new token, because that is a different request.
  const attemptRef = useRef(null)

  const canOrderRef = useRef(null)
  const loadMenu = useCallback(() => {
    if (!validToken) return Promise.resolve()
    return supabase.rpc('get_menu', { p_qr_token: qrToken }).then(({ data, error }) => {
      if (error) setFetchError(friendlyError(error))
      else {
        // Staff just seated the table: ordering opens, with the "seated" chime.
        if (canOrderRef.current === false && data.can_order === true) playCue('seated')
        canOrderRef.current = data.can_order
        setMenu(data)
        setFetchError('')
      }
    })
  }, [qrToken, validToken])

  useEffect(() => {
    if (view === 'status') return
    loadMenu()
    const timer = setInterval(() => { if (!document.hidden) loadMenu() }, MENU_POLL_MS)
    const onVisible = () => { if (!document.hidden) loadMenu() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [view, loadMenu])

  // Tell the dashboard someone has this table's menu open, every 20 seconds while it is on screen.
  // The answer also says whether staff blocked this phone. When the page closes or reloads, the
  // phone signs off, so the table goes dark on the dashboard at once (a phone that is only
  // locked or switched to another app stays: its guest is probably still at the table).
  useEffect(() => {
    if (!validToken) return
    let cancelled = false
    const report = () => {
      if (document.hidden) return
      supabase.rpc('report_presence', { p_qr_token: qrToken, p_device_id: getDeviceId() }).then(({ data, error }) => {
        if (!cancelled && !error) setBlocked(Boolean(data?.blocked))
      })
    }
    const leave = () => rpcOnExit('leave_presence', { p_qr_token: qrToken, p_device_id: getDeviceId() })
    // Coming back with the browser's Back button restores the page without loading it again.
    const onShow = (event) => { if (event.persisted) report() }
    report()
    const timer = setInterval(report, PRESENCE_MS)
    document.addEventListener('visibilitychange', report)
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', onShow)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', report)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', onShow)
    }
  }, [qrToken, validToken])

  // Away from the Status screen, keep an eye on requests still on their way, so the "ready"
  // chime plays wherever the guest is. The Status screen does its own, quicker checks.
  useEffect(() => {
    if (!watching || view === 'status' || !validToken) return
    const timer = setInterval(() => {
      if (document.hidden) return
      supabase.rpc('get_table_requests', { p_qr_token: qrToken }).then(({ data, error }) => {
        if (!error) noteRequests(data)
      })
    }, READY_POLL_MS)
    return () => clearInterval(timer)
  }, [watching, view, validToken, qrToken, noteRequests])

  const itemsById = useMemo(() => {
    const map = {}
    for (const item of menu?.items || []) map[item.item_id] = item
    return map
  }, [menu])
  const loadError = validToken ? fetchError : 'This QR code is not valid. Ask a staff member for help.'
  // Count only dishes the menu still has: a dish the manager deleted cannot be shown or removed.
  const trayCount = Object.entries(tray).reduce((sum, [id, quantity]) => sum + (itemsById[id] ? quantity : 0), 0)

  function addItem(id) {
    attemptRef.current = null
    setTray((current) => ({ ...current, [id]: Math.min((current[id] || 0) + 1, MAX_QTY) }))
  }

  function changeQty(id, delta) {
    attemptRef.current = null
    setTray((current) => {
      const quantity = (current[id] || 0) + delta
      const next = { ...current }
      if (quantity <= 0) delete next[id]
      else next[id] = Math.min(quantity, MAX_QTY)
      return next
    })
  }

  function changeNote(value) {
    attemptRef.current = null
    setNote(value)
  }

  // Puts the dishes of an earlier request back into the tray and opens it.
  function reorder(lines) {
    const result = orderAgain(tray, lines, menu?.items || [], MAX_QTY)
    const skipped = result.skipped
    attemptRef.current = null
    setTray(result.tray)
    setTrayNotice(skipped > 0 ? `${skipped} ${skipped === 1 ? 'dish is' : 'dishes are'} out for now, so ${skipped === 1 ? 'it was' : 'they were'} left out.` : '')
    setView('tray')
  }

  async function clearTray() {
    const ok = await confirmDialog({
      title: 'Clear your tray?',
      message: 'Every dish in the tray is removed.',
      confirmLabel: 'Clear tray',
      cancelLabel: 'Keep it',
      danger: true,
    })
    if (!ok) return
    attemptRef.current = null
    setTray({})
    setNote('')
    setSendError('')
  }

  async function sendRequest() {
    // Send only what the tray shows. A dish that left the menu would make the database refuse
    // the whole request, and the guest could not see which line to remove.
    const items = Object.entries(tray)
      .filter(([id]) => itemsById[id])
      .map(([id, quantity]) => ({ item_id: Number(id), quantity }))
    if (items.length === 0) {
      setSendError('Your tray is empty. Add a dish to send a request.')
      return
    }
    if (menu?.can_order === false) {
      setSendError(SEAT_FIRST)
      return
    }
    if (items.length > MAX_LINES) {
      setSendError(`One request holds up to ${MAX_LINES} different dishes. Remove some and send them in a second request.`)
      return
    }
    setSending(true)
    setSendError('')
    if (!attemptRef.current) attemptRef.current = newToken()
    const { data, error } = await supabase.rpc('submit_refill_request', {
      p_qr_token: qrToken,
      p_note: note.trim() || null,
      p_items: items,
      p_client_token: attemptRef.current,
    })
    setSending(false)
    if (error) {
      setSendError(friendlyError(error))
      loadMenu()
      return
    }
    attemptRef.current = null
    setTray({})
    setNote('')
    playCue('sent')
    setWatching(true)
    toast(`Request ${data.request_number} sent. Follow it here.`)
    setView('status')
  }

  function go(next) {
    if (next !== 'tray') setTrayNotice('')
    setView(next)
  }

  if (blocked) {
    return (
      <main className="center-screen">
        <h1>Menu unavailable</h1>
        <p>{BLOCKED}</p>
      </main>
    )
  }

  if (!menu) {
    return (
      <main className="center-screen">
        {loadError ? (
          <>
            <h1>Menu unavailable</h1>
            <p>{loadError}</p>
            {validToken && <button type="button" className="btn secondary" onClick={loadMenu}>Try again</button>}
          </>
        ) : <><h1 className="sr-only">Menu</h1><Skeleton label="Loading the menu" variant="rows" /></>}
      </main>
    )
  }

  return (
    <div className="app">
      <header className="topbar">
        <span className="brand">Samgyup Chada</span>
        <span className="table-badge">Table {menu.table_number}</span>
      </header>
      {/* The status view has no paper sheet: its tickets sit on the red, like a reservation's. */}
      <main className={`content ${view === 'tray' ? 'tray-content' : ''} ${view === 'status' ? 'content-ground' : ''}`.replace(/\s+/g, ' ').trim()}>
        {fetchError && <Notice tone="warn" action={<button type="button" className="btn secondary small" onClick={loadMenu}>Refresh menu</button>}>{fetchError}</Notice>}
        {view === 'menu' && menu.can_order === false && <Notice tone="warn">{SEAT_FIRST_SEEN}</Notice>}
        {view === 'menu' && <MenuView categories={menu.categories || []} items={menu.items} tray={tray} onAdd={addItem} onChangeQty={changeQty} tableNumber={menu.table_number} />}
        {view === 'tray' && <TrayView categories={menu.categories || []} itemsById={itemsById} tray={tray} note={note} setNote={changeNote} notice={trayNotice} onChangeQty={changeQty} onClear={clearTray} onSend={sendRequest} sending={sending} error={sendError} onBrowse={() => go('menu')} canOrder={menu.can_order !== false} />}
        {view === 'status' && <StatusView qrToken={qrToken} onOrderAgain={reorder} onRequests={noteRequests} />}
      </main>
      {view === 'menu' && trayCount > 0 && (
        <div className="menu-review" ref={ghostOnLeave}>
          <button type="button" className="btn full" onClick={() => go('tray')}>
            Review tray · {trayCount} {trayCount === 1 ? 'item' : 'items'}
          </button>
        </div>
      )}
      <nav className="bottom-nav" aria-label="Customer menu" ref={ghostOnLeave}>
        <button type="button" aria-current={view === 'menu' ? 'page' : undefined} className={view === 'menu' ? 'active' : ''} onClick={() => go('menu')}>Menu</button>
        <button type="button" aria-current={view === 'tray' ? 'page' : undefined} className={view === 'tray' ? 'active' : ''} aria-label={trayCount ? `Tray, ${trayCount} items` : 'Tray'} onClick={() => go('tray')}>Tray{trayCount > 0 ? ` · ${trayCount}` : ''}</button>
        <button type="button" aria-current={view === 'status' ? 'page' : undefined} className={view === 'status' ? 'active' : ''} onClick={() => go('status')}>Status</button>
      </nav>
    </div>
  )
}
