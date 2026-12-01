import { useCallback, useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { supabase } from '../../supabaseClient.js'
import { confirmDialog } from '../../components/dialogs.js'
import { toast } from '../../components/toast.js'
import { Notice, PageToolbar, Skeleton, Switch } from '../../components/ui.jsx'
import { facebookHref } from '../../lib/publicInfo.js'
import { plural } from '../../lib/floor.js'
import { staffError } from '../../lib/errors.js'
import { useRetryOnReconnect } from '../../lib/useRetryOnReconnect.js'
import { groupBlocked } from '../../lib/blocked.js'

const KEYS = [
  'arrival_grace_minutes', 'slot_length_minutes', 'auto_release_minutes', 'orders_need_seated_table',
  'opening_time', 'closing_time', 'contact_phone', 'contact_facebook',
]
// Used only if a setting row is missing from the database (the same values as supabase/sql/schema.sql, section 15).
const DEFAULTS = {
  arrival_grace_minutes: '15',
  slot_length_minutes: '90',
  auto_release_minutes: '20',
  orders_need_seated_table: 'off',
  opening_time: '11:00',
  closing_time: '23:00',
  contact_phone: '',
  contact_facebook: '',
}
const SETTING_LABELS = {
  arrival_grace_minutes: 'arrival grace period',
  slot_length_minutes: 'time slot length',
  auto_release_minutes: 'automatic table release',
  orders_need_seated_table: 'orders from seated tables only',
  opening_time: 'opening time',
  closing_time: 'closing time',
  contact_phone: 'phone number',
  contact_facebook: 'Facebook page',
}

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

// Numbers are saved without stray spaces or zeros ("015" -> "15"); times as HH:MM.
function clean(d) {
  return {
    arrival_grace_minutes: String(Number(d.arrival_grace_minutes)),
    slot_length_minutes: String(Number(d.slot_length_minutes)),
    auto_release_minutes: String(Number(d.auto_release_minutes)),
    orders_need_seated_table: d.orders_need_seated_table === 'on' ? 'on' : 'off',
    opening_time: d.opening_time,
    closing_time: d.closing_time,
    contact_phone: String(d.contact_phone || '').trim().replace(/\s+/g, ' '),
    contact_facebook: String(d.contact_facebook || '').trim(),
  }
}

// Returns a message for the first problem, or '' when the values are fine.
function validate(d) {
  const grace = Number(d.arrival_grace_minutes)
  const slot = Number(d.slot_length_minutes)
  if (!Number.isInteger(grace) || grace < 1 || grace > 120) {
    return 'The grace period must be a whole number from 1 to 120 minutes.'
  }
  if (!Number.isInteger(slot) || slot < 30 || slot > 240) {
    return 'The time slot length must be a whole number from 30 to 240 minutes.'
  }
  const quiet = Number(d.auto_release_minutes)
  if (String(d.auto_release_minutes).trim() === '' || !Number.isInteger(quiet) || quiet < 0 || quiet > 240) {
    return 'The automatic table release must be a whole number from 0 to 240 minutes. Enter 0 to turn it off.'
  }
  if (!/^\d{2}:\d{2}$/.test(d.opening_time) || !/^\d{2}:\d{2}$/.test(d.closing_time)) {
    return 'Enter both the opening time and the closing time.'
  }
  const span = toMinutes(d.closing_time) - toMinutes(d.opening_time)
  if (span <= 0) return 'The closing time must be later than the opening time on the same day.'
  if (span < slot) return 'The time slot is longer than the opening hours, so nothing could be booked.'
  const phone = String(d.contact_phone || '').trim()
  const digits = phone.replace(/\D/g, '')
  if (phone && (!/^[\d\s()+.-]+$/.test(phone) || digits.length < 7 || digits.length > 15)) {
    return 'Enter the phone number with digits only (spaces and dashes are fine), like 0917 123 4567.'
  }
  const facebook = String(d.contact_facebook || '').trim()
  if (facebook && !facebookHref(facebook)) {
    return 'Paste the full Facebook page or Messenger link, starting with https://facebook.com/ or https://m.me/.'
  }
  return ''
}

const untilTime = (iso) => new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })
const SHOWN_GROUPS = 6 // tables listed before "Show all"; the rest stay one tap away

// Phones staff turned away with "Nobody's here" on the dashboard. Each stays blocked for 3 hours;
// a manager can let them back in early. This applies at once, so it sits in its own card outside
// the settings form and its Save button.
function BlockedPhones() {
  const [phones, setPhones] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(null) // a group key, 'all', or null
  const [showAll, setShowAll] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(
    () =>
      supabase.rpc('get_blocked_devices').then(({ data, error }) => {
        if (error) setError(staffError(error))
        else {
          setPhones(data || [])
          setError('')
        }
      }),
    []
  )
  useRetryOnReconnect(load, Boolean(error))

  useEffect(() => {
    load()
  }, [load])

  // A block ends by itself after 3 hours: drop it from the list then, without a reload.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  const groups = phones ? groupBlocked(phones, now) : []
  const total = groups.reduce((sum, group) => sum + group.ids.length, 0)
  const shown = showAll ? groups : groups.slice(0, SHOWN_GROUPS)

  async function unblock(ids, key, message) {
    setBusy(key)
    const { error } = await supabase.rpc('unblock_devices', { p_block_ids: ids })
    setBusy(null)
    if (error) {
      setError(staffError(error))
      return
    }
    setError('')
    toast(message)
    load()
  }

  async function unblockAll() {
    const ok = await confirmDialog({
      title: `Unblock all ${plural(total, 'phone', 'phones')}?`,
      message: 'They can open the QR menu again right away. Staff can block a phone again from the dashboard.',
      confirmLabel: 'Unblock all',
      cancelLabel: 'Back',
    })
    if (!ok) return
    unblock(groups.flatMap((group) => group.ids), 'all', `Unblocked ${plural(total, 'phone', 'phones')}.`)
  }

  return (
    <section className="set-card set-blocked" aria-labelledby="blocked-title">
      <div className="set-blocked-head">
        <h2 id="blocked-title">Blocked phones</h2>
        {total > 1 && (
          <button className="btn secondary small" type="button" disabled={busy !== null} onClick={unblockAll}>
            {busy === 'all' ? 'Unblocking…' : 'Unblock all'}
          </button>
        )}
      </div>

      {error && <Notice tone="warn" action={<button type="button" className="btn secondary small" onClick={load}>Try again</button>}>{error}</Notice>}
      {phones === null && !error && <Skeleton label="Loading blocked phones" variant="list" count={2} />}

      {phones !== null && total === 0 && (
        <p className="field-hint set-blocked-empty">No phones are blocked. Pressing Nobody&apos;s here on the dashboard blocks that table&apos;s phones for 3 hours.</p>
      )}

      {total > 0 && (
        <>
          <p className="field-hint">
            {plural(total, 'phone', 'phones')} at {plural(groups.length, 'table', 'tables')} cannot open any menu. Unblocking applies at once.
          </p>
          <ul className="set-blocked-list">
            {shown.map((group) => {
              const count = plural(group.ids.length, 'phone', 'phones')
              const where = group.table ? `Table ${group.table}` : 'A removed table'
              return (
                <li key={group.key}>
                  <span className="set-blocked-table" aria-hidden="true">
                    <small>Table</small>
                    {group.table ?? '–'}
                  </span>
                  <span className="set-blocked-text">
                    <strong><span className="sr-only">{where}: </span>{count}</strong>
                    <small className="field-hint">Back {group.ids.length > 1 ? 'by' : 'at'} {untilTime(group.until)}</small>
                  </span>
                  <button
                    className="btn secondary small"
                    type="button"
                    disabled={busy !== null}
                    aria-label={`Unblock ${count} at ${where}`}
                    onClick={() => unblock(group.ids, group.key, `Unblocked ${count} at ${where}.`)}
                  >
                    {busy === group.key ? 'Unblocking…' : 'Unblock'}
                  </button>
                </li>
              )
            })}
          </ul>
          {groups.length > SHOWN_GROUPS && (
            <button className="btn secondary small set-blocked-more" type="button" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>
              {showAll ? 'Show fewer' : `Show all ${groups.length} tables`}
            </button>
          )}
        </>
      )}
    </section>
  )
}

export default function Settings() {
  const [saved, setSaved] = useState(null) // what the database holds
  const [draft, setDraft] = useState(null) // what the form shows
  const [error, setError] = useState('') // problems loading
  const [actionError, setActionError] = useState('') // problems saving
  const [saving, setSaving] = useState(false)

  // keepDraft = true after a failed save, so what the manager typed is not thrown away
  const load = useCallback(
    (keepDraft = false) =>
      supabase
        .from('settings')
        .select('setting_key, setting_value')
        .in('setting_key', KEYS)
        .then(({ data, error }) => {
          if (error) {
            setError(staffError(error))
            return
          }
          const values = { ...DEFAULTS }
          for (const row of data) values[row.setting_key] = row.setting_value
          // times may come back as 11:00:00; the time input wants 11:00
          values.opening_time = values.opening_time.slice(0, 5)
          values.closing_time = values.closing_time.slice(0, 5)
          setSaved(values)
          setDraft((current) => (keepDraft && current ? current : values))
          setError('')
        }),
    []
  )
  useRetryOnReconnect(() => load(true), Boolean(error)) // an automatic retry never throws away what was typed

  useEffect(() => {
    load()
  }, [load])

  const dirty = Boolean(saved && draft && JSON.stringify(clean(draft)) !== JSON.stringify(saved))

  // Unsaved changes: ask before another page opens (menu, links, the Back button)...
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  const asking = useRef(false) // one question per blocked step, however often the page re-draws
  useEffect(() => {
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    confirmDialog({
      title: 'Leave without saving?',
      message: 'Your changes on this page are not saved yet. Leaving throws them away.',
      confirmLabel: 'Leave without saving',
      cancelLabel: 'Stay',
      danger: true,
    }).then((leave) => {
      asking.current = false
      if (leave) blocker.proceed()
      else blocker.reset()
    })
  }, [blocker])

  // ...and the browser asks too before the tab is closed or reloaded.
  useEffect(() => {
    if (!dirty) return
    const warn = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  // A failed save shows its message at the top of the page, so bring it into view.
  useEffect(() => {
    if (actionError) window.scrollTo({ top: 0 })
  }, [actionError])

  function change(key, value) {
    setDraft((d) => ({ ...d, [key]: value }))
  }

  async function save(e) {
    e.preventDefault()
    const problem = validate(draft)
    if (problem) {
      setActionError(problem)
      return
    }
    const next = clean(draft)
    const changed = KEYS.filter((k) => next[k] !== saved[k])
    if (changed.length === 0) return

    setSaving(true)
    const results = await Promise.all(
      changed.map((k) =>
        supabase
          .from('settings')
          .update({ setting_value: next[k] })
          .eq('setting_key', k)
          .select('setting_key')
      )
    )
    setSaving(false)

    const failedIndex = results.findIndex((r) => r.error || r.data.length === 0)
    if (failedIndex !== -1) {
      const r = results[failedIndex]
      setActionError(
        r.error
          ? staffError(r.error)
          : `The setting "${changed[failedIndex]}" was not saved. Check your account role, and that supabase/sql/schema.sql was run.`
      )
      load(true)
      return
    }
    setActionError('')
    toast(`Saved ${changed.map((key) => SETTING_LABELS[key]).join(', ')}. The new values apply right away.`)
    setDraft(next)
    setSaved(next)
  }

  return (
    <>
      <PageToolbar title="Settings" />

      {(actionError || error) && <Notice tone="warn" action={<button type="button" className="btn secondary small" onClick={() => load()}>Try again</button>}>{actionError || error}</Notice>}
      {draft === null && !error && <Skeleton label="Loading settings" variant="form" count={5} />}

      {draft && (
        <form className="set-form" onSubmit={save}>
          <section className="set-card">
            <h2>Reservations</h2>

            <label className="field">
              <span>Arrival grace period (minutes)</span>
              <input
                type="number"
                min={1}
                max={120}
                inputMode="numeric"
                value={draft.arrival_grace_minutes}
                onChange={(e) => change('arrival_grace_minutes', e.target.value)}
              />
            </label>
            <label className="field">
              <span>Time slot length (minutes)</span>
              <input
                type="number"
                min={30}
                max={240}
                inputMode="numeric"
                value={draft.slot_length_minutes}
                onChange={(e) => change('slot_length_minutes', e.target.value)}
              />
            </label>
          </section>

          <section className="set-card">
            <h2>Tables</h2>
            <label className="field">
              <span>Free a table when nothing new is requested for (minutes)</span>
              <input
                type="number"
                min={0}
                max={240}
                inputMode="numeric"
                value={draft.auto_release_minutes}
                onChange={(e) => change('auto_release_minutes', e.target.value)}
              />
              <small className="field-hint">Only after the time slot has passed and everything the party ordered is served. Enter 0 to free tables by hand only.</small>
            </label>
            <div className="set-switch">
              <span className="set-switch-text">
                <strong>Only seated tables can order</strong>
                <small className="field-hint">A photo of a table's QR code then cannot send requests from outside. Seat walk-ins on the dashboard before they order.</small>
              </span>
              <Switch
                checked={draft.orders_need_seated_table === 'on'}
                label="Only seated tables can order"
                onChange={() => change('orders_need_seated_table', draft.orders_need_seated_table === 'on' ? 'off' : 'on')}
              />
            </div>
          </section>

          <section className="set-card set-hours">
            <h2>Opening hours</h2>
            <div className="set-row">
              <label className="field">
                <span>Opens</span>
                <input
                  type="time"
                  value={draft.opening_time}
                  onChange={(e) => change('opening_time', e.target.value)}
                />
              </label>
              <label className="field">
                <span>Closes</span>
                <input
                  type="time"
                  value={draft.closing_time}
                  onChange={(e) => change('closing_time', e.target.value)}
                />
              </label>
            </div>
          </section>

          <section className="set-card">
            <h2>Contact</h2>
            <label className="field">
              <span>Phone number</span>
              <input type="tel" inputMode="tel" autoComplete="off" maxLength={30} placeholder="0917 123 4567" value={draft.contact_phone} onChange={(e) => change('contact_phone', e.target.value)} />
            </label>
            <label className="field">
              <span>Facebook page or Messenger link</span>
              <input type="url" inputMode="url" autoComplete="off" maxLength={200} placeholder="https://facebook.com/…" value={draft.contact_facebook} onChange={(e) => change('contact_facebook', e.target.value)} />
              <small className="field-hint">Guests see these on the home page, on the reservation page and when online booking cannot take them. Leave both empty to hide them.</small>
            </label>
          </section>

          <div className="set-actions">
            <button className="btn" type="submit" disabled={saving || !dirty}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <button
              className="btn secondary"
              type="button"
              disabled={saving || !dirty}
              onClick={() => {
                setDraft(saved)
                setActionError('')
              }}
            >
              Undo changes
            </button>
          </div>
        </form>
      )}

      {draft && <BlockedPhones />}
    </>
  )
}
