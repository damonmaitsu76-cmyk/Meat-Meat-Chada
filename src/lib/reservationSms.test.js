import { describe, expect, it } from 'vitest'
import { smsHref, smsText } from './reservationSms.js'

const base = { customer_name: 'ANA REYES', contact_number: '09171234567', guest_count: 4, reservation_date: '2026-12-05', reservation_time: '19:00:00', reservation_code: 'CH-7K4M2X' }

describe('reservation text messages', () => {
  it('asks a pending guest to confirm', () => {
    expect(smsText({ ...base, status: 'pending' }, '2026-12-05')).toBe('Hi Ana Reyes, this is Samgyup Chada. Please reply YES to confirm your table for 4 (Today at 7:00 PM).')
  })

  it('sends an approved guest their reservation ID', () => {
    expect(smsText({ ...base, status: 'approved' }, '2026-12-01')).toBe('Confirmed: table for 4, Sat Dec 5, 7:00 PM, ID CH-7K4M2X. Show this ID when you arrive. - Samgyup Chada')
  })

  it('opens a blank message for any other status', () => {
    expect(smsHref({ ...base, status: 'arrived' }, '2026-12-05')).toBe('sms:09171234567')
  })

  it('puts the text in the link', () => {
    expect(smsHref({ ...base, status: 'approved' }, '2026-12-01')).toMatch(/^sms:09171234567\?&body=Confirmed%3A%20table%20for%204/)
  })
})
