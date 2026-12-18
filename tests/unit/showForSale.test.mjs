// Items hidden as non-moving come back on the sales screen when stock arrives.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { showForSale } = await import('../../src/stock/stockRules.js')

test('a hidden item is shown again; a visible one is untouched', () => {
  const d = { items: [{ id: 'a', available: false, autoHidden: '2026-12-18' }, { id: 'b', available: true }] }
  showForSale(d, d.items[0]); showForSale(d, d.items[1])
  assert.equal(d.items[0].available, true); assert.equal('autoHidden' in d.items[0], false)
  assert.equal(d.items[1].available, true)
})
test('a variant brings its parent back', () => {
  const d = { items: [{ id: 'p', available: false, hasVariants: true }, { id: 'v', parentId: 'p', available: false }] }
  showForSale(d, d.items[1])
  assert.equal(d.items[0].available, true); assert.equal(d.items[1].available, true)
})
