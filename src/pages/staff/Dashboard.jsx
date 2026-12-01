import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../supabaseClient.js'
import { confirmDialog } from '../../components/dialogs.js'
import Modal from '../../components/Modal.jsx'
import { toast } from '../../components/toast.js'
import { Disclosure, Notice, PageToolbar, Skeleton } from '../../components/ui.jsx'
import { fmtTime, manilaDate } from '../../lib/dates.js'
import { DEFAULT_SLOT_MINUTES, agoText, minutesOver, minutesSince, plural } from '../../lib/floor.js'
import { displayName, formatDuration, guestName } from '../../lib/format.js'
import useDismissed, { noShowKey } from '../../lib/useDismissed.js'
import { REQUEST_OPEN, WALK_IN_LABEL } from '../../lib/vocab.js'
import AttentionList from './AttentionList.jsx'
import FloorMap from './FloorMap.jsx'
import { staffError } from '../../lib/errors.js'
import { useRetryOnReconnect } from '../../lib/useRetryOnReconnect.js'

const NOTICE_HOURS = 2 // how long a released no-show stays in the notice box
const SAFETY_POLL_MS = 30000 // in case the live connection silently drops
const PRESENCE_POLL_MS = 10000 // the guest menu reports every 20 s; a minute without a report means gone
const WATCHED_TABLES = ['restaurant_tables', 'dining_sessions', 'reservations', 'refill_requests']

let channelSeq = 0

function sinceText(iso, now) {
  return formatDuration(minutesSince(iso, now))
}

/* ------------------------------------------------------------------ */
/* Panel that opens when a table is clicked                            */
/* ------------------------------------------------------------------ */
function TablePanel({ table, session, bookings, presence, slotMinutes, autoReleaseMinutes, now, onClose, onDone }) {
  const [name, setName] = useState('')
  const [party, setParty] = useState('2')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const errorRef = useRef(null)

  // The window scrolls, and the error appears near its end, so bring it into view.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [error])

  // Runs one staff action. Errors stay inside the panel; success closes it.
  async function run(call, message) {
    setBusy(true)
    setError('')
    const { data, error } = await call()
    setBusy(false)
    if (error) {
      setError(staffError(error))
      return
    }
    onDone(message(data))
  }

  // A walk-in's name is optional: staff should not have to ask for it before seating anyone.
  function seatWalkIn(e) {
    e.preventDefault()
    const size = Number(party)
    if (!Number.isInteger(size) || size < 1) {
      setError('Enter a party size of 1 or more.')
      return
    }
    const guest = name.trim()
    run(
      () =>
        supabase.rpc('record_walkin', {
          p_name: guest || null, // no name: the database keeps it empty, screens say "Walk-in"

          p_party_size: size,
          p_table_id: table.table_id,
        }),
      () => `${guest || WALK_IN_LABEL} seated at Table ${table.table_number}.`
    )
  }

  // "Nobody's here": the phones at this table's menu are blocked for 3 hours, with Undo.
  async function rejectPresence() {
    const ok = await confirmDialog({
      title: `Nobody at Table ${table.table_number}?`,
      message: 'The phones that have this table\'s menu open are blocked for 3 hours. Until then they cannot open any table\'s menu.',
      confirmLabel: 'Block for 3 hours',
      cancelLabel: 'Back',
      danger: true,
    })
    if (!ok) return
    setBusy(true)
    setError('')
    const { data, error } = await supabase.rpc('reject_presence', { p_table_id: table.table_id })
    setBusy(false)
    if (error) {
      setError(staffError(error))
      return
    }
    const ids = data?.block_ids || []
    onDone(
      ids.length > 0
        ? `Blocked ${plural(ids.length, 'phone', 'phones')} at Table ${table.table_number} for 3 hours.`
        : `Table ${table.table_number} cleared. The phone had already left.`,
      ids.length > 0
        ? {
            action: {
              label: 'Undo',
              onClick: () =>
                supabase.rpc('unblock_devices', { p_block_ids: ids }).then(({ error: undoError }) =>
                  toast(undoError ? staffError(undoError) : `Unblocked. Table ${table.table_number} can open its menu again.`, { tone: undoError ? 'warn' : 'ok' })
                ),
            },
          }
        : undefined
    )
  }

  const nextBooking = bookings[0]
  const partyNum = Number(party)
  const tooBig = Number.isInteger(partyNum) && partyNum > table.capacity
  // A table that is "dining" with a session can only be freed by ending the session.
  const canOverride = table.status !== 'dining' || !session
  const overrideTo = table.status === 'available' ? 'reserved' : 'available'
  const over = session ? minutesOver(session.seated_at, slotMinutes, now) : 0

  const walkInForm = (
    <form onSubmit={seatWalkIn}>
      {nextBooking && (
        <p className="hint">
          Booked for {fmtTime(nextBooking.reservation_time)} today. Walk-ins may not get this
          table before then.
        </p>
      )}
      <label className="field">
        <span>Guest name (optional)</span>
        <input
          type="text"
          maxLength={80}
          placeholder={WALK_IN_LABEL}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Party size</span>
        <input
          type="number"
          min={1}
          inputMode="numeric"
          value={party}
          onChange={(e) => setParty(e.target.value)}
        />
      </label>
      {tooBig && <p className="hint">This table seats {table.capacity}.</p>}
      <button className={`btn full ${bookings.length > 0 ? 'secondary' : ''}`.trim()} type="submit" disabled={busy}>
        Seat walk-in
      </button>
    </form>
  )

  return (
    <Modal title={`Table ${table.table_number}`} onClose={onClose}>
      <p className="panel-meta">
        Seats {table.capacity}
        {session || table.status === 'dining' ? ' · Dining' : table.status === 'reserved' ? ' · Reserved' : ''}
      </p>

      {session && (
        <section className="panel-section">
          <h3>Seated now</h3>
          <p className="panel-session-summary">
            <strong>{guestName(session.guest_name)}</strong>, party of {session.party_size}
            <span className="dim">
              {session.source === 'walk_in' ? WALK_IN_LABEL : 'Reservation'}, seated{' '}
              {sinceText(session.seated_at, now)} ago
            </span>
            {over > 0 && (
              <span className="dim">
                {formatDuration(over)} past the {slotMinutes} minute time slot.
                {autoReleaseMinutes > 0 &&
                  ` It also frees itself once their last request is served and nothing new comes in for ${autoReleaseMinutes} min.`}
              </span>
            )}
          </p>
          <button
            className="btn full"
            disabled={busy}
            onClick={() =>
              run(
                () => supabase.rpc('end_session', { p_session_id: session.session_id }),
                () => `Table ${table.table_number} is free again.`
              )
            }
          >
            End session
          </button>
        </section>
      )}

      {presence && !session && (
        <section className="panel-section">
          <h3>At the menu now</h3>
          <p className="panel-session-summary">
            <strong>
              {presence.devices === 1 ? 'Someone has' : `${plural(presence.devices, 'phone', 'phones')} have`} this table&apos;s menu open
            </strong>
            <span className="dim">Opened {agoText(minutesSince(presence.since, now))}. Seat them below, or block the phone if nobody is at the table.</span>
          </p>
          <button className="btn secondary full" type="button" disabled={busy} onClick={rejectPresence}>
            Nobody&apos;s here
          </button>
        </section>
      )}

      {bookings.length > 0 && (
        <section className="panel-section">
          <h3>Booked today</h3>
          <ul className="panel-list">
            {bookings.map((b, index) => (
              <li key={b.reservation_id} className="panel-booking">
                <div>
                  <strong>{displayName(b.customer_name)}</strong>
                  <span className="dim">
                    <span className="ticket">{b.reservation_code}</span> · {plural(b.guest_count, 'guest', 'guests')} · {fmtTime(b.reservation_time)}
                  </span>
                </div>
                {table.status !== 'dining' && (
                  <button
                    className={`btn full ${index === 0 ? '' : 'secondary'}`.trim()}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      run(
                        () =>
                          supabase.rpc('confirm_arrival', {
                            p_code: b.reservation_code,
                            p_table_id: table.table_id,
                          }),
                        () => `${displayName(b.customer_name)} seated at Table ${table.table_number}.`
                      )
                    }
                  >
                    Seat {displayName(b.customer_name)}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {table.status === 'available' && (
        <section className="panel-section">
          {bookings.length > 0 ? (
            <Disclosure label="Seat a walk-in instead">{walkInForm}</Disclosure>
          ) : (
            <>
              <h3>Seat a walk-in</h3>
              {walkInForm}
            </>
          )}
        </section>
      )}

      {canOverride && (
        <section className="panel-section">
          <button
            className="btn secondary full"
            disabled={busy}
            onClick={() =>
              run(
                () =>
                  supabase.rpc('set_table_status', {
                    p_table_id: table.table_id,
                    p_status: overrideTo,
                  }),
                () => `Table ${table.table_number} marked ${overrideTo}.`
              )
            }
          >
            Mark as {overrideTo}
          </button>
        </section>
      )}

      {error && (
        <p ref={errorRef} className="error panel-error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */
export default function Dashboard() {
  const [data, setData] = useState(null) // { tables, sessions, reservations, requests }
  const [error, setError] = useState('')
  const [selectedId, setSelectedId] = useState(null)
  const [live, setLive] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const [presence, setPresence] = useState([]) // [{ table_id, devices, since }]: someone at an unseated table's menu
  const reloadTimer = useRef(null)
  const navigate = useNavigate()
  const [dismissed, dismiss] = useDismissed()

  const load = useCallback(async () => {
    const noticeSince = new Date(Date.now() - NOTICE_HOURS * 3600 * 1000).toISOString()
    const [t, s, r, q, settings] = await Promise.all([
      // tables_now works out each table's status from seated parties, bookings and holds
      supabase
        .from('tables_now')
        .select('table_id, table_number, capacity, status')
        .eq('is_active', true)
        .order('table_number'),
      supabase
        .from('dining_sessions')
        .select('session_id, table_id, guest_name, party_size, source, seated_at')
        .eq('status', 'seated'),
      supabase
        .from('reservations')
        .select(
          'reservation_id, reservation_code, customer_name, guest_count, reservation_date, ' +
          'reservation_time, status, table_id, updated_at'
        )
        .or(
          `status.in.(pending,approved),and(status.eq.no_show,updated_at.gte.${noticeSince})`
        ),
      supabase
        .from('refill_requests')
        .select('request_id, table_id, status, created_at')
        .in('status', REQUEST_OPEN),
      supabase.from('settings').select('setting_key, setting_value').in('setting_key', ['slot_length_minutes', 'auto_release_minutes', 'orders_need_seated_table']),
    ])
    const failed = [t, s, r, q].find((x) => x.error)
    if (failed) {
      setError(staffError(failed.error))
      return
    }
    // If a setting cannot be read, fall back to its default instead of blocking the floor.
    const setting = (key) => Number(settings.data?.find((row) => row.setting_key === key)?.setting_value)
    const slotMinutes = setting('slot_length_minutes') > 0 ? setting('slot_length_minutes') : DEFAULT_SLOT_MINUTES
    const autoReleaseMinutes = setting('auto_release_minutes') > 0 ? setting('auto_release_minutes') : 0
    const seatFirst = settings.data?.find((row) => row.setting_key === 'orders_need_seated_table')?.setting_value === 'on'
    setData({ tables: t.data, sessions: s.data, reservations: r.data, requests: q.data, slotMinutes, autoReleaseMinutes, seatFirst })
    setError('')
  }, [])
  useRetryOnReconnect(load, Boolean(error))

  // Several changes often arrive together, so wait a moment and reload once.
  const reloadSoon = useCallback(() => {
    clearTimeout(reloadTimer.current)
    reloadTimer.current = setTimeout(load, 250)
  }, [load])

  useEffect(() => {
    const initialLoad = setTimeout(load, 0)
    let channel = supabase.channel(`dashboard-${++channelSeq}`)
    for (const table of WATCHED_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, reloadSoon)
    }
    channel.subscribe((status) => setLive(status === 'SUBSCRIBED'))
    const poll = setInterval(load, SAFETY_POLL_MS)
    return () => {
      clearTimeout(initialLoad)
      clearInterval(poll)
      clearTimeout(reloadTimer.current)
      supabase.removeChannel(channel)
    }
  }, [load, reloadSoon])

  // Who has an unseated table's menu open. Polled on its own: guests report in every 20 seconds,
  // and reloading the whole floor that often is not needed. A failure just shows nobody.
  const loadPresence = useCallback(() => {
    supabase.rpc('get_table_presence').then(({ data, error }) => {
      if (!error) setPresence(data || [])
    })
  }, [])

  useEffect(() => {
    const first = setTimeout(loadPresence, 0)
    const timer = setInterval(() => { if (!document.hidden) loadPresence() }, PRESENCE_POLL_MS)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [loadPresence])

  // Re-draw "seated 20 min ago" and the notice box every 30 seconds.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  const closePanel = useCallback(() => setSelectedId(null), [])

  function onDone(message, options) {
    toast(message, options)
    setSelectedId(null)
    load()
    loadPresence()
  }

  const tables = data?.tables || []
  const sessions = data?.sessions || []
  const reservations = data?.reservations || []
  const requests = data?.requests || []
  const slotMinutes = data?.slotMinutes ?? DEFAULT_SLOT_MINUTES
  const autoReleaseMinutes = data?.autoReleaseMinutes ?? 0
  const today = manilaDate(new Date(now))

  const tablesById = {}
  for (const t of tables) tablesById[t.table_id] = t

  const sessionByTable = {}
  for (const s of sessions) sessionByTable[s.table_id] = s

  // Only tables nobody is seated at: a seated party is expected to have the menu open.
  const presenceByTable = {}
  for (const p of presence) {
    if (tablesById[p.table_id] && !sessionByTable[p.table_id]) presenceByTable[p.table_id] = p
  }
  const presentTables = Object.values(presenceByTable)
    .sort((a, b) => a.since.localeCompare(b.since))
    .map((p) => ({ ...p, table: tablesById[p.table_id] }))

  const requestCountByTable = {}
  for (const r of requests) requestCountByTable[r.table_id] = (requestCountByTable[r.table_id] || 0) + 1

  // A table with open requests goes straight to the queue; any other table opens its panel.
  function selectTable(tableId) {
    if (requestCountByTable[tableId] > 0) navigate('/staff/requests')
    else setSelectedId(tableId)
  }

  // Approved bookings for today that have not arrived yet, earliest first, grouped by table.
  const bookingsByTable = {}
  for (const r of reservations) {
    if (r.status === 'approved' && r.reservation_date === today && r.table_id) {
      ; (bookingsByTable[r.table_id] ||= []).push(r)
    }
  }
  for (const list of Object.values(bookingsByTable)) {
    list.sort((a, b) => a.reservation_time.localeCompare(b.reservation_time))
  }

  const noShows = reservations.filter(
    (r) =>
      r.status === 'no_show' &&
      now - new Date(r.updated_at).getTime() < NOTICE_HOURS * 3600 * 1000 &&
      !dismissed.includes(noShowKey(r))
  )
  const pendingReservations = reservations.filter((r) => r.status === 'pending')

  const selected = tables.find((t) => t.table_id === selectedId) || null

  return (
    <>
      <PageToolbar title="Dashboard" live={live} />

      {error && <Notice tone="warn" action={<button className="btn secondary small" type="button" onClick={load}>Try again</button>}>{data ? `${error} The floor below may be out of date.` : error}</Notice>}
      {data === null && !error && <Skeleton label="Loading the floor" variant="tiles" />}

      {data && (
        <div className="dash-grid">
          <aside className="dash-rail">
            <AttentionList
              requests={requests}
              pendingReservations={pendingReservations}
              presentTables={presentTables}
              tablesById={tablesById}
              today={today}
              now={now}
              onSelectTable={setSelectedId}
            />

            {data.seatFirst && (
              <Notice>
                <strong>Only seated tables can order</strong>
                <p>Seat walk-ins here before they order. A table lights up while someone has its menu open.</p>
              </Notice>
            )}

            {noShows.length > 0 && (
              <Notice tone="warn" onDismiss={() => dismiss(noShows.map(noShowKey))}>
                <strong>Released after the grace period</strong>
                <ul>
                  {noShows.map((r) => (
                    <li key={r.reservation_id}>
                      {displayName(r.customer_name)} (<span className="ticket">{r.reservation_code}</span>), booked for{' '}
                      {fmtTime(r.reservation_time)}
                      {tablesById[r.table_id] ? `, Table ${tablesById[r.table_id].table_number} released` : ''}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
          </aside>

          <div className="dash-floor">
            <FloorMap
              tables={tables}
              sessionByTable={sessionByTable}
              bookingsByTable={bookingsByTable}
              requestCountByTable={requestCountByTable}
              presenceByTable={presenceByTable}
              slotMinutes={slotMinutes}
              now={now}
              onSelect={selectTable}
            />
          </div>
        </div>
      )}

      {selected && (
        <TablePanel
          key={selected.table_id}
          table={selected}
          session={sessionByTable[selected.table_id]}
          bookings={bookingsByTable[selected.table_id] || []}
          presence={presenceByTable[selected.table_id]}
          slotMinutes={slotMinutes}
          autoReleaseMinutes={autoReleaseMinutes}
          now={now}
          onClose={closePanel}
          onDone={onDone}
        />
      )}
    </>
  )
}
