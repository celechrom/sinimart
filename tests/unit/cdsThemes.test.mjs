import test from 'node:test'
import assert from 'node:assert/strict'
import { scheduledTheme, resolveTheme, THEMES } from '../../src/sales/cdsThemes.js'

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
