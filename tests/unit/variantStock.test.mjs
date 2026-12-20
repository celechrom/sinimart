// Variants that share ONE stock: the item holds the number, every variant draws from it.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { seedDb } = await import('../../src/core/data.js')
const { stockOf, holderOf, holdsStock } = await import('../../src/stock/levels.js')
const { stockForLine } = await import('../../src/stock/stockRules.js')
const { applyReceiving } = await import('../../src/stock/receiving.js')

const user = { id: 'e_owner', name: 'Owner' }
function shop() {
  const d = seedDb()
  d.items = [
    {
      id: 'p',
      name: 'SYRUP',
      hasVariants: true,
      sharedVariants: true,
      trackStock: true,
      stockBy: { st_2: 12 },
      cost: 2,
    },
    {
      id: 'v1',
      name: 'SYRUP (SMALL)',
      parentId: 'p',
      stockFrom: 'p',
      trackStock: true,
      price: 3,
      cost: 2,
      stockBy: {},
    },
    {
      id: 'v2',
      name: 'SYRUP (LARGE)',
      parentId: 'p',
      stockFrom: 'p',
      trackStock: true,
      price: 5,
      cost: 2,
      stockBy: {},
    },
    { id: 'o', name: 'PLAIN', trackStock: true, stockBy: { st_2: 5 }, price: 1, cost: 1 },
  ]
  d.stockMoves = []
  return d
}

test('a variant of a shared stock is read through its item', () => {
  const d = shop()
  assert.equal(holderOf(d.items, d.items[1]).id, 'p')
  assert.equal(holderOf(d.items, d.items[3]).id, 'o')
  assert.equal(stockOf(holderOf(d.items, d.items[2]), 'st_2'), 12)
})

test('which items hold a number: the shared-stock item and plain items, not its variants', () => {
  const d = shop()
  assert.deepEqual(
    d.items.filter(holdsStock).map((i) => i.id),
    ['p', 'o'],
  )
})

test('selling either variant takes one off the same stock, recorded on the item', () => {
  const d = shop()
  stockForLine(d, { itemId: 'v1', qty: 1 }, 'st_2')
  stockForLine(d, { itemId: 'v2', qty: 2 }, 'st_2')
  assert.equal(stockOf(d.items[0], 'st_2'), 9)
  assert.deepEqual(
    d.stockMoves.map((m) => [m.itemId, m.qty]),
    [
      ['p', -1],
      ['p', -2],
    ],
  )
})

test('a refund of a variant puts it back into the same stock', () => {
  const d = shop()
  stockForLine(d, { itemId: 'v2', qty: 1 }, 'st_2', { sign: 1, reason: 'Refund' })
  assert.equal(stockOf(d.items[0], 'st_2'), 13)
})

test('a delivery of a variant goes into the shared stock', () => {
  const d = shop()
  applyReceiving(
    d,
    {
      id: 'r1',
      storeId: 'st_2',
      supplier: 'S',
      invoiceNo: 'A1',
      rows: [{ include: true, itemId: 'v1', stockQty: 6, unitCost: 2, desc: '' }],
    },
    user,
    false,
  )
  assert.equal(stockOf(d.items[0], 'st_2'), 18)
  assert.equal(stockOf(d.items[1], 'st_2'), 0)
})

test('the till sees the shared number on each variant, and it follows the item as it changes', async () => {
  const { viewItems } = await import('../../src/items/catalog.js')
  const d = shop()
  const stockSeen = (db) =>
    viewItems(db, 'st_2')
      .filter((i) => i.parentId === 'p')
      .map((i) => i.stock)
  assert.deepEqual(stockSeen(d), [12, 12])
  const after = structuredClone(d)
  stockForLine(after, { itemId: 'v1', qty: 3 }, 'st_2')
  assert.deepEqual(stockSeen(after), [9, 9], 'selling one variant lowers the number shown on both')
})

test("the cloud's stock check corrects the item that holds a shared stock, and leaves other variant items alone", async () => {
  const { applyStockLevels } = await import('../../src/core/cloud.js')
  const d = shop()
  d.items.push({ id: 'q', name: 'OTHER', hasVariants: true, trackStock: true, stockBy: {} })
  applyStockLevels(d, { 'p|st_2': 7, 'o|st_2': 5, 'q|st_2': 9 })
  assert.equal(stockOf(d.items[0], 'st_2'), 7, 'the item that holds the shared stock follows the cloud')
  assert.equal(
    stockOf(
      d.items.find((i) => i.id === 'q'),
      'st_2',
    ),
    0,
    'a variant item that holds none stays at none',
  )
})
