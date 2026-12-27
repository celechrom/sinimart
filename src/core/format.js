// Money, dates, phone numbers, CSV and links: small helpers every screen uses.
import { appHas, ask, tell } from './native'

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3)
export const TILE_COLORS = [
  '#ff7518',
  '#e53935',
  '#d81b60',
  '#8e24aa',
  '#3949ab',
  '#1e88e5',
  '#00897b',
  '#43a047',
  '#7cb342',
  '#fdd835',
  '#6d4c41',
  '#757575',
]
// Round to sen the way people do: half a sen goes away from zero for refunds too (-17.595 → -17.60),
// and 1.005 → 1.01 even though the computer stores it as 1.00499999…
export const r2 = (n) => {
  const v = Number(n) || 0
  const a = Math.round(parseFloat((Math.abs(v) * 100).toPrecision(12))) / 100
  return v < 0 && a ? -a : a
}
// A formatter is slow to make and quick to use. toLocaleString makes one at every call, and every price and every
// time on every list was written that way (a list of 400 rows: a tenth of a second on a shop tablet for the
// formatters alone). Each is made once here and writes exactly the same text.
const amountText = new Intl.NumberFormat('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// a cost is kept to four decimals (a piece out of a carton can cost RM 0.0975)
export const r4 = (n) => r2((Number(n) || 0) * 100) / 100
// an amount without the currency: 1,234.50
export const amount = (n) => amountText.format(Number(n) || 0)
export function money(n, settings) {
  const cur = settings?.currency ?? 'RM'
  const v = Number(n || 0)
  return (v < 0 ? '-' : '') + cur + ' ' + amountText.format(Math.abs(v))
}
// Contact checks: a phone needs 7–15 digits and only + - ( ) and spaces; email needs name@domain.tld
export const phoneOk = (v) =>
  !String(v || '').trim() ||
  (/^[+\d\s()-]+$/.test(String(v).trim()) &&
    String(v).replace(/\D/g, '').length >= 7 &&
    String(v).replace(/\D/g, '').length <= 15)
// say what is wrong with a phone number (letters vs too short / too long)
export const phoneMsg = (v) => {
  const t = String(v || '').trim()
  const n = t.replace(/\D/g, '').length
  return !/^[+\d\s()-]+$/.test(t)
    ? 'Use digits only, e.g. 012-345 6789'
    : n < 7
      ? 'Too short — a phone number has at least 7 digits'
      : 'Too long — at most 15 digits'
}
export const emailOk = (v) => !String(v || '').trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim())
// Limits for prices typed at the counter: above BIG_AMOUNT the cashier confirms
export const MAX_PRICE = 99999.99
export const BIG_AMOUNT = 5000
export function roundCash(amount, step) {
  if (!step) return r2(amount)
  const a = Math.abs(r2(amount)),
    v = r2(Math.round(parseFloat((a / step).toPrecision(12))) * step)
  return amount < 0 && v ? -v : v
}
// Dates
export const startOfDay = (d) => {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
export const addDays = (d, n) => {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
// (a date formatter keeps the time zone of the moment it was made: when the device's zone changes, new ones are made)
let dateText, timeText, madeAtOffset
function dateFormatters() {
  const offset = new Date().getTimezoneOffset()
  if (offset !== madeAtOffset) {
    madeAtOffset = offset
    dateText = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
    timeText = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
  }
}
const written = (d, which) => {
  const x = new Date(d)
  if (isNaN(x)) return 'Invalid Date' // what toLocaleDateString says; a formatter would stop with an error
  dateFormatters()
  return (which === 'time' ? timeText : dateText).format(x)
}
export const fmtDate = (d) => written(d, 'date')
export const fmtTime = (d) => written(d, 'time')
export const fmtDT = (d) => fmtDate(d) + ', ' + fmtTime(d)
// (reports ask it for thousands of sales in a row, mostly of the same day: the day last asked is remembered, from its
// midnight to the next, so a time inside it is answered without making a date. A change of the device's time zone
// shows from the first time asked outside that day.)
let dayFrom = 1,
  dayTo = 0,
  dayText = ''
export const isoDay = (d) => {
  if (typeof d === 'number' && d >= dayFrom && d < dayTo) return dayText
  const x = new Date(d)
  const text = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  if (typeof d === 'number' && !Number.isNaN(x.getTime())) {
    dayFrom = new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
    dayTo = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1).getTime()
    dayText = text
  }
  return text
}
// CSV
export function downloadFile(name, text, type = 'text/csv') {
  // Inside the Sini Mart Android app: save straight to the device's Downloads folder
  if (appHas('saveFile')) {
    ask('saveFile', name, String(text), type).catch(() => {})
    return
  }
  const blob = new Blob([text], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
// WhatsApp link (Malaysian numbers: 012-345 6789 → 60123456789)
export const waNumber = (phone) =>
  String(phone || '')
    .replace(/\D/g, '')
    .replace(/^0/, '60')
export const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`
// open WhatsApp / email / maps outside the app (Android app: in their own apps)
export function openExternal(url) {
  if (appHas('openUrl')) {
    tell('openUrl', url)
    return
  }
  const w = window.open(url, '_blank', 'noopener')
  if (!w) location.href = url
}
export function toCsv(rows) {
  return rows
    .map((r) =>
      r
        .map((c) => {
          let s = String(c ?? '')
          // a typed name like =HYPERLINK(...) must not run as a formula in Excel; numbers stay numbers
          if (typeof c === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = "'" + s
          return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
        })
        .join(','),
    )
    .join('\n')
}
// CSV or tab-separated (pasted from Excel / Google Sheets)
export function parseTable(text) {
  const t = String(text || '').replace(/^\ufeff/, '')
  const first = t.split(/\r?\n/)[0] || ''
  if (first.includes('\t'))
    return t
      .split(/\r?\n/)
      .map((l) => l.split('\t').map((c) => c.replace(/^"(.*)"$/, '$1')))
      .filter((r) => r.some((c) => c.trim() !== ''))
  if (!first.includes(',') && first.includes(';')) return parseCsv(t.replace(/;/g, ','))
  return parseCsv(t)
}
export function parseCsv(text) {
  const rows = []
  let row = []
  let cur = ''
  let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cur += '"'
        i++
      } else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') {
      row.push(cur)
      cur = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur)
      rows.push(row)
      row = []
      cur = ''
    } else cur += c
  }
  if (cur || row.length) {
    row.push(cur)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}
// '2027-12-01' (stored dates) shown like every other date: '01 Dec 2027'
export const fmtIso = (iso) => (iso ? fmtDate(new Date(String(iso).slice(0, 10) + 'T12:00:00')) : '')

// The time, for a screen that needs it while it is being drawn ("today", "30 days ago", "overdue").
// Drawing must not use Math.random or other things that differ from one draw to the next, and the lint rule for
// that also flags the clock; reading it through here says it is meant.
export const rightNow = () => Date.now()
