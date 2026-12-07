import test from 'node:test'
import assert from 'node:assert/strict'
import { scheduledTheme, resolveTheme, suggestDates, THEMES } from '../../src/sales/cdsThemes.js'

const d = (y, m, day) => new Date(y, m - 1, day, 12)
test('fixed-date themes repeat every year', () => {
  assert.equal(scheduledTheme(d(2026, 12, 7)), 'christmas')
  assert.equal(scheduledTheme(d(2027, 1, 1)), 'christmas')  // wraps over new year
  assert.equal(scheduledTheme(d(2028, 12, 20)), 'christmas')
  assert.equal(scheduledTheme(d(2027, 8, 31)), 'merdeka')
  assert.equal(scheduledTheme(d(2028, 9, 16)), 'merdeka')
})
test('2027 moving festivals', () => {
  assert.equal(scheduledTheme(d(2027, 2, 6)), 'cny')
  assert.equal(scheduledTheme(d(2027, 2, 10)), 'ramadan')
  assert.equal(scheduledTheme(d(2027, 3, 10)), 'raya')
  assert.equal(scheduledTheme(d(2027, 5, 17)), 'islamic')
  assert.equal(scheduledTheme(d(2027, 5, 20)), 'wesak')
  assert.equal(scheduledTheme(d(2027, 10, 29)), 'deepavali')
})
test('no festival means the normal look', () => {
  assert.equal(scheduledTheme(d(2027, 4, 15)), null)
  assert.equal(resolveTheme({ theme: 'auto' }, d(2027, 4, 15)), null)
  assert.equal(resolveTheme({ theme: 'off' }, d(2026, 12, 25)), null)
})
test('manual choice beats the calendar; variants swap wording', () => {
  assert.equal(resolveTheme({ theme: 'deepavali' }, d(2027, 4, 15)).key, 'deepavali')
  assert.equal(resolveTheme({ theme: 'auto' }, d(2026, 12, 25)).badge, 'Merry Christmas')
  assert.equal(resolveTheme({ theme: 'auto' }, d(2026, 12, 31)).badge, 'Happy New Year')
  assert.equal(resolveTheme({ theme: 'auto' }, d(2027, 9, 16)).badge, 'Selamat Hari Malaysia')
  assert.equal(resolveTheme({ theme: 'auto' }, d(2027, 6, 5)).badge, 'Awal Muharram')
})
test('every theme has what the screen needs and readable white-on-colour', () => {
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2] }
  for (const [k, t] of Object.entries(THEMES)) {
    assert.ok(t.hello.length >= 2 && t.thanks && t.badge && t.glyphs.length, k)
    for (const col of [t.main, t.dark]) assert.ok(1.05 / (lum(col) + .05) >= 4.5, `${k} ${col} needs 4.5:1 with white`)
  }
})
test('a theme picked by hand can be limited to dates', () => {
  const cfg = { theme: 'raya', from: '2027-03-01', to: '2027-03-20' }
  assert.equal(resolveTheme(cfg, d(2027, 2, 28)), null)
  assert.equal(resolveTheme(cfg, d(2027, 3, 1)).key, 'raya')
  assert.equal(resolveTheme(cfg, d(2027, 3, 20)).key, 'raya')
  assert.equal(resolveTheme(cfg, d(2027, 3, 21)), null)
  assert.equal(resolveTheme({ theme: 'raya', from: '', to: '' }, d(2027, 7, 1)).key, 'raya') // empty = all the time
  assert.equal(resolveTheme({ theme: 'raya', from: '2027-03-01' }, d(2027, 9, 1)).key, 'raya') // only a start date
  assert.equal(resolveTheme({ theme: 'auto', from: '2030-01-01', to: '2030-01-02' }, d(2026, 12, 25)).key, 'christmas') // dates ignored in Auto
})
test('suggested dates are the current or next window of that theme', () => {
  assert.deepEqual(suggestDates('raya', d(2026, 12, 7)), { from: '2027-02-25', to: '2027-03-20' })
  assert.deepEqual(suggestDates('christmas', d(2026, 12, 7)), { from: '2026-12-01', to: '2027-01-02' })
  assert.deepEqual(suggestDates('christmas', d(2027, 1, 10)), { from: '2027-12-01', to: '2028-01-02' })
  assert.deepEqual(suggestDates('deepavali', d(2027, 11, 5)), { from: '', to: '' }) // nothing scheduled after 2027
})

test('a theme chosen by hand can have dates; outside them the normal look is used', () => {
  const cfg = { theme: 'deepavali', from: '2027-04-10', to: '2027-04-20' }
  assert.equal(resolveTheme(cfg, d(2027, 4, 15)).key, 'deepavali')            // inside
  assert.equal(resolveTheme(cfg, d(2027, 4, 10)).key, 'deepavali')            // first day counts
  assert.equal(resolveTheme(cfg, d(2027, 4, 20)).key, 'deepavali')            // last day counts
  assert.equal(resolveTheme(cfg, d(2027, 4, 21)), null)                       // after: normal look
  assert.equal(resolveTheme(cfg, d(2026, 12, 7)), null)                       // before: normal look, not Christmas
  assert.equal(resolveTheme({ theme: 'wesak', from: '', to: '2027-04-20' }, d(2027, 4, 1)).key, 'wesak') // only an end date
  assert.equal(resolveTheme({ theme: 'wesak', from: '2027-04-20', to: '' }, d(2027, 4, 1)), null)         // only a start date
  assert.equal(resolveTheme({ theme: 'off', from: '2027-04-10', to: '2027-04-20' }, d(2026, 12, 25)), null)
})
