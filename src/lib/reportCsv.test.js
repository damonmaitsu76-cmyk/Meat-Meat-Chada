import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import { arrivalFigures, buildReportCsv, weekdayOf } from './reportCsv.js'

const day = (date, reservations, arrived, no_shows, guests, requests) => ({ day: date, reservations, arrived, no_shows, guests, requests })

const report = {
  reservations: { total: 15, pending: 0, approved: 1, arrived: 6, no_show: 2, declined: 3, expired: 1, cancelled_by_guest: 1, cancelled_by_staff: 1 },
  sessions: { parties: 12, guests: 89, walk_in_guests: 70, reservation_guests: 19, ended_by_system: 4 },
  requests: { total: 53, served: 50, rejected: 2, avg_serve_minutes: 49.5 },
  daily: [
    day('2026-11-27', 0, 0, 0, 0, 0),
    day('2026-11-28', 1, 0, 0, 67, 3),
    day('2026-11-29', 1, 0, 0, 22, 1),
  ],
}

const exportedAt = new Date('2026-11-29T10:51:00Z') // 18:51 in Manila
const parse = (csv) => Papa.parse(csv, { skipEmptyLines: false }).data

describe('weekdayOf', () => {
  it('reads the weekday from the date text', () => {
    expect(weekdayOf('2026-11-29')).toBe('Sun')
    expect(weekdayOf('2026-11-28')).toBe('Sat')
    expect(weekdayOf('2026-12-01')).toBe('Tue')
  })
})

describe('arrivalFigures', () => {
  it('is arrived out of arrived plus no-shows', () => {
    expect(arrivalFigures({ arrived: 6, no_show: 2 })).toEqual({ resolved: 8, percent: 75 })
  })

  it('has no percent until a booking is settled', () => {
    expect(arrivalFigures({ arrived: 0, no_show: 0 })).toEqual({ resolved: 0, percent: null })
    expect(arrivalFigures(undefined)).toEqual({ resolved: 0, percent: null })
  })
})

describe('buildReportCsv', () => {
  const rows = parse(buildReportCsv({ report, from: '2026-11-27', to: '2026-11-29', exportedAt }))
  const at = (label) => rows.findIndex((row) => row[0] === label && row.length === 1)

  it('opens with a title block that says what, when and how long', () => {
    expect(rows.slice(0, 4)).toEqual([
      ['Samgyup Chada report'],
      ['Period', '2026-11-27 to 2026-11-29'],
      ['Days', '3'],
      ['Exported', '2026-11-29 18:51 (Manila time)'],
    ])
  })

  it('puts a blank row between the parts, and gives each part its own header', () => {
    expect(rows[4]).toEqual([''])
    expect(rows[at('Summary') + 1]).toEqual(['Group', 'Measure', 'Value', 'What it counts'])
    expect(rows[at('Daily') + 1]).toEqual(['Date', 'Day', 'Guests served', 'Reservation requests', 'Arrived', 'No-shows', 'Table requests'])
    expect(rows[at('Daily') - 1]).toEqual([''])
  })

  it('keeps every row of the summary the same width, with a plain-language note', () => {
    const start = at('Summary') + 1
    const end = at('Daily') - 1
    for (const row of rows.slice(start, end)) {
      expect(row).toHaveLength(4)
      expect(row[3]).not.toBe('')
    }
  })

  it('writes the arrival rate and the average serve time', () => {
    const summary = rows.slice(at('Summary') + 2, at('Daily') - 1)
    expect(summary.find((row) => row[1] === 'Arrival rate')[2]).toBe('75%')
    expect(summary.find((row) => row[1] === 'Average minutes from sent to served')[2]).toBe('49.5')
    expect(summary.find((row) => row[1] === 'Seated from walk-ins')[2]).toBe('70')
  })

  it('counts each way a booking can close on its own row', () => {
    const summary = rows.slice(at('Summary') + 2, at('Daily') - 1)
    const value = (measure) => summary.find((row) => row[1] === measure)[2]
    expect([value('Declined'), value('Expired'), value('Cancelled by guest'), value('Cancelled by staff')]).toEqual(['3', '1', '1', '1'])
    expect(value('Requests rejected')).toBe('2')
    expect(value('Tables freed automatically')).toBe('4')
  })

  it('leaves the rate and the average empty when there is nothing to average', () => {
    const empty = {
      ...report,
      reservations: { ...report.reservations, arrived: 0, no_show: 0 },
      requests: { total: 0, served: 0, rejected: 0, avg_serve_minutes: null },
    }
    const parsed = parse(buildReportCsv({ report: empty, from: '2026-11-27', to: '2026-11-29', exportedAt }))
    const summary = parsed.slice(parsed.findIndex((row) => row[0] === 'Summary') + 2)
    expect(summary.find((row) => row[1] === 'Arrival rate')[2]).toBe('')
    expect(summary.find((row) => row[1] === 'Average minutes from sent to served')[2]).toBe('')
  })

  it('lists one row per day with its weekday, then a Total row', () => {
    const daily = rows.slice(at('Daily') + 2).filter((row) => row.length > 1)
    expect(daily).toEqual([
      ['2026-11-27', 'Fri', '0', '0', '0', '0', '0'],
      ['2026-11-28', 'Sat', '67', '1', '0', '0', '3'],
      ['2026-11-29', 'Sun', '22', '1', '0', '0', '1'],
      ['Total', '', '89', '2', '0', '0', '4'],
    ])
  })

  it('uses Windows line endings and never lets a cell run as a formula', () => {
    const csv = buildReportCsv({ report, from: '2026-11-27', to: '2026-11-29', exportedAt })
    expect(csv).toContain('\r\n')
    const tricky = { ...report, daily: [{ ...report.daily[0], day: '=2026-11-27' }] }
    expect(buildReportCsv({ report: tricky, from: 'a', to: 'b', exportedAt })).toContain("'=2026-11-27")
  })
})
