// Weighed on the invoice, counted in pieces on the shelf (pisang): stock = the pieces typed, not kg x pack.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { makeRow, draftFromRows } = await import('../../src/stock/ocr/match.js')

test('pieces typed become the stock; cost per piece comes from the line total', () => {
  const r = makeRow({
    itemId: 'i',
    score: 1,
    qty: 10.656,
    packSize: 1,
    unitPrice: 4.69,
    amount: 49.98,
    byPieces: true,
    pieces: '85',
  })
  assert.equal(r.stockQty, 85)
  assert.equal(r.unitCost, 0.588)
})
test('no pieces typed yet: stock is 0 so the receipt cannot be accepted by mistake', () => {
  const r = makeRow({
    itemId: 'i',
    score: 1,
    qty: 10.656,
    packSize: 1,
    unitPrice: 4.69,
    amount: 49.98,
    byPieces: true,
    pieces: '',
  })
  assert.equal(r.stockQty, 0)
  assert.equal(r.unitCost, null)
})
test('normal lines are unchanged', () => {
  const r = makeRow({ itemId: 'i', score: 1, qty: 2, packSize: 12, unitPrice: 24, amount: 48 })
  assert.equal(r.stockQty, 24)
  assert.equal(r.unitCost, 2)
})
test('a learned by-pieces item comes back by pieces with the pieces box empty', () => {
  const db = {
    suppliers: [],
    items: [{ id: 'i1', name: 'PISANG', cost: 0.5 }],
    ocrAliases: { '*|pisang cavendish kg': { itemId: 'i1', packSize: 1, byPieces: true } },
  }
  const d = draftFromRows(
    { supplier: 'LOTUS', invoiceNo: '1', date: '2026-12-18', total: 50 },
    [{ desc: 'PISANG CAVENDISH -KG', qty: 10.6, unitPrice: 4.69, amount: 49.7, packSize: 1, uom: 'KG' }],
    db,
  )
  assert.equal(d.rows[0].byPieces, true)
  assert.equal(d.rows[0].stockQty, 0)
})
