import { useState } from 'react'
import { startOfDay, addDays, isoDay, fmtDate, rightNow } from '../core/format'
import { ALL } from '../core/model'

const RANGES = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7', '7 days'],
  ['30', '30 days'],
  ['month', 'This month'],
  ['custom', 'Custom'],
]
const HOURS = Array.from({ length: 25 }, (_, h) => h)

// Date range + time-of-day filter, with the previous period of equal length for comparison
export function useRange(initial = '7') {
  const [key, setKey] = useState(initial)
  const [from, setFrom] = useState(isoDay(addDays(new Date(rightNow()), -6)))
  const [to, setTo] = useState(isoDay(new Date(rightNow())))
  const pickFrom = (v) => {
    if (!v) return
    if (v > to) {
      setFrom(to)
      setTo(v)
    } else setFrom(v)
  }
  const pickTo = (v) => {
    if (!v) return
    if (v < from) {
      setTo(from)
      setFrom(v)
    } else setTo(v)
  }
  const [h1, setH1] = useState(0)
  const [h2, setH2] = useState(24)
  const today = startOfDay(new Date(rightNow()))
  let a, b
  if (key === 'today') {
    a = today
    b = addDays(today, 1)
  } else if (key === 'yesterday') {
    a = addDays(today, -1)
    b = today
  } else if (key === '7') {
    a = addDays(today, -6)
    b = addDays(today, 1)
  } else if (key === '30') {
    a = addDays(today, -29)
    b = addDays(today, 1)
  } else if (key === 'month') {
    a = new Date(today.getFullYear(), today.getMonth(), 1)
    b = addDays(today, 1)
  } else {
    a = startOfDay(new Date(from))
    b = addDays(startOfDay(new Date(to)), 1)
  }
  a = a.getTime()
  b = b.getTime()
  const days = Math.round((b - a) / 86400000)
  const prevA =
    key === 'month'
      ? new Date(new Date(a).getFullYear(), new Date(a).getMonth() - 1, 1).getTime()
      : addDays(a, -days).getTime()
  const prevB = key === 'month' ? addDays(prevA, days).getTime() : a
  const allDay = h1 === 0 && h2 === 24
  const inHours = (ts) => {
    if (allDay) return true
    const h = new Date(ts).getHours() + new Date(ts).getMinutes() / 60
    return h >= h1 && h < h2
  }
  const ui = (
    <>
      <div className="seg">
        {RANGES.map(([k, l]) => (
          <button key={k} className={key === k ? 'on' : ''} onClick={() => setKey(k)}>
            {l}
          </button>
        ))}
      </div>
      {key === 'custom' && (
        <>
          <input
            className="input"
            type="date"
            lang="en-GB"
            aria-label="From"
            value={from}
            max={to}
            onChange={(e) => pickFrom(e.target.value)}
          />
          <span className="muted">to</span>
          <input
            className="input"
            type="date"
            lang="en-GB"
            aria-label="To"
            value={to}
            min={from}
            onChange={(e) => pickTo(e.target.value)}
          />
          <span className="small muted">
            {fmtDate(from + 'T00:00')} – {fmtDate(to + 'T00:00')}
          </span>
        </>
      )}
      <select
        className="input"
        value={allDay ? 'all' : 'custom'}
        onChange={(e) => {
          if (e.target.value === 'all') {
            setH1(0)
            setH2(24)
          } else {
            setH1(8)
            setH2(12)
          }
        }}
        aria-label="Time of day"
      >
        <option value="all">All day</option>
        <option value="custom">Time of day…</option>
      </select>
      {!allDay && (
        <>
          <select aria-label="From hour" className="input" value={h1} onChange={(e) => setH1(+e.target.value)}>
            {HOURS.slice(0, 24).map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
          <span className="muted">to</span>
          <select aria-label="To hour" className="input" value={h2} onChange={(e) => setH2(+e.target.value)}>
            {HOURS.slice(1).map((h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </select>
        </>
      )}
    </>
  )
  const label = (key === 'custom' ? `${from}_${to}` : key) + (allDay ? '' : `_${h1}-${h2}h`)
  return { a, b, prevA, prevB, ui, label, inHours, allDay }
}

export function filterReceipts(db, { a, b, inHours }, storeId, emp = 'all') {
  return db.receipts.filter(
    (r) =>
      r.date >= a &&
      r.date < b &&
      inHours(r.date) &&
      (storeId === ALL || !storeId || r.storeId === storeId) &&
      (emp === 'all' || r.employeeId === emp),
  )
}

export function Delta({ now, prev }) {
  if (!prev) return <span className="delta muted">—</span>
  const p = ((now - prev) / Math.abs(prev)) * 100
  const up = p >= 0
  return (
    <span className={'delta ' + (up ? 'up' : 'down')}>
      {up ? '▲' : '▼'} {Math.abs(p).toFixed(0)}%
    </span>
  )
}
