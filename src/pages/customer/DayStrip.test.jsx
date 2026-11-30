import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import DayStrip from './DayStrip.jsx'

const render = (value) =>
  renderToString(<DayStrip today="2026-11-30" max="2027-01-29" value={value} labelledBy="date-label" onChange={() => {}} />)

const stubs = (html) => html.match(/<button[^>]*class="week-day[^"]*"[^>]*>/g) || []

describe('DayStrip', () => {
  it('shows the next seven days at once, starting with today and crossing the month', () => {
    const html = render('2026-11-30')

    expect(stubs(html)).toHaveLength(7)
    expect(html).toContain('Today')
    expect(html).toContain('aria-label="Today, Monday, November 30, 2026"')
    expect(html).toContain('aria-label="Tuesday, December 1, 2026"')
    expect(html).toContain('aria-label="Sunday, December 6, 2026"')
  })

  it('marks only the chosen day as pressed', () => {
    const pressed = stubs(render('2026-12-02')).filter((tag) => tag.includes('aria-pressed="true"'))

    expect(pressed).toHaveLength(1)
    expect(pressed[0]).toContain('Wednesday, December 2, 2026')
  })

  it('has no controls that scroll the strip', () => {
    const html = render('2026-11-30')

    expect(html).not.toContain('day-nav')
    expect(html).not.toContain('aria-hidden="true" onClick')
  })

  it('offers a later date, and shows the one that was chosen', () => {
    const open = render('2026-11-30')
    expect(open).toContain('Pick a later date')
    expect(open).not.toContain('Change')

    const chosen = render('2026-12-12')
    expect(stubs(chosen).some((tag) => tag.includes('aria-pressed="true"'))).toBe(false)
    expect(chosen).toContain('Saturday, December 12')
    expect(chosen).toContain('Change')
    expect(chosen).toContain('week-later selected')
  })

  it('keeps the date picker inside the booking window', () => {
    const html = render('2026-11-30')

    expect(html).toContain('min="2026-11-30"')
    expect(html).toContain('max="2027-01-29"')
  })
})
