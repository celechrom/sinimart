// A line of a scanned invoice: its total is what was paid, so qty × unit cost must come to it. When they disagree,
// the unit cost is worked out from the total (the price per kg on a line counted in pieces, a list price, a misread).
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { makeRow, draftFromRows } = await import('../../src/stock/ocr/match.js')
const line = (x) => makeRow({ itemId: 'i', score: 1, packSize: 1, ...x })

test('80 pieces for RM 43.97: the cost is 0.55 a piece, not the price per kg', () => {
  const r = line({ qty: 80, unitPrice: 4.69, amount: 43.97, mathOk: false }) // (the scan saw it did not add up)
  assert.equal(r.unitPrice, 0.5496)
  assert.equal(r.unitCost, 0.5496)
  assert.equal(r.amount, 43.97)
  assert.equal(r.stockQty, 80)
  assert.ok(r.flags.includes('fromTotal'))
  assert.ok(!r.flags.includes('math'), 'qty × cost now comes to the total')
})

test('a line that adds up is left as it is', () => {
  const r = line({ qty: 2, packSize: 12, unitPrice: 24, amount: 48 })
  assert.deepEqual([r.unitPrice, r.unitCost, r.amount, r.stockQty], [24, 2, 48, 24])
  assert.ok(!r.flags.includes('fromTotal'))
  // a price rounded on the invoice that still comes to the total to the sen
  assert.equal(line({ qty: 3, unitPrice: 1.333, amount: 4 }).unitPrice, 1.333)
})

test('changing the quantity keeps the total and works out the cost again', () => {
  const first = line({ qty: 9.375, unitPrice: 4.69, amount: 43.97 })
  assert.equal(first.unitPrice, 4.69)
  const counted = makeRow({ ...first, qty: '40' })
  assert.equal(counted.unitPrice, 1.0993)
  assert.equal(counted.amount, 43.97)
  const again = makeRow({ ...counted, qty: '80' })
  assert.equal(again.unitPrice, 0.5496)
})

test('typing a unit cost makes the total qty × that cost', () => {
  const r = line({ qty: 80, unitPrice: 4.69, amount: 43.97 })
  const typed = makeRow({ ...r, unitPrice: '0.6', amount: null, fromTotal: false })
  assert.equal(typed.amount, 48)
  assert.equal(typed.unitPrice, 0.6)
  assert.ok(!typed.flags.includes('fromTotal'))
})

test('a pack line: the cost of a piece comes from the total too', () => {
  const r = line({ qty: 2, packSize: 12, unitPrice: 30, amount: 48 })
  assert.deepEqual([r.unitPrice, r.unitCost, r.amount], [24, 2, 48])
})

test('goods returned: a minus quantity has a minus total and a cost above zero', () => {
  const r = line({ qty: -4, unitPrice: 4.32, amount: 17.28 })
  assert.deepEqual([r.unitPrice, r.amount, r.stockQty], [4.32, -17.28, -4])
  const s = line({ qty: -4, unitPrice: 5, amount: -17.28 })
  assert.deepEqual([s.unitPrice, s.amount], [4.32, -17.28])
})

test('no quantity, or no total read: nothing to work out', () => {
  const r = line({ qty: 0, unitPrice: 4.69, amount: 43.97, mathOk: false })
  assert.equal(r.unitPrice, 4.69)
  assert.ok(r.flags.includes('math'))
  assert.equal(line({ qty: 5, unitPrice: 2, amount: null }).amount, 10)
})

test("the scan's usual-cost check and pack guess use the cost from the total", () => {
  const db = { items: [{ id: 'p', name: 'PISANG XL', cost: 0.55, price: 1.5 }], suppliers: [] }
  const d = draftFromRows({ supplier: 'LOTUS' }, [{ desc: 'PISANG XL', qty: 80, unitPrice: 4.69, amount: 43.97 }], db)
  const r = d.rows[0]
  assert.equal(r.itemId, 'p')
  assert.equal(r.packSize, 1)
  assert.equal(r.unitCost, 0.5496)
  assert.equal(r.priceOk, true)
})
