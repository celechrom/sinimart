// Stock is taken off as soon as an item is on a ticket, before the ticket is paid.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce } from 'immer'
const { onTickets, leftOf, availOf, lessHeld } = await import('../../src/stock/onTickets.js')
const { stockForLine, bundleAvail } = await import('../../src/stock/stockRules.js')
const { ALL } = await import('../../src/core/shops.js')

const db = () => ({
  stores: [{ id: 'st_1' }, { id: 'st_2' }],
  stockMoves: [],
  items: [
    { id: 'cola', trackStock: true, stockBy: { st_1: 10, st_2: 4 } },
    { id: 'rice', trackStock: true, sharedStock: true, stockBy: { st_1: 20, st_2: 5 } },
    { id: 'egg', trackStock: true, hasVariants: true, sharedVariants: true, stockBy: { st_1: 60, st_2: 0 } },
    { id: 'egg10', trackStock: true, parentId: 'egg', stockFrom: 'egg' },
    { id: 'egg30', trackStock: true, parentId: 'egg', stockFrom: 'egg' },
    {
      id: 'hamper',
      trackStock: false,
      bundle: [
        { itemId: 'cola', qty: 2 },
        { itemId: 'rice', qty: 1 },
      ],
    },
    { id: 'service', trackStock: false, stockBy: {} },
  ],
  openTickets: [],
})
const line = (itemId, qty, more = {}) => ({ key: itemId + qty, itemId, qty, ...more })
const ticket = (id, storeId, ...lines) => ({ id, storeId, lines })
const left = (d, id, st) =>
  availOf(
    d,
    d.items.find((i) => i.id === id),
    st,
  )

test('a saved ticket lowers the stock of its own shop only', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_1', line('cola', 3)), ticket('b', 'st_1', line('cola', 1))]
  assert.equal(left(d, 'cola', 'st_1'), 6)
  assert.equal(left(d, 'cola', 'st_2'), 4)
  assert.equal(left(d, 'cola', ALL), 10)
  assert.equal(d.items[0].stockBy.st_1, 10, 'the stock itself is only written when the ticket is paid')
})
test('packs count their pieces, and stock may go below zero', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_1', line('cola', 2, { unitQty: 6 }))]
  assert.equal(left(d, 'cola', 'st_1'), -2)
})
test('one combined stock: a ticket at any shop lowers it everywhere', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_2', line('rice', 6))]
  for (const s of ['st_1', 'st_2', ALL]) assert.equal(left(d, 'rice', s), 19)
})
test('variants that share one stock take from the same number', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_1', line('egg10', 10), line('egg30', 30))]
  for (const id of ['egg', 'egg10', 'egg30']) assert.equal(left(d, id, 'st_1'), 20)
})
test('a hamper takes what is inside it', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_1', line('hamper', 3))]
  assert.equal(left(d, 'cola', 'st_1'), 4)
  assert.equal(left(d, 'rice', 'st_1'), 22)
  assert.equal(bundleAvail(d, d.items[5], 'st_1'), 2)
})
test('the ticket on the screen counts at once, and its own saved copy is not counted twice', () => {
  const d = db()
  d.openTickets = [ticket('a', 'st_1', line('cola', 3)), ticket('b', 'st_1', line('cola', 1))]
  const held = onTickets(d, { storeId: 'st_1', openId: 'a', lines: [line('cola', 5)] })
  assert.equal(leftOf(d.items[0], 'st_1', held), 4)
})
test('items without stock, deleted items and damaged returns change nothing', () => {
  const d = db()
  d.openTickets = [
    ticket('a', 'st_1', line('service', 3), line('gone', 2), line('cola', -1, { damaged: true })),
    { id: 'old', storeId: 'st_1' },
  ]
  assert.equal(left(d, 'cola', 'st_1'), 10)
  assert.equal(left(d, 'service', 'st_1'), 0)
})
test('paying a ticket does not change the number shown: it was already taken off', () => {
  const d = db()
  const lines = [
    line('cola', 3),
    line('cola', 1, { unitQty: 6 }),
    line('egg30', 30),
    line('hamper', 1),
    line('rice', 2.5),
    line('cola', -1),
  ]
  d.openTickets = [ticket('a', 'st_1', ...lines), ticket('b', 'st_2', line('cola', 1))]
  const shown = () => d.items.map((i) => ['st_1', 'st_2', ALL].map((s) => availOf(d, i, s)))
  const before = shown()
  for (const l of lines) stockForLine(d, l, 'st_1')
  d.openTickets = d.openTickets.slice(1)
  assert.deepEqual(shown(), before)
})
test('what was worked out is kept until a ticket or an item changes, also inside a change', () => {
  let d = db()
  assert.equal(onTickets(d), onTickets(d))
  const first = onTickets(d)
  d = produce(d, (x) => {
    x.openTickets.push(ticket('a', 'st_1', line('cola', 3)))
    assert.equal(availOf(x, x.items[0], 'st_1'), 7)
  })
  assert.notEqual(onTickets(d), first)
  assert.equal(left(d, 'cola', 'st_1'), 7)
  d = produce(d, (x) => {
    x.openTickets = x.openTickets.filter((t) => t.id !== 'a')
  })
  assert.equal(left(d, 'cola', 'st_1'), 10)
})
test('a tile keeps the same item object while nothing is held, or while the held number stays', () => {
  const v = Object.freeze({ id: 'cola', trackStock: true, stock: 10 })
  assert.equal(lessHeld(v, 0), v)
  const a = lessHeld(v, 3)
  assert.equal(a.stock, 7)
  assert.equal(lessHeld(v, 3), a)
  assert.equal(lessHeld(v, 4).stock, 6)
})
test('an item file says what is on the shelf: what tickets hold is kept on top', async () => {
  const { runItemImport } = await import('../../src/items/itemImport.js')
  const { parseTable } = await import('../../src/core/format.js')
  const { seedDb } = await import('../../src/core/data.js')
  const d = seedDb()
  const st = d.stores[0].id
  d.items = [{ id: 'cola', name: 'COLA', barcode: '901', trackStock: true, price: 2, cost: 1, stockBy: { [st]: 10 } }]
  d.openTickets = [ticket('a', st, line('cola', 3))]
  runItemImport(d, parseTable('Name\tBarcode\tIn stock\nCOLA\t901\t7'), st)
  assert.equal(d.items[0].stockBy[st], 10, 'the file agrees with what is shown: nothing changes')
  runItemImport(d, parseTable('Name\tBarcode\tIn stock\nCOLA\t901\t20'), st)
  assert.equal(d.items[0].stockBy[st], 23)
  assert.equal(left(d, 'cola', st), 20)
})
