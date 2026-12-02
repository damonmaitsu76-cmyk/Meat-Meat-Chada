import { formatDuration } from '../../lib/format.js'
import { MAX_SEATS_SHOWN, agoText, minutesOver, minutesSince, plural, slotShare, tileDetails } from '../../lib/floor.js'

const RIM = 33 // the grill plate's rim, in the drawing's 100 × 100 units
const CHAIR_AT = 43 // how far from the middle the chairs stand
// Chairs stand around the plate except for a gap at six o'clock, where the stamp lands.
const GAP = 64 // degrees left free at the bottom

// The table seen from above: a round grill plate with real chairs around it (a seat and a
// backrest), backs to the room and seats to the grill. They leave a gap at six o'clock, where the
// stamp lands, so the stamp never covers a chair. The rim is a meter that fills clockwise as the party
// uses its time slot and stays full once they are over it. Decorative: the label carries the same facts.
function Grill({ capacity, taken, share }) {
  const shown = Math.max(0, Math.min(capacity, MAX_SEATS_SHOWN))
  return (
    <svg className="gs-art" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <g className="gs-chairs">
        {Array.from({ length: shown }, (_, index) => (
          <g key={index} className={`gs-chair${index < taken ? ' taken' : ''}`} transform={`rotate(${180 + GAP / 2 + ((index + 0.5) / shown) * (360 - GAP)} 50 50) translate(50 ${50 - CHAIR_AT})`}>
            <rect x="-4.5" y="-2" width="9" height="7" rx="1.6" />
            <rect x="-5.5" y="-5" width="11" height="2.4" rx="1.2" />
          </g>
        ))}
      </g>
      <circle className="gs-plate" cx="50" cy="50" r={RIM - 4} />
      <circle className="gs-rim" cx="50" cy="50" r={RIM} />
      {share > 0 && <circle className="gs-meter" cx="50" cy="50" r={RIM} pathLength="100" strokeDasharray={`${(share * 100).toFixed(1)} 100`} />}
    </svg>
  )
}

// One table: a grill plate with the table number inked large in its middle, chairs around it,
// and a rubber stamp pressed over the plate's edge that says the state in words with a mono time.
// A cold grill (dashed rim, pale number, empty chairs, no stamp) is an open table. A lit one is
// charcoal with a white number, a filled chair per guest and a rim that fills with the time slot;
// past the slot the rim turns amber and the stamp reads "Over time". Someone at an unseated table's
// menu pulls the chairs back and is stamped "At the menu", so it is never red alone.
export default function FloorTile({ table, session, booking, requestCount, presence = null, slotMinutes, now, onSelect }) {
  const present = Boolean(presence)
  const { tone, state, name, party, time } = tileDetails(table, session, booking)
  const seated = session ? minutesSince(session.seated_at, now) : null
  const over = session ? minutesOver(session.seated_at, slotMinutes, now) : 0
  const share = session ? slotShare(seated, slotMinutes) : 0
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

  const stampWord = state ? (over > 0 ? 'Over time' : state) : present ? 'At the menu' : ''
  const stampTime = state ? stamp : present ? waited : ''
  const lines = state
    ? [name, party > 0 ? plural(party, 'guest', 'guests') : plural(table.capacity, 'seat', 'seats')].filter(Boolean)
    : [present ? phones || 'Tap to seat' : plural(table.capacity, 'seat', 'seats')]

  return (
    <button className={`tile gs ${tone}${over > 0 ? ' over' : ''}${present ? ' present' : ''}${stampWord ? ' stamped' : ''}`} type="button" aria-label={spoken} onClick={onSelect}>
      <span className="gs-plate-box">
        <Grill capacity={table.capacity} taken={session ? session.party_size : 0} share={share} />
        <strong className="tile-number" data-digits={String(table.table_number).length}>{table.table_number}</strong>
      </span>

      {stampWord && (
        <span key={`${tone}-${present}-${over > 0}`} className="gs-stamp">
          <span className="gs-stamp-word">{stampWord}</span>
          {stampTime && <span className="ticket gs-stamp-time">{stampTime}</span>}
        </span>
      )}

      <span className="gs-caption">
        {requestCount > 0 && <span className="tile-flag">{plural(requestCount, 'request', 'requests')}</span>}
        {lines.map((line, index) => (
          <span key={index} className={index === 0 && state && name ? 'gs-guest' : 'gs-meta'}>{line}</span>
        ))}
        {/* A booked table someone is already at: often the party arriving early. */}
        {state && present && <span className="gs-meta gs-alert">At the menu · {waited}</span>}
      </span>
    </button>
  )
}
