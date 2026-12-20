// Sales speed (sold in the last N days, last sold) worked out from an index of the stock history: the same answers as
// walking each item's history, on random data.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { soldQty, lastSold } = await import('../../src/stock/salesSpeed.js')
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100

// the plain way (as it was): walk every move of the item
function plainSold(db, itemId, storeId, days) {
  const since = Date.now() - days * 86400000
  let q = 0
  for (const m of db.stockMoves.filter((x) => x.itemId === itemId)) {
    if (m.date < since) continue
    if (storeId && storeId !== 'all' && m.storeId !== storeId) continue
    if (/^Sale|^Refund|^Exchange return/.test(m.reason || '')) q -= m.qty
  }
  return r2(Math.max(0, q))
}
function plainLast(db, itemId, storeId) {
  let t = 0
  for (const m of db.stockMoves.filter((x) => x.itemId === itemId))
    if (
      m.qty < 0 &&
      /^Sale/.test(m.reason || '') &&
      (!storeId || storeId === 'all' || m.storeId === storeId) &&
      m.date > t
    )
      t = m.date
  return t || null
}

function randomShop(seed) {
  let x = seed
  const rnd = () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648
  const reasons = [
    'Sale #1',
    'Refund #2',
    'Exchange return #3',
    'Receive',
    'CSV import',
    'Sale',
    'Count',
    'Transfer out',
    '',
  ]
  const now = Date.now()
  const moves = []
  for (let k = 0; k < 600; k++)
    moves.push({
      id: 'm' + k,
      itemId: 'i' + Math.floor(rnd() * 12),
      storeId: 'st_' + (1 + Math.floor(rnd() * 3)),
      qty: r2((rnd() < 0.7 ? -1 : 1) * Math.ceil(rnd() * 6) * (rnd() < 0.2 ? 0.5 : 1)),
      reason: reasons[Math.floor(rnd() * reasons.length)],
      date: now - Math.floor(rnd() * 120 * 86400000) + (rnd() < 0.05 ? 86400000 : 0),
    })
  return { stockMoves: moves }
}

test('sold in the last 7, 30 and 90 days and last sold: as the plain way, every item and shop', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const db = randomShop(seed)
    for (let k = 0; k < 13; k++)
      for (const st of ['st_1', 'st_2', 'st_3', 'all', undefined, null]) {
        for (const days of [7, 28, 30, 90])
          assert.equal(soldQty(db, 'i' + k, st, days), plainSold(db, 'i' + k, st, days))
        assert.equal(lastSold(db, 'i' + k, st), plainLast(db, 'i' + k, st))
      }
  }
})

test('a new sale shows at once (a new history is a new index)', () => {
  const db = randomShop(3)
  const before = soldQty(db, 'i1', 'st_1', 30)
  const next = {
    stockMoves: [
      ...db.stockMoves,
      { id: 'n', itemId: 'i1', storeId: 'st_1', qty: -2, reason: 'Sale #9', date: Date.now() },
    ],
  }
  assert.equal(soldQty(next, 'i1', 'st_1', 30), r2(before + 2))
})

test('a sale exactly 30 days ago counts, and a move saved with no date always counts (as before)', () => {
  const real = Date.now
  const now = 1_800_000_000_000
  Date.now = () => now
  try {
    const db = {
      stockMoves: [
        { id: 'a', itemId: 'x', storeId: 'st_1', qty: -2, reason: 'Sale #1', date: now - 30 * 86400000 },
        { id: 'b', itemId: 'x', storeId: 'st_1', qty: -1, reason: 'Sale #2', date: now - 30 * 86400000 - 1 },
        { id: 'c', itemId: 'x', storeId: 'st_1', qty: -4, reason: 'Sale #3' },
      ],
    }
    assert.equal(soldQty(db, 'x', 'st_1', 30), plainSold(db, 'x', 'st_1', 30))
    assert.equal(soldQty(db, 'x', 'st_1', 30), 6)
  } finally {
    Date.now = real
  }
})
