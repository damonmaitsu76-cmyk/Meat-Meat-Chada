import { formatDuration } from '../../lib/format.js'
import { agoText, minutesOver, minutesSince, plural, seatLayout, tileDetails } from '../../lib/floor.js'

// Chairs along one long side of the table. Decorative: the tile's label carries the same facts.
function Seats({ side, seats }) {
  if (seats.length === 0) return null
  return (
    <span className={`seats ${side}`} aria-hidden="true">
      {seats.map((taken, index) => (
        <span key={index} className={`seat ${taken ? 'taken' : ''}`} />
      ))}
    </span>
  )
}

// One table on the floor. An open table is a dashed outline, like a table drawn on a plan;
// a table in use fills in, with a ticket-style block that says who is there and for how long.
// A session never ends by itself, so a party past its time slot is marked "Over time" until staff end it.
// A table nobody is seated at changes while someone has its QR menu open: its chairs are pulled
// out, as if a guest just sat down, and the foot says "At the menu" with how long ago. It is said in
// words, not only in red, and it never pulses: the dashboard's toast and sound already announce it.
export default function FloorTile({ table, session, booking, requestCount, presence = null, slotMinutes, now, onSelect }) {
  const present = Boolean(presence)
  const { tone, state, name, party, time } = tileDetails(table, session, booking)
  const seats = seatLayout(table.capacity, session ? session.party_size : 0)
  const seated = session ? minutesSince(session.seated_at, now) : null
  const over = session ? minutesOver(session.seated_at, slotMinutes, now) : 0
  const stateWord = over > 0 ? 'Over time' : state
  const stamp = over > 0 ? `+${formatDuration(over)}` : seated !== null ? formatDuration(seated) : time
  const waited = present ? formatDuration(minutesSince(presence.since, now)) : ''
  const phones = present && presence.devices > 1 ? plural(presence.devices, 'phone', 'phones') : ''

  const spoken = [
    `Table ${table.table_number}`,
    plural(table.capacity, 'seat', 'seats'),
    state ? state.toLowerCase() : 'available',
    name,
    party > 0 ? plural(party, 'guest', 'guests') : '',
    seated !== null ? `seated ${agoText(seated)}` : time,
    over > 0 ? `${formatDuration(over)} past the ${slotMinutes} minute time slot` : '',
    requestCount > 0 ? `${plural(requestCount, 'open request', 'open requests')}` : '',
    present ? `${phones || 'someone'} at the menu, opened ${waited === 'just now' ? 'just now' : `${waited} ago`}` : '',
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <button className={`tile ${tone}${over > 0 ? ' over' : ''}${present ? ' present' : ''}`} type="button" aria-label={spoken} onClick={onSelect}>
      <Seats side="top" seats={seats.top} />
      <Seats side="bottom" seats={seats.bottom} />

      <span className="tile-head">
        <span className="tile-id">
          <span className="tile-label">Table</span>
          <strong className="tile-number" data-digits={String(table.table_number).length}>{table.table_number}</strong>
        </span>
        {requestCount > 0 && <span className="tile-flag">{plural(requestCount, 'request', 'requests')}</span>}
      </span>

      {state ? (
        <span key={tone} className="tile-foot">
          <span className="tile-state-row">
            <span className="tile-state-word">{stateWord}</span>
            {stamp && <span className="ticket tile-stamp">{stamp}</span>}
          </span>
          {name && <span className="tile-guest">{name}</span>}
          {party > 0 && <span className="tile-party">{plural(party, 'guest', 'guests')}</span>}
          {/* A booked table someone is already at: often the party arriving early. */}
          {present && <span className="tile-present-line">At the menu</span>}
        </span>
      ) : present ? (
        <span key="present" className="tile-foot tile-present-foot">
          <span className="tile-state-word">At the menu</span>
          <span className="ticket tile-stamp">{waited}</span>
          <span className="tile-party">{phones || 'Tap to seat'}</span>
        </span>
      ) : (
        <span className="tile-capacity">{plural(table.capacity, 'seat', 'seats')}</span>
      )}
    </button>
  )
}
