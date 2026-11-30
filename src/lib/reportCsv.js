// The Reports screen's "Export CSV", built here so it can be tested without React.
//
// The file is meant to be opened in Excel by a manager or the owner, so it says what it is:
//   1. a title block (what, which period, when it was exported),
//   2. a Summary table that matches the Reports screen: group, measure, value, and a plain
//      sentence on what the number counts,
//   3. a Daily table, one row per day of the period, with the weekday and a Total row.
// Each part has its own header row and the parts are separated by one blank row.
import Papa from 'papaparse'

// A cell that starts with = + - or @ would run as a formula when the CSV is opened in Excel.
const SAFE_CSV = { escapeFormulae: true }
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// 'YYYY-MM-DD' -> 'Sun'. Works on the date text, so the viewer's time zone cannot move it a day.
export function weekdayOf(ymd) {
  const [year, month, day] = ymd.split('-').map(Number)
  return WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
}

// Arrival rate = arrived out of (arrived + no-shows). Bookings still open, declined or cancelled
// are left out. percent is null when no booking has been settled yet. The screen and the CSV share this.
export function arrivalFigures(reservations) {
  const resolved = reservations ? reservations.arrived + reservations.no_show : 0
  return { resolved, percent: resolved > 0 ? Math.round((reservations.arrived / resolved) * 100) : null }
}

// Manila wall-clock time as 'YYYY-MM-DD HH:MM'. The Swedish locale prints exactly that shape.
function manilaStamp(date) {
  return date.toLocaleString('sv-SE', { timeZone: 'Asia/Manila' }).slice(0, 16)
}

const sum = (daily, key) => daily.reduce((total, day) => total + day[key], 0)

export function buildReportCsv({ report, from, to, exportedAt = new Date() }) {
  const { reservations, sessions, requests, daily } = report
  const { percent } = arrivalFigures(reservations)

  const summary = [
    ['Group', 'Measure', 'Value', 'What it counts'],
    ['Guests', 'Guests served', sessions.guests, 'People seated in the period, walk-ins and reservations together'],
    ['Guests', 'Seated from walk-ins', sessions.walk_in_guests, 'Seated by staff without a booking'],
    ['Guests', 'Seated from reservations', sessions.reservation_guests, 'Seated after their booking was confirmed on arrival'],
    ['Guests', 'Parties seated', sessions.parties, 'Groups of guests seated'],
    ['Guests', 'Tables freed automatically', sessions.ended_by_system, 'Sessions the system ended after the party went quiet; the rest were ended by staff or are still seated'],
    ['Reservations', 'Reservation requests', reservations.total, 'Bookings for a date in the period, whatever happened to them'],
    ['Reservations', 'Arrived', reservations.arrived, 'The guest came and was seated'],
    ['Reservations', 'No-shows', reservations.no_show, 'The guest did not come, and the table was released after the grace period'],
    ['Reservations', 'Approved and still to arrive', reservations.approved, 'Approved bookings whose guests have not been seated yet'],
    ['Reservations', 'Waiting for approval', reservations.pending, 'Requests that no staff member has answered yet'],
    ['Reservations', 'Declined', reservations.declined, 'Declined by staff'],
    ['Reservations', 'Expired', reservations.expired, 'Closed because nobody answered before the booked time'],
    ['Reservations', 'Cancelled by guest', reservations.cancelled_by_guest, 'The guest cancelled from the reservation page'],
    ['Reservations', 'Cancelled by staff', reservations.cancelled_by_staff, 'Staff cancelled an approved booking'],
    ['Reservations', 'Arrival rate', percent === null ? '' : `${percent}%`, 'Arrived out of arrived plus no-shows. Open, declined, expired and cancelled bookings are left out'],
    ['Table requests', 'Requests sent', requests.total, 'Requests sent from tables. Rejected requests are not counted'],
    ['Table requests', 'Requests served', requests.served, 'Requests that staff marked served'],
    ['Table requests', 'Requests rejected', requests.rejected, 'Requests staff rejected (pranks, the wrong table)'],
    ['Table requests', 'Average minutes from sent to served', requests.avg_serve_minutes ?? '', 'Served requests only'],
  ]

  const dailyRows = [
    ['Date', 'Day', 'Guests served', 'Reservation requests', 'Arrived', 'No-shows', 'Table requests'],
    ...daily.map((day) => [day.day, weekdayOf(day.day), day.guests, day.reservations, day.arrived, day.no_shows, day.requests]),
    ['Total', '', sum(daily, 'guests'), sum(daily, 'reservations'), sum(daily, 'arrived'), sum(daily, 'no_shows'), sum(daily, 'requests')],
  ]

  const rows = [
    ['Samgyup Chada report'],
    ['Period', `${from} to ${to}`],
    ['Days', daily.length],
    ['Exported', `${manilaStamp(exportedAt)} (Manila time)`],
    [],
    ['Summary'],
    ...summary,
    [],
    ['Daily'],
    ...dailyRows,
  ]
  return Papa.unparse(rows, SAFE_CSV)
}
