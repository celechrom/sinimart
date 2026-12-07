// "Cost as % of selling price" (TOP UP costs 97.5% of what we charge): new sales, refunds, and the fix for earlier sales.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { buildReceipt, lineCost, costPctOf } = await import('../../src/sales/ticket.js')
const { fixPastCost } = await import('../../src/items/costPct.js')
const { kpis } = await import('../../src/reports/kpis.js')

const calc = { subtotal: 0, discountTotal: 0, promos: [], taxIncluded: 0, taxAdded: 0, taxBreak: [], total: 0 }
const make = (lines) => buildReceipt({ no: 1, date: 1, lines, calc, payments: [], storeId: 's1' })
const line = (extra) => ({ itemId: 'i_top', name: 'TOP UP', price: 20, qty: 1, cost: 0, gross: 20, net: 20, ...extra })

test('only a number from 0 to 100 counts as a cost percentage', () => {
  assert.equal(costPctOf('97.5'), 97.5)
  assert.equal(costPctOf(100), 100)
  for (const bad of ['', null, undefined, 0, -5, 101, 'abc']) assert.equal(costPctOf(bad), null)
})

test('a sale of an item with a cost % costs that share of the price typed at the till', () => {
  const r = make([line({ costPct: 97.5 })])
  assert.equal(r.lines[0].cost, 19.5)
  assert.equal(r.lines[0].costPct, 97.5)
  assert.equal(r.costTotal, 19.5)
  // RM 18.50 x 5 = 92.50 of sales, 90.1875 of cost, shown to the sen
  const five = make([line({ price: 18.5, qty: 5, gross: 92.5, net: 92.5, costPct: 97.5 })])
  assert.equal(lineCost({ price: 18.5, costPct: 97.5 }), 18.0375)
  assert.equal(five.costTotal, 90.19)
})

test('an item without a cost % keeps the cost it had when it was added', () => {
  const r = make([line({ price: 5, cost: 3, gross: 5, net: 5 })])
  assert.equal(r.lines[0].cost, 3)
  assert.equal(r.lines[0].costPct, undefined)
  assert.equal(r.costTotal, 3)
})

test('a refund of a top-up takes its cost back (a refund line carries the stored cost, negative quantity)', () => {
  const sold = make([line({ costPct: 97.5 })])
  const back = make([line({ qty: -1, gross: -20, net: -20, cost: sold.lines[0].cost })])
  assert.equal(back.costTotal, -19.5)
})

test('earlier top-up sales that were saved with no cost get the cost; sales that already have a cost are left alone', () => {
  const d = {
    receipts: [
      { id: 'a', lines: [line({ qty: 5, price: 18.5 })], costTotal: 0 },
      { id: 'b', lines: [line({ price: 10 }), { itemId: 'i_other', price: 4, qty: 2, cost: 1.5 }], costTotal: 3 },
      { id: 'c', lines: [line({ price: 20, cost: 15 })], costTotal: 15 },                  // somebody already fixed this one by hand
      { id: 'd', lines: [line({ price: 20, costPct: 98, cost: 19.6 })], costTotal: 19.6 }, // already has its own %
      { id: 'e', lines: [line({ qty: -1, price: 10 })], costTotal: 0 },                    // an earlier refund
    ],
  }
  assert.equal(fixPastCost(d, 'i_top', 97.5), 3)
  const [a, b, c, dd, e] = d.receipts
  assert.equal(a.lines[0].cost, 18.0375); assert.equal(a.costTotal, 90.19)
  assert.equal(b.lines[0].cost, 9.75); assert.equal(b.costTotal, r2(9.75 + 3))
  assert.equal(c.costTotal, 15); assert.equal(c.lines[0].cost, 15)
  assert.equal(dd.lines[0].costPct, 98); assert.equal(dd.costTotal, 19.6)
  assert.equal(e.lines[0].cost, 9.75); assert.equal(e.costTotal, -9.75)
  assert.equal(fixPastCost(d, 'i_top', 97.5), 0, 'running it again changes nothing')
  assert.equal(fixPastCost(d, 'i_top', 0), 0, 'no percentage, nothing to fix')
})

test('the sales summary shows about 2.5% profit on top-ups once they have the cost', () => {
  const recs = [make([line({ price: 18.5, qty: 5, gross: 92.5, net: 92.5, costPct: 97.5 })])]
  recs[0].subtotal = 92.5; recs[0].total = 92.5
  const k = kpis(recs)
  assert.equal(k.net, 92.5)
  assert.equal(k.cost, 90.19)
  assert.equal(Math.round((k.net - k.cost) * 100) / 100, 2.31)
})
function r2(n) { return Math.round(n * 100) / 100 }
