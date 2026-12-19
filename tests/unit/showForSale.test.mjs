// Items hidden as non-moving come back on the sales screen when stock arrives.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { showForSale } = await import('../../src/stock/stockRules.js')

test('a hidden item is shown again; a visible one is untouched', () => {
  const d = {
    items: [
      { id: 'a', available: false, autoHidden: '2026-12-18' },
      { id: 'b', available: true },
    ],
  }
  showForSale(d, d.items[0])
  showForSale(d, d.items[1])
  assert.equal(d.items[0].available, true)
  assert.equal('autoHidden' in d.items[0], false)
  assert.equal(d.items[1].available, true)
})
test('a variant brings its parent back', () => {
  const d = {
    items: [
      { id: 'p', available: false, hasVariants: true },
      { id: 'v', parentId: 'p', available: false },
    ],
  }
  showForSale(d, d.items[1])
  assert.equal(d.items[0].available, true)
  assert.equal(d.items[1].available, true)
})

const { hideNonMoving } = await import('../../src/stock/stockRules.js')
test('items with no sale or delivery in 30 days hide; busy, new, variant and bundle items stay', () => {
  const now = Date.parse('2026-12-18T00:00:00Z'),
    day = 86400000
  const d = {
    items: [
      { id: 'old', available: true },
      { id: 'sold', available: true },
      { id: 'recv', available: true },
      { id: 'new', available: true, addedAt: now - 2 * day },
      { id: 'bun', available: true, bundle: [{ itemId: 'sold', qty: 1 }] },
      { id: 'p', hasVariants: true },
      { id: 'v1', parentId: 'p' },
      { id: 'v2', parentId: 'p' },
      { id: 'hid', available: false },
    ],
    stockMoves: [
      { itemId: 'sold', date: now - 3 * day, reason: 'Sale', qty: -1 },
      { itemId: 'recv', date: now - 5 * day, reason: 'Receive items', qty: 5 },
      { itemId: 'v2', date: now - day, reason: 'Sale', qty: -1 },
      { itemId: 'old', date: now - 40 * day, reason: 'Sale', qty: -1 },
      { itemId: 'old', date: now - day, reason: 'Item edit', qty: 3 },
    ],
  }
  assert.equal(hideNonMoving(d, now), 1)
  assert.equal(d.items[0].available, false)
  assert.equal(d.items[0].autoHidden, '2026-12-18')
  for (const i of d.items.slice(1, 8)) assert.notEqual(i.available, false)
  assert.equal(hideNonMoving(d, now), 0)
})
