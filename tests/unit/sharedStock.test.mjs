// An item with one combined stock for all shops: every shop sees the same number.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { stockOf, addStock, setStock } = await import('../../src/stock/levels.js')
const { ALL } = await import('../../src/core/shops.js')

const item = () => ({ id: 'i1', sharedStock: true, stockBy: { st_1: 10, st_2: 4, st_3: 0 } })

test('every shop sees the combined number', () => {
  const i = item()
  for (const s of ['st_1', 'st_2', 'st_3', ALL]) assert.equal(stockOf(i, s), 14)
})
test("a sale at one shop lowers it for all, even below that shop's own part", () => {
  const i = item()
  addStock(i, 'st_3', -6)
  assert.equal(stockOf(i, 'st_1'), 8)
  assert.equal(stockOf(i, ALL), 8)
})
test('setting the stock makes the TOTAL that number', () => {
  const i = item()
  setStock(i, 'st_2', 20)
  assert.equal(stockOf(i, 'st_1'), 20)
})
test('an ordinary item still keeps each shop on its own', () => {
  const i = { id: 'i2', stockBy: { st_1: 10, st_2: 4 } }
  assert.equal(stockOf(i, 'st_1'), 10)
  assert.equal(stockOf(i, 'st_2'), 4)
  assert.equal(stockOf(i, ALL), 14)
  setStock(i, 'st_2', 7)
  assert.equal(stockOf(i, 'st_1'), 10)
  assert.equal(stockOf(i, 'st_2'), 7)
})
