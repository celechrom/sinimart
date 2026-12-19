// Prices, dates and times are written through formatters that are made once. What they write must be, letter for
// letter, what the plain way (toLocaleString and its date and time forms, which make a formatter at every call) writes.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

// count the formatters the app makes, and the calls it makes to the plain way
let made = 0,
  plainCalls = 0,
  counting = false
for (const kind of ['NumberFormat', 'DateTimeFormat']) {
  const Real = Intl[kind]
  Intl[kind] = function (...a) {
    if (counting) made++
    return new Real(...a)
  }
  Intl[kind].prototype = Real.prototype
}
for (const [proto, name] of [
  [Number.prototype, 'toLocaleString'],
  [Date.prototype, 'toLocaleDateString'],
  [Date.prototype, 'toLocaleTimeString'],
  [Date.prototype, 'toLocaleString'],
]) {
  const real = proto[name]
  proto[name] = function (...a) {
    if (counting) plainCalls++
    return real.apply(this, a)
  }
}
const { money, fmtDate, fmtTime, fmtDT } = await import('../../src/core/format.js')

// the plain way, as it was
const plainMoney = (n, settings) => {
  const cur = settings?.currency ?? 'RM'
  const v = Number(n || 0)
  const s = Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (v < 0 ? '-' : '') + cur + ' ' + s
}
const plainDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
const plainTime = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const plainDT = (d) => plainDate(d) + ', ' + plainTime(d)

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

test('money() writes every amount exactly as before', () => {
  const rnd = rng(1)
  const amounts = [0, -0, 0.004, 0.005, 0.015, 1.005, -1.005, 17.595, -17.595, 999.995, 1000, 1234567.891, 1e15, 1e21]
  amounts.push(-0.001, 0.1 + 0.2, NaN, Infinity, -Infinity, null, undefined, '', '12.5', ' 7 ', 'abc', true, [], {})
  for (let k = 0; k < 1500; k++) {
    const size = 10 ** Math.floor(rnd() * 8)
    amounts.push((rnd() - 0.3) * size, Math.round(rnd() * size * 100) / 100, -Math.round(rnd() * size) / 20)
  }
  for (const st of [{ currency: 'RM' }, { currency: '' }, { currency: 'S$' }, {}, undefined, null])
    for (const a of amounts) assert.equal(money(a, st), plainMoney(a, st), `${String(a)} with ${JSON.stringify(st)}`)
  assert.equal(money(1234.5, { currency: 'RM' }), 'RM 1,234.50')
  assert.equal(money(-0.5), '-RM 0.50')
})

const moments = (rnd) => {
  const out = [0, 1, -1, 86399999, 86400000, Date.UTC(2026, 11, 19, 15, 59, 59, 999), Date.UTC(2026, 11, 19, 16)]
  // New Year in Malaysia, a leap day, long ago and far ahead
  out.push(Date.UTC(2026, 11, 31, 16), Date.UTC(2028, 1, 29, 3), Date.UTC(1981, 11, 31, 16, 15), Date.UTC(2099, 5, 1))
  for (let k = 0; k < 3000; k++) out.push(Date.UTC(2015, 0, 1) + Math.floor(rnd() * 15 * 365 * 86400000))
  return out
}

test('dates and times are written exactly as before, whatever they are given', () => {
  const rnd = rng(2)
  for (const t of moments(rnd)) {
    assert.equal(fmtDate(t), plainDate(t), `date of ${t}`)
    assert.equal(fmtTime(t), plainTime(t), `time of ${t}`)
    assert.equal(fmtDT(t), plainDT(t), `date and time of ${t}`)
  }
  const t = Date.UTC(2026, 11, 19, 2, 5)
  for (const given of [new Date(t), new Date(t).toISOString(), String(new Date(t)), '2026-12-19', '2026-12-19T10:05'])
    assert.equal(fmtDT(given), plainDT(given), String(given))
  // no date at all: the same words as before, never an error
  for (const bad of [NaN, 'not a date', undefined, {}, new Date(NaN), 8.7e15])
    assert.equal(fmtDT(bad), plainDT(bad), String(bad))
  assert.equal(fmtDT(undefined), 'Invalid Date, Invalid Date')
  for (const odd of [null, '', true, [], 0]) assert.equal(fmtDT(odd), plainDT(odd), JSON.stringify(odd))
})

test('a formatter is made once, not for every price and every date', () => {
  const rnd = rng(3)
  // (whatever was made while the tests above ran is not counted: only what 3,000 more amounts and dates cost)
  money(1)
  fmtDT(1)
  made = plainCalls = 0
  counting = true
  try {
    for (let k = 0; k < 1000; k++) {
      money(rnd() * 1000)
      fmtDT(Date.UTC(2026, 0, 1) + k * 3600000)
    }
  } finally {
    counting = false
  }
  assert.equal(plainCalls, 0, 'the plain way was called')
  assert.equal(made, 0, `${made} formatters were made for 1,000 amounts and 1,000 dates`)
})

test('when the device moves to another time zone, dates and times follow it at once', () => {
  const home = process.env.TZ
  const t = Date.UTC(2026, 11, 19, 16, 30)
  try {
    const seen = new Set()
    for (const zone of ['Asia/Kuala_Lumpur', 'Pacific/Auckland', 'America/New_York', 'Asia/Kolkata', 'UTC']) {
      process.env.TZ = zone
      assert.equal(fmtDT(t), plainDT(t), zone)
      assert.equal(fmtDate(t), plainDate(t), zone)
      seen.add(fmtDT(t))
    }
    assert.equal(seen.size, 5, 'the test zones should each show another time')
  } finally {
    if (home === undefined) delete process.env.TZ
    else process.env.TZ = home
  }
  assert.equal(fmtDT(t), plainDT(t))
})
