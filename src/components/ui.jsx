import { useId, useRef, useState } from 'react'
import { STATUS_LABEL, STATUS_TONE } from '../lib/vocab.js'
import { useReportLive } from './liveStatus.js'

export function Button({ variant = 'primary', size, className = '', ...props }) {
  const classes = ['btn', variant === 'primary' ? '' : variant, size === 'small' ? 'small' : '', className]
    .filter(Boolean)
    .join(' ')
  return <button className={classes} {...props} />
}

export function Field({ label, hint, error, id, className = '', children, ...props }) {
  const generatedId = useId().replace(/:/g, '')
  const controlId = id || props.name || `field-${generatedId}`
  const hintId = hint ? `${controlId}-hint` : undefined
  const errorId = error ? `${controlId}-error` : undefined
  return (
    <label className={`field ${className}`.trim()} htmlFor={controlId}>
      <span>{label}</span>
      {children || (
        <input
          id={controlId}
          {...props}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        />
      )}
      {hint && <small className="field-hint" id={hintId}>{hint}</small>}
      {error && <small className="field-error" id={errorId}>{error}</small>}
    </label>
  )
}

// The words and tone come from src/lib/vocab.js, so a status reads the same on every screen.
export function StatusChip({ status, children, className = '' }) {
  const tone = STATUS_TONE[status] || 'muted'
  const label = STATUS_LABEL[status] || status || 'Unknown'
  return <span className={`status-chip ${tone} ${className}`.trim()}>{children || label}</span>
}

const NOTICE_EXIT_MS = 200 // keep in step with --t-exit in tokens.css

export function Notice({ tone = 'info', action, onDismiss, children, className = '' }) {
  const ref = useRef(null)
  const done = useRef(false)
  const [leaveHeight, setLeaveHeight] = useState(null) // set while the notice folds away

  function finish() {
    if (done.current) return
    done.current = true
    onDismiss()
  }

  // Fold away first, then tell the screen. Without motion, tell it at once.
  function dismiss() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish()
      return
    }
    setLeaveHeight(ref.current?.offsetHeight ?? 0)
    setTimeout(finish, NOTICE_EXIT_MS + 80) // in case the animation never reports that it ended
  }

  const leaving = leaveHeight !== null
  return (
    <div
      ref={ref}
      className={`notice notice-${tone} ${leaving ? 'leaving' : ''} ${className}`.replace(/\s+/g, ' ').trim()}
      role="status"
      style={leaving ? { '--leave-height': `${leaveHeight}px` } : undefined}
      onAnimationEnd={(event) => { if (leaving && event.target === event.currentTarget) finish() }}
    >
      <div>{children}</div>
      {action}
      {onDismiss && (
        <button type="button" className="notice-dismiss" aria-label="Dismiss" disabled={leaving} onClick={dismiss}>
          ×
        </button>
      )}
    </div>
  )
}

export function RecordCard({ title, subtitle, meta, status, children, actions, className = '' }) {
  return (
    <article className={`record-card ${className}`.trim()}>
      <div className="record-head">
        <div className="record-title-wrap">
          {title && <h2 className="record-title">{title}</h2>}
          {subtitle && <p className="record-subtitle">{subtitle}</p>}
        </div>
        {status}
      </div>
      {meta && <div className="record-meta">{meta}</div>}
      {children && <div className="record-body">{children}</div>}
      {actions && <div className="record-actions">{actions}</div>}
    </article>
  )
}

export function ResponsiveRecords({ headers, records, className = '' }) {
  return (
    <div className={`responsive-records ${className}`.trim()}>
      <div className="record-cards">
        {records.map((record) => <div key={record.key}>{record.card}</div>)}
      </div>
      <div className="records-table-wrap">
        <table className="q-table">
          <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
          <tbody>
            {records.map((record) => (
              <tr key={record.key}>
                {record.cells.map((cell, index) => <td key={`${record.key}-${index}`}>{cell}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function FilterTabs({ items, value, onChange, label = 'Filters' }) {
  return (
    <div
      className="filter-tabs"
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const buttons = Array.from(event.currentTarget.querySelectorAll('[data-filter-tab]'))
        const current = buttons.indexOf(event.target)
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
        buttons[next]?.focus()
        if (items[next]) onChange(items[next].key)
      }}
    >
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          data-filter-tab
          aria-pressed={value === item.key}
          aria-label={item.ariaLabel}
          className={`filter-tab ${value === item.key ? 'active' : ''}`}
          onClick={() => onChange(item.key)}
        >
      {item.label}{item.count > 0 && <span className="filter-count">{item.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Segmented({ items, value, onChange, label, disabled = false }) {
  function move(event) {
    if (disabled) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(event.currentTarget.querySelectorAll('[data-segmented-radio]'))
    const current = buttons.indexOf(event.target)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length
    if (items[next]) onChange(items[next].key)
    buttons[next]?.focus()
  }

  return (
    <div className="segmented" role="radiogroup" aria-label={label} onKeyDown={move}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          data-segmented-radio
          aria-checked={value === item.key}
          tabIndex={value === item.key ? 0 : -1}
          disabled={disabled}
          className="segmented-option"
          onClick={() => onChange(item.key)}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}

export function RadioCards({ items, value, onChange, label }) {
  function move(event) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const buttons = Array.from(event.currentTarget.querySelectorAll('[data-radio-card]'))
    const current = buttons.indexOf(event.target)
    const next = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? buttons.length - 1
        : (current + (['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1) + buttons.length) % buttons.length
    if (items[next]) onChange(items[next].key)
    buttons[next]?.focus()
  }

  const hasValue = items.some((item) => item.key === value)
  return (
    <div className="radio-cards" role="radiogroup" aria-label={label} onKeyDown={move}>
      {items.map((item, index) => (
        <button
          key={item.key}
          type="button"
          role="radio"
          data-radio-card
          aria-checked={value === item.key}
          tabIndex={value === item.key || (!hasValue && index === 0) ? 0 : -1}
          className={`radio-card ${value === item.key ? 'selected' : ''}`}
          onClick={() => onChange(item.key)}
        >
          <span className="radio-card-label">{item.label}</span>
          {item.description && <span className="radio-card-description">{item.description}</span>}
        </button>
      ))}
    </div>
  )
}

export function Disclosure({ label, children, className = '', open = false }) {
  return (
    <details className={`disclosure ${className}`.trim()} open={open || undefined}>
      <summary>{label}</summary>
      <div className="disclosure-body">{children}</div>
    </details>
  )
}

export function Stepper({ value, onChange, label, max = Infinity, min = 0 }) {
  return (
    <div className="stepper">
      <button type="button" aria-label={`Decrease ${label}`} disabled={value <= min} onClick={() => onChange(-1)}>−</button>
      <span aria-label={`${value} ${label}`} className="stepper-value">{value}</span>
      <button type="button" aria-label={`Increase ${label}`} disabled={value >= max} onClick={() => onChange(1)}>+</button>
    </div>
  )
}

export function Switch({ checked, label, onChange, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className="switch"
      disabled={disabled}
      onClick={onChange}
    />
  )
}

export function FileDrop({ file, onFile, onError, inputKey }) {
  const inputId = `file-drop-${useId().replace(/:/g, '')}`
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)

  function accept(candidate) {
    if (!candidate) return
    if (!candidate.name.toLowerCase().endsWith('.csv')) {
      onFile(null)
      onError('Choose a .csv file.')
      if (inputRef.current) inputRef.current.value = ''
      return
    }
    onError('')
    onFile(candidate)
  }

  return (
    <div
      className={`file-drop ${dragging ? 'dragging' : ''}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
      onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false) }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); accept(event.dataTransfer.files?.[0]) }}
    >
      <input
        key={inputKey}
        ref={inputRef}
        id={inputId}
        className="sr-only"
        type="file"
        tabIndex={-1}
        accept=".csv,text/csv"
        onChange={(event) => accept(event.target.files?.[0])}
      />
      <label className="sr-only" htmlFor={inputId}>CSV file</label>
      {file ? (
        <div className="file-drop-selected">
          <span className="file-drop-meta"><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(1)} KB</small></span>
          <Button variant="ghost" size="small" type="button" onClick={() => { onFile(null); onError(''); if (inputRef.current) inputRef.current.value = '' }}>Remove</Button>
        </div>
      ) : (
        <div className="file-drop-idle">
          <span className="file-drop-hint">Drop a CSV file here</span>
          <Button variant="secondary" type="button" onClick={() => inputRef.current?.click()}>Choose file</Button>
        </div>
      )}
    </div>
  )
}

export function EmptyState({ children, action, className = '' }) {
  return <div className={`empty-state ${className}`.trim()} role="status"><p>{children}</p>{action}</div>
}

export function PageToolbar({ title, live, action, className = '' }) {
  useReportLive(live)
  if (!action) return <h1 className="sr-only">{title}</h1>

  return (
    <div className={`page-toolbar ${className}`.trim()}>
      <h1 className="sr-only">{title}</h1>
      <div className="page-toolbar-action">{action}</div>
    </div>
  )
}

export function LiveIndicator({ live }) {
  return (
    <span className={`staff-live ${live ? 'on' : 'off'}`} aria-live="polite">
      <span className="live-dot" aria-hidden="true" />
      {live ? <span className="sr-only">Live</span> : <span>Reconnecting</span>}
    </span>
  )
}


// Grey outlines in the shape of what is loading, shown instead of "Loading…" text. They fade in
// after a moment, so a fast load never flashes them, and shimmer while they wait (motion.css).
// Screen readers hear the label.
const SKELETON_COUNT = { rows: 6, cards: 3, tiles: 8, figures: 3, form: 3, times: 12, page: 4, square: 1 }

function skeletonShapes(variant, count) {
  const list = Array.from({ length: count }, (_, index) => index)
  switch (variant) {
    case 'cards':
      return list.map((index) => (
        <div className="sk-card" key={index}>
          <span className="sk-bone sk-title" />
          <span className="sk-bone sk-line" />
          <span className="sk-bone sk-line sk-short" />
          <span className="sk-bone sk-button" />
        </div>
      ))
    case 'tiles':
      return list.map((index) => <div className="sk-tile" key={index}><span className="sk-bone sk-number" /></div>)
    case 'figures':
      return list.map((index) => <div className="sk-figure" key={index}><span className="sk-bone sk-number" /><span className="sk-bone sk-line sk-short" /></div>)
    case 'form':
      return list.map((index) => <div className="sk-field" key={index}><span className="sk-bone sk-label" /><span className="sk-bone sk-input" /></div>)
    case 'times':
      return list.map((index) => <span className="sk-bone sk-time" key={index} />)
    case 'square':
      return <span className="sk-bone sk-square" />
    case 'page':
      return (
        <>
          <span className="sk-bone sk-masthead" />
          <span className="sk-bone sk-title" />
          {list.map((index) => <div className="sk-row" key={index}><span className="sk-bone sk-line" /><span className="sk-bone sk-chip" /></div>)}
        </>
      )
    default:
      return list.map((index) => <div className="sk-row" key={index}><span className="sk-bone sk-line" /><span className="sk-bone sk-chip" /></div>)
  }
}

export function Skeleton({ label, variant = 'rows', count, className = '' }) {
  return (
    <div className={`skeleton skeleton-${variant} ${className}`.trim()} role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="skeleton-shapes" aria-hidden="true">{skeletonShapes(variant, count ?? SKELETON_COUNT[variant] ?? 3)}</div>
    </div>
  )
}
