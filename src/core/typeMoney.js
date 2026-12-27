// Typing an amount the way a bank app does it: digits fill in from the sen, so 5 0 0 0 is 50.00.
// A decimal point switches that one entry to ordinary typing (5 0 . is fifty), which is also how a cost with
// more than two decimals (0.0975) is typed. Values are plain strings ('50.00', '' when empty). Tests: typeMoney.test.mjs
const PLACES = 4
const MAX_DIGITS = 9 // up to 9,999,999.99
const group = (whole) => whole.replace(/\B(?=(\d{3})+$)/g, ',')

// how a stored amount is shown: 21.9 → 21.90, 1250 → 1,250.00, 0.0975 stays as it is
export function showMoney(value) {
  if (value === '' || value == null || !Number.isFinite(Number(value))) return ''
  const n = Number(Number(value).toFixed(PLACES))
  const [w, d = ''] = Math.abs(n).toFixed(PLACES).split('.')
  return (n < 0 ? '-' : '') + group(w) + '.' + d.replace(/0{1,2}$/, '')
}

const plain = (raw) => {
  const [w, ...rest] = raw.replace(/[^\d.]/g, '').split('.')
  const whole = w.replace(/^0+(?=\d)/, '').slice(0, MAX_DIGITS - 2) || '0'
  return rest.length ? whole + '.' + rest.join('').slice(0, PLACES) : whole
}

// One key pressed somewhere inside the amount (a phone lets the finger put the cursor there) counts at the end.
function atTheEnd(before, raw, key) {
  if (key === 'delete' && raw.length === before.length - 1) return before.slice(0, -1)
  if (key?.length !== 1 || raw.length !== before.length + 1) return raw
  let i = 0
  while (i < before.length && raw[i] === before[i]) i++
  return raw.slice(0, i) + raw.slice(i + 1) === before ? before + raw[i] : raw
}

// before: what the box showed; raw: what it holds after a key or a paste; key: the one key pressed, or 'delete'.
// Returns { text: what to show, value: what to keep, free: ordinary typing is on }
export function typeMoney(before, typed, free, key) {
  const raw = typed.includes('-') !== before.includes('-') ? typed : atTheEnd(before, typed, key)
  const minus = raw.includes('-') ? '-' : ''
  const text = raw.replace(/-/g, '')
  const was = before.replace(/-/g, '')
  const sen = (digits, clear) => {
    const d = digits.replace(/^0+/, '').slice(0, MAX_DIGITS)
    if (!digits || (clear && !d)) return { text: minus, value: '', free: false }
    const value = minus + (d.slice(0, -2) || '0') + '.' + d.slice(-2).padStart(2, '0')
    return { text: showMoney(value) === '0.00' ? minus + '0.00' : showMoney(value), value, free: false }
  }
  const asTyped = (t) => {
    const v = plain(t)
    return { text: minus + v, value: minus + v.replace(/\.$/, ''), free: true }
  }
  const adds = was !== '' && text.startsWith(was) && text.length > was.length
  const cuts = text.length < was.length && was.startsWith(text)
  // the point was pressed: what is typed so far is whole ringgit
  if (!free && (text === was + '.' || text === was + ',')) return asTyped(String(Number(was.replace(/\D/g, ''))) + '.')
  if (free || (/\.\d{3,}$/.test(was) && (adds || cuts))) {
    if (!text) return sen('', true)
    if (text.includes('.')) return asTyped(text)
    return cuts ? asTyped(text) : sen(text.replace(/\D/g, ''))
  }
  if (adds || cuts || !text.includes('.')) return sen(text.replace(/\D/g, ''), cuts)
  // pasted, or put in whole: it already has its point
  const v = plain(text)
  return { text: showMoney(minus + v), value: minus + v, free: false }
}

// several keys one after the other, starting from what the box shows
export function typeKeys(text, keys, free) {
  let s = { text, value: text.replace(/,/g, ''), free }
  for (const k of keys) s = typeMoney(s.text, s.text + k, s.free, k)
  return s
}
