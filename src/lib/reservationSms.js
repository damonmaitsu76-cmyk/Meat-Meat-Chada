import { dayLabel, fmtTime, shortWhen } from './dates.js'
import { displayName } from './format.js'

// The text already written for the phone's messaging app:
//   pending   asks the guest to confirm, so staff know a real person is behind the booking;
//   approved  delivers the reservation ID the guest shows on arrival.
export function smsText(reservation, today) {
  if (reservation.status === 'pending') {
    const when = `${dayLabel(reservation.reservation_date, today)} at ${fmtTime(reservation.reservation_time)}`
    return `Hi ${displayName(reservation.customer_name)}, this is Samgyup Chada. Please reply YES to confirm your table for ${reservation.guest_count} (${when}).`
  }
  if (reservation.status === 'approved') {
    return `Confirmed: table for ${reservation.guest_count}, ${shortWhen(reservation.reservation_date, reservation.reservation_time)}, ID ${reservation.reservation_code}. Show this ID when you arrive. - Samgyup Chada`
  }
  return ''
}

// Opens the phone's messaging app, with the text above when there is one.
export function smsHref(reservation, today) {
  const number = String(reservation.contact_number || '').replace(/[^+0-9]/g, '')
  const text = smsText(reservation, today)
  return text ? `sms:${number}?&body=${encodeURIComponent(text)}` : `sms:${number}`
}
