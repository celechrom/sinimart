// The promotion label on a till tile follows the item's price, its category and the day.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { tilePromos } = await import('../../src/sales/promotions.js')

const promo = { id: 'pr1', name: 'TEN OFF', type: 'percent', percent: 10, categoryIds: ['c1'], end: '2026-12-20' }
const shop = (items) => ({ items, promotions: [promo] })
const at = (s) => new Date(s)

test('a new price shows a new promotion price on the tile', () => {
  const of = tilePromos()
  const a = { id: 'i1', categoryId: 'c1', price: 10 }
  const db = shop([a])
  assert.equal(of(db, a, 'st_1', at('2026-12-20T10:00')).price, 9)
  const b = { ...a, price: 20 } // the item's view after the price change
  assert.equal(of(shop([b]), b, 'st_1', at('2026-12-20T10:01')).price, 18)
})

test('a promotion that ends today is gone from the tile after midnight', () => {
  const of = tilePromos()
  const a = { id: 'i1', categoryId: 'c1', price: 10 }
  const db = shop([a])
  assert.equal(of(db, a, 'st_1', at('2026-12-20T23:59')).price, 9)
  assert.equal(of(db, a, 'st_1', at('2026-12-21T00:01')), null)
})

test("a variant follows its item's category", () => {
  const of = tilePromos()
  const p = { id: 'p', categoryId: 'c1', hasVariants: true },
    v = { id: 'v', parentId: 'p', price: 10 }
  assert.equal(of(shop([p, v]), v, 'st_1', at('2026-12-20T10:00')).price, 9)
  const moved = { ...p, categoryId: 'c2' }
  assert.equal(of(shop([moved, v]), v, 'st_1', at('2026-12-20T10:01')), null)
})
