// The soft category colours of item squares: the letters stay easy to read on every colour an owner can pick.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { softTones, contrast } from '../../src/core/soft.js'

const COLOURS = [
  '#ffffff',
  '#000000',
  '#ffeb3b',
  '#ff7518',
  '#e53935',
  '#d81b60',
  '#8e24aa',
  '#1e88e5',
  '#00acc1',
  '#43a047',
  '#7cb342',
  '#fdd835',
  '#757575',
  '#9e9e9e',
  '#5d6b79',
  '#0000ff',
  '#00ff00',
]
test('letters read clearly on every soft colour, light and dark', () => {
  for (const c of COLOURS) {
    const t = softTones(c)
    assert.ok(contrast(t.light, t.lightInk) >= 4.5, `${c} light ${contrast(t.light, t.lightInk)}`)
    assert.ok(contrast(t.dark, t.darkInk) >= 4.5, `${c} dark ${contrast(t.dark, t.darkInk)}`)
  }
})
test('different colours stay different, and a missing or odd colour falls back to grey', () => {
  assert.notEqual(softTones('#1e88e5').light, softTones('#43a047').light)
  for (const odd of [null, undefined, '', 'red', '#12']) assert.deepEqual(softTones(odd), softTones('#9e9e9e'))
})
