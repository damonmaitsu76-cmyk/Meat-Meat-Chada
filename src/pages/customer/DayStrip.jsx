import { useRef } from 'react'
import { dayParts, fmtDate, fmtDay, shiftDate } from '../../lib/dates.js'

const WEEK_DAYS = 7

function Calendar() {
  return (
    <svg className="week-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </svg>
  )
}

// The next seven days as one strip of ticket stubs, all in view at once: nothing to swipe, scroll or
// page through, and no control sits on top of a date. Anything further out is one tap away on the
// "Pick a later date" bar under the strip, which opens the phone's own date picker (up to the
// booking limit) and then shows the date that was chosen.
export default function DayStrip({ today, max, value, onChange, labelledBy }) {
  const picker = useRef(null)
  const days = Array.from({ length: WEEK_DAYS }, (_, index) => shiftDate(today, index))
  const later = Boolean(value) && !days.includes(value)

  function openPicker() {
    const input = picker.current
    if (!input) return
    try { input.showPicker() } catch { input.focus(); input.click() }
  }

  return (
    <div className="week" role="group" aria-labelledby={labelledBy}>
      <div className="week-days">
        {days.map((ymd, index) => {
          const { weekday, day, month } = dayParts(ymd)
          const selected = value === ymd
          return (
            <button
              key={ymd}
              type="button"
              className={`week-day ${selected ? 'selected' : ''}`.trim()}
              aria-pressed={selected}
              aria-label={index === 0 ? `Today, ${fmtDate(ymd)}` : fmtDate(ymd)}
              onClick={() => onChange(ymd)}
            >
              <span className="week-name">{index === 0 ? 'Today' : weekday}</span>
              <strong className="week-number">{day}</strong>
              <span className="week-month">{month}</span>
            </button>
          )
        })}
      </div>
      <span className="week-later-wrap">
        <button
          type="button"
          className={`week-later ${later ? 'selected' : ''}`.trim()}
          aria-pressed={later}
          aria-label={later ? `${fmtDate(value)}. Choose a different date` : 'Pick a later date'}
          onClick={openPicker}
        >
          <Calendar />
          <span className="week-later-text">{later ? fmtDay(value) : 'Pick a later date'}</span>
          {later && <span className="week-later-action">Change</span>}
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
