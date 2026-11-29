import { useCallback, useEffect, useRef } from 'react'
import { dayParts, fmtDate, shiftDate } from '../../lib/dates.js'

const QUICK_DAYS = 7

function Calendar() {
  return (
    <svg className="day-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  )
}

function Arrow({ direction }) {
  return (
    <svg className="day-nav-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
      <path d={direction < 0 ? 'M10 3.5 5.5 8 10 12.5' : 'M6 3.5 10.5 8 6 12.5'} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

// The next seven days to tap, as a carousel: swipe it, or use the arrows with a mouse. The tiles at
// either edge shrink and fade as they leave (see motion.css). One more tile, "Later", stays at the
// right edge outside the carousel and opens the phone's own date picker for anything further out,
// up to the booking limit. When a date from the picker is chosen, that tile shows it.
export default function DayStrip({ today, max, value, onChange, labelledBy }) {
  const picker = useRef(null)
  const carousel = useRef(null)
  const track = useRef(null)
  const days = Array.from({ length: QUICK_DAYS }, (_, index) => shiftDate(today, index))
  const farther = Boolean(value) && !days.includes(value)

  // Which arrow still has somewhere to go. It is written straight onto the element, so scrolling
  // never renders the strip again.
  const syncEdges = useCallback(() => {
    const strip = track.current
    const root = carousel.current
    if (!strip || !root) return
    root.dataset.start = String(strip.scrollLeft <= 1)
    root.dataset.end = String(strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1)
  }, [])

  useEffect(() => {
    syncEdges()
    const strip = track.current
    if (!strip || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(syncEdges)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [syncEdges])

  // A chosen day that sits past an edge of the carousel slides into view. Only the strip scrolls,
  // never the page.
  useEffect(() => {
    const strip = track.current
    const chosen = strip?.querySelector('.day[aria-pressed="true"]')
    if (!strip || !chosen) return
    const edge = parseFloat(getComputedStyle(strip).paddingLeft) || 0
    const box = strip.getBoundingClientRect()
    const tile = chosen.getBoundingClientRect()
    if (tile.left < box.left + edge) strip.scrollBy({ left: tile.left - box.left - edge, behavior: 'smooth' })
    else if (tile.right > box.right - edge) strip.scrollBy({ left: tile.right - box.right + edge, behavior: 'smooth' })
  }, [value])

  function page(direction) {
    const strip = track.current
    if (strip) strip.scrollBy({ left: direction * strip.clientWidth * 0.8, behavior: 'smooth' })
  }

  function openPicker() {
    const input = picker.current
    if (!input) return
    try { input.showPicker() } catch { input.focus(); input.click() }
  }

  const far = farther ? dayParts(value) : null
  return (
    <div className="day-carousel" ref={carousel} data-start="true" data-end="false" role="group" aria-labelledby={labelledBy}>
      <div className="day-viewport">
        <div className="day-strip" ref={track} onScroll={syncEdges}>
          {days.map((ymd, index) => {
            const { weekday, day, month } = dayParts(ymd)
            const selected = value === ymd
            return (
              <div className="day-cell" key={ymd}>
                <button type="button" className={`day ${selected ? 'selected' : ''}`.trim()} aria-pressed={selected} aria-label={fmtDate(ymd)} onClick={() => onChange(ymd)}>
                  <span className="day-name">{index === 0 ? 'Today' : weekday}</span>
                  <strong className="day-number">{day}</strong>
                  <span className="day-month">{month}</span>
                </button>
              </div>
            )
          })}
        </div>
        {/* For a mouse: the strip cannot be swiped, and it has no scrollbar. Keyboard and screen reader
            users move through the days themselves, so the arrows are left out of both. */}
        <button type="button" className="day-nav prev" tabIndex={-1} aria-hidden="true" onClick={() => page(-1)}><Arrow direction={-1} /></button>
        <button type="button" className="day-nav next" tabIndex={-1} aria-hidden="true" onClick={() => page(1)}><Arrow direction={1} /></button>
      </div>
      <span className="day-more">
        <button
          type="button"
          className={`day ${farther ? 'selected' : ''}`.trim()}
          aria-pressed={farther}
          aria-label={farther ? `${fmtDate(value)}. Choose a different date` : 'Choose another date'}
          onClick={openPicker}
        >
          {far ? (
            <>
              <span className="day-name">{far.weekday}</span>
              <strong className="day-number">{far.day}</strong>
              <span className="day-month">{far.month}</span>
            </>
          ) : (
            <>
              <span className="day-name">Later</span>
              <Calendar />
              <span className="day-month">Pick</span>
            </>
          )}
        </button>
        <input
          ref={picker}
          className="sr-only"
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          min={today}
          max={max}
          value={value}
          onChange={(event) => { if (event.target.value) onChange(event.target.value) }}
        />
      </span>
    </div>
  )
}
