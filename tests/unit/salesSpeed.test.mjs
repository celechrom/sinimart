// "How fast does it sell" is asked once for every item on the slow-stock and reorder screens, so it reads the stock history
// grouped by item. These tests make sure the shortcut gives the same answers as reading the whole history, and that a new
// sale is seen straight away.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { soldQty, lastSold, daysLeft } = await import('../../src/stock/salesSpeed.js')

const DAY = 86400000
const now = Date.now()
const mv = (itemId, storeId, qty, reason, daysAgo) => ({
  id: `${itemId}${storeId}${daysAgo}${reason}`,
  itemId,
  storeId,
  qty,
  reason,
  date: now - daysAgo * DAY,
})
const shop = (...moves) => ({ stockMoves: moves })

test('counts sales and returns for the item and shop asked about, inside the days asked', () => {
  const d = shop(
    mv('a', 's1', -5, 'Sale #1', 2),
    mv('a', 's1', -3, 'Sale #2', 40),
    mv('a', 's2', -7, 'Sale #3', 1),
    mv('a', 's1', 1, 'Refund #1', 3),
    mv('a', 's1', 50, 'Received from supplier', 1),
    mv('b', 's1', -9, 'Sale #4', 1),
  )
  assert.equal(soldQty(d, 'a', 's1', 30), 4)
  assert.equal(soldQty(d, 'a', 's1', 90), 7)
  assert.equal(soldQty(d, 'a', 'all', 30), 11)
  assert.equal(soldQty(d, 'b', 's1', 30), 9)
  assert.equal(soldQty(d, 'nothing', 's1', 30), 0)
})

test('last sold is the newest sale, not a refund or a delivery', () => {
  const d = shop(
    mv('a', 's1', -1, 'Sale #1', 10),
    mv('a', 's1', -1, 'Sale #2', 4),
    mv('a', 's1', 1, 'Refund #1', 1),
    mv('a', 's2', -1, 'Sale #3', 2),
  )
  assert.equal(lastSold(d, 'a', 's1'), now - 4 * DAY)
  assert.equal(lastSold(d, 'a', 'all'), now - 2 * DAY)
  assert.equal(lastSold(d, 'b', 's1'), null)
})

test('a sale made after the first question is counted on the next one', () => {
  const d = shop(mv('a', 's1', -2, 'Sale #1', 1))
  assert.equal(soldQty(d, 'a', 's1', 7), 2)
  d.stockMoves.push(mv('a', 's1', -3, 'Sale #2', 0))
  assert.equal(soldQty(d, 'a', 's1', 7), 5)
  assert.equal(lastSold(d, 'a', 's1'), now)
})

test('days of stock left', () => {
  assert.equal(daysLeft(30, 10, 30), 90)
  assert.equal(daysLeft(30, 0, 30), null)
})
