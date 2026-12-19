// Accepting a supplier's invoice or delivery: what it does to stock, cost and the records kept.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { seedDb } = await import('../../src/core/data.js')
const { applyReceiving } = await import('../../src/stock/receiving.js')
const { stockOf } = await import('../../src/stock/levels.js')

const user = { id: 'e_owner', name: 'Owner' }
function shop() {
  const d = seedDb()
  d.items = [
    {
      id: 'i1',
      name: 'GARDENIA ROLL UP WRAPS CLASSIC',
      price: 6.5,
      cost: 5.4,
      trackStock: true,
      stockBy: { st_2: 10 },
      priceBy: {},
    },
    {
      id: 'i2',
      name: 'GARDENIA ORIGINAL CLASSIC',
      price: 4.2,
      cost: 3,
      trackStock: true,
      stockBy: { st_2: 4 },
      priceBy: {},
    },
  ]
  return d
}
const row = (itemId, stockQty, unitCost, more = {}) => ({
  include: true,
  itemId,
  stockQty,
  unitCost,
  desc: '',
  ...more,
})
const delivery = (rows) => ({ id: 'rc1', supplier: 'Gardenia', invoiceNo: 'INV-7', storeId: 'st_2', rows })

test('a delivery adds the stock at its shop, averages the cost and keeps the expiry date', () => {
  const d = shop()
  applyReceiving(d, delivery([row('i2', 6, 4, { expiry: '2027-01-10' })]), user, true)
  assert.equal(stockOf(d.items[1], 'st_2'), 10)
  assert.equal(d.items[1].cost, 3.6, '(4 × 3.00 + 6 × 4.00) / 10')
  assert.deepEqual(
    d.stockMoves.map((m) => [m.itemId, m.qty, m.reason, m.storeId]),
    [['i2', 6, 'Receive items', 'st_2']],
  )
  assert.deepEqual(
    d.batches.map((b) => [b.itemId, b.qty, b.expiry]),
    [['i2', 6, '2027-01-10']],
  )
  assert.equal(
    d.priceHistory.filter((h) => h.field === 'buy' && h.itemId === 'i2').length,
    1,
    'the price paid is kept by supplier',
  )
})

test('a negative invoice line is a return to the supplier: stock goes down and nothing else changes', () => {
  const d = shop()
  applyReceiving(d, delivery([row('i1', -4, 4.32, { expiry: '2027-01-10' }), row('i2', 6, 3)]), user, true)
  assert.equal(stockOf(d.items[0], 'st_2'), 6, '10 − 4 returned')
  assert.equal(d.items[0].cost, 5.4, 'a return never changes the cost')
  assert.deepEqual(
    d.stockMoves.map((m) => [m.itemId, m.qty, m.reason]),
    [
      ['i1', -4, 'Return to supplier'],
      ['i2', 6, 'Receive items'],
    ],
  )
  assert.deepEqual(
    d.batches.map((b) => b.itemId),
    [],
    'no expiry batch for what went back',
  )
  assert.deepEqual(
    d.priceHistory.filter((h) => h.field === 'buy').map((h) => h.itemId),
    ['i2'],
    'a return is not a purchase',
  )
})

test('unticked lines, lines with no item and lines with no quantity change nothing', () => {
  const d = shop()
  applyReceiving(d, delivery([row('i1', 0, 5), row(null, 3, 5), { ...row('i2', 3, 5), include: false }]), user, true)
  assert.deepEqual([stockOf(d.items[0], 'st_2'), stockOf(d.items[1], 'st_2')], [10, 4])
  assert.equal(d.stockMoves.length, 0)
})
