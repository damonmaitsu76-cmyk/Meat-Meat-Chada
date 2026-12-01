import { Link, useNavigate } from 'react-router-dom'
import { withViewTransition } from '../../lib/viewTransition.js'
import { agoText, glue, minutesSince, nextReservation, requestSummary, reservationLine } from '../../lib/floor.js'

function Chevron() {
  return (
    <svg className="attention-chevron" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// A row opens another screen (to), or something on this one (onClick).
function Row({ to, onClick, count, label, detail }) {
  const navigate = useNavigate()
  const spoken = `${count} ${label}${detail ? `. ${detail}` : ''}`
  const inside = (
    <>
      <strong className="attention-count">{count}</strong>
      <span className="attention-text">
        <span className="attention-label">{label}</span>
        {detail && <span className="attention-detail">{detail}</span>}
      </span>
      <Chevron />
    </>
  )
  return (
    <li>
      {onClick ? (
        <button className="attention-row" type="button" onClick={onClick} aria-label={spoken}>{inside}</button>
      ) : (
        <Link className="attention-row" to={to} onClick={withViewTransition(navigate, to)} aria-label={spoken}>{inside}</Link>
      )}
    </li>
  )
}

// Only what needs a person right now. With nothing to do, the rail on a wide screen keeps its
// label and says so, so it never reads as empty space. On a phone the section is simply absent.
export default function AttentionList({ requests, pendingReservations, presentTables = [], tablesById, today, now, onSelectTable }) {
  if (requests.length === 0 && pendingReservations.length === 0 && presentTables.length === 0) {
    return (
      <section className="attention attention-empty" aria-labelledby="attention-title">
        <h2 id="attention-title">Needs attention</h2>
        <p className="attention-clear">Nothing right now. Open requests, reservations waiting for approval and unseated tables where someone has the menu open show up here.</p>
      </section>
    )
  }

  const next = nextReservation(pendingReservations)
  const waiting = pendingReservations.length

  return (
    <section className="attention" aria-labelledby="attention-title">
      <h2 id="attention-title">Needs attention</h2>
      <ul className="attention-list">
        {presentTables.length > 0 && (
          // Earliest first; the row opens that table so staff can seat the guests or turn the phone away.
          <Row
            onClick={() => onSelectTable(presentTables[0].table_id)}
            count={presentTables.length}
            label={presentTables.length === 1 ? `Someone at the menu of Table ${presentTables[0].table.table_number}` : 'Unseated tables with someone at the menu'}
            detail={glue(presentTables.map((p) => `${presentTables.length > 1 ? `Table ${p.table.table_number}, opened` : 'Not seated yet. Opened'} ${agoText(minutesSince(p.since, now))}`).join(' · '))}
          />
        )}
        {requests.length > 0 && (
          <Row
            to="/staff/requests"
            count={requests.length}
            label={`Active ${requests.length === 1 ? 'request' : 'requests'}`}
            detail={glue(requestSummary(requests, tablesById, now))}
          />
        )}
        {waiting > 0 && (
          <Row
            to="/staff/reservations"
            count={waiting}
            label={`${waiting === 1 ? 'Reservation' : 'Reservations'} waiting for approval`}
            detail={glue(`${waiting > 1 ? 'Earliest: ' : ''}${reservationLine(next, today)}`)}
          />
        )}
      </ul>
    </section>
  )
}
