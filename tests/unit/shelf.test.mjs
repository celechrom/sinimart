// A shelf is at most 7 across × 5 down. Shelves made bigger are brought down when the database loads,
// every tile keeps its row and column, and a tile that falls off the edge moves to the first free square.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { fitShelves, shelfSize, MAX_COLS, MAX_ROWS, NEW_SHELF } = await import('../../src/sales/shelf.js')
const { migrateMulti } = await import('../../src/core/data.js')

const item = (id) => ({ kind: 'item', id })

test('the limit is 7 × 5 and a new shelf starts at it', () => {
  assert.equal(MAX_COLS, 7)
  assert.equal(MAX_ROWS, 5)
  assert.deepEqual(NEW_SHELF, { cols: 7, rows: 5 })
})

test('an 8 × 5 shelf becomes 7 × 5: tiles keep their place, the one in the last column moves to the first free square', () => {
  // row 0: five tiles, the 8th square (column 7) holds PLASTIC; row 1: BUAH in column 0
  const tiles = {
    0: item('a'),
    1: item('b'),
    2: item('c'),
    3: item('d'),
    4: item('e'),
    7: item('plastic'),
    8: item('buah'),
    12: item('x'),
  }
  const db = { salePages: [{ id: 'p', cols: 8, rows: 5, tiles }] }
  fitShelves(db)
  const p = db.salePages[0]
  assert.deepEqual(shelfSize(p), { cols: 7, rows: 5 })
  assert.equal(p.tiles[0].id, 'a')
  assert.equal(p.tiles[4].id, 'e')
  assert.equal(p.tiles[5].id, 'plastic') // first free square on the shelf
  assert.equal(p.tiles[7].id, 'buah') // row 1, column 0 → square 7 on a 7-wide shelf
  assert.equal(p.tiles[11].id, 'x') // row 1, column 4 → 7 + 4
  assert.equal(Object.keys(p.tiles).length, 8) // nothing lost
})

test('a tall shelf loses its extra rows the same way, and smaller shelves are left alone', () => {
  const db = {
    salePages: [
      { id: 'tall', cols: 4, rows: 8, tiles: { 0: item('a'), 31: item('last') } },
      { id: 'small', cols: 4, rows: 5, tiles: { 3: item('s') } },
      { id: 'old', tiles: { 2: item('o') } }, // from before shelves had a size: 4 across
    ],
  }
  fitShelves(db)
  const [tall, small, old] = db.salePages
  assert.deepEqual(shelfSize(tall), { cols: 4, rows: 5 })
  assert.equal(tall.tiles[0].id, 'a')
  assert.equal(tall.tiles[1].id, 'last')
  assert.deepEqual(shelfSize(small), { cols: 4, rows: 5 })
  assert.equal(small.tiles[3].id, 's')
  assert.equal(old.cols, undefined)
  assert.equal(old.tiles[2].id, 'o')
})

test('a shelf with more tiles than 7 × 5 squares is left as it is rather than losing tiles', () => {
  const tiles = {}
  for (let i = 0; i < 36; i++) tiles[i] = item('t' + i)
  const db = { salePages: [{ id: 'full', cols: 9, rows: 4, tiles }] }
  fitShelves(db)
  assert.deepEqual(shelfSize(db.salePages[0]), { cols: 9, rows: 4 })
  assert.equal(Object.keys(db.salePages[0].tiles).length, 36)
})

test('loading the database does it, and doing it twice changes nothing', async () => {
  const { seedDb } = await import('../../src/core/data.js')
  const mk = () => {
    const d = seedDb()
    d.salePages = [{ id: 'p', cols: 8, rows: 5, tiles: { 7: item('plastic'), 8: item('buah') } }]
    return d
  }
  const once = JSON.parse(JSON.stringify(migrateMulti(mk()).salePages))
  assert.deepEqual(shelfSize(once[0]), { cols: 7, rows: 5 })
  const again = migrateMulti(migrateMulti(mk()))
  assert.deepEqual(again.salePages, once)
})

// "Fill empty squares…" on a shelf
const { shelfFill } = await import('../../src/sales/shelf.js')
const DAY = 86400000,
  NOW = Date.UTC(2026, 11, 19, 4)
const fillShop = () => ({
  categories: [
    { id: 'c_drinks', name: 'DRINKS' },
    { id: 'c_food', name: 'FOOD' },
  ],
  items: [
    { id: 'tea', name: 'TEH', categoryId: 'c_drinks' },
    { id: 'cola', name: 'COLA', categoryId: 'c_drinks' },
    { id: 'air', name: 'AIR 1.5L', categoryId: 'c_drinks', available: false }, // hidden from the sales screen
    { id: 'shirt', name: 'BAJU', categoryId: 'c_drinks', hasVariants: true },
    { id: 'shirt-s', name: 'BAJU S', parentId: 'shirt', categoryId: 'c_drinks' },
    { id: 'shirt-m', name: 'BAJU M', parentId: 'shirt' },
    { id: 'rice', name: 'BERAS', categoryId: 'c_food' },
  ],
  receipts: [
    // (qty sold, item) — at this shop, in the last 30 days, unless said otherwise
    sold(NOW - DAY, 'st_1', [
      [2, 'tea'],
      [1, 'shirt-s'],
      [3, 'gone'], // an item that is no longer listed
    ]),
    sold(NOW - 2 * DAY, 'st_1', [
      [3, 'shirt-m'],
      [3, 'cola'],
      [-5, 'cola'], // brought back in an exchange: taken off nothing
      [4, null], // a line typed by hand
    ]),
    sold(NOW - 3 * DAY, 'st_2', [[50, 'rice']]), // another shop
    sold(NOW - 31 * DAY, 'st_1', [[50, 'rice']]), // too long ago
    { ...sold(NOW - DAY, 'st_1', [[50, 'rice']]), type: 'refund' },
  ],
})
function sold(date, storeId, lines) {
  return { type: 'sale', date, storeId, lines: lines.map(([qty, itemId]) => ({ qty, itemId })) }
}
const tiles = (list) => list.map((t) => t.kind + ':' + t.id)

test('fill with best sellers: most sold first at this shop in the last 30 days, sizes counted for their item', () => {
  const db = fillShop()
  // BAJU 1 + 3 = 4, COLA 3, TEH 2; the item no longer listed, the other shop, the old sale and the refund count for nothing
  assert.deepEqual(tiles(shelfFill(db, 'best', 'st_1', NOW)), ['item:shirt', 'item:cola', 'item:tea'])
  assert.deepEqual(tiles(shelfFill(db, 'best', 'st_2', NOW)), ['item:rice'])
  assert.deepEqual(shelfFill(db, 'best', 'st_3', NOW), [])
  assert.deepEqual(shelfFill({ ...db, receipts: [] }, 'best', 'st_1', NOW), [])
})

test('fill with a category: its items A–Z, not their sizes and not hidden ones; or one tile per category', () => {
  const db = fillShop()
  assert.deepEqual(tiles(shelfFill(db, 'cat:c_drinks', 'st_1', NOW)), ['item:shirt', 'item:cola', 'item:tea'])
  assert.deepEqual(tiles(shelfFill(db, 'cat:c_food', 'st_1', NOW)), ['item:rice'])
  assert.deepEqual(shelfFill(db, 'cat:nope', 'st_1', NOW), [])
  assert.deepEqual(tiles(shelfFill(db, 'cats', 'st_1', NOW)), ['category:c_drinks', 'category:c_food'])
  assert.deepEqual(shelfFill(db, '', 'st_1', NOW), [])
  // the lists it reads are left as they are
  assert.deepEqual(
    db.items.map((i) => i.id),
    fillShop().items.map((i) => i.id),
  )
})
