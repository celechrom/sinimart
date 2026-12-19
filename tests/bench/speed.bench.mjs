// Speed of the work the app does on every sale, scan, search and sync, on a shop the size of the real one.
//   node tests/bench/speed.bench.mjs            today's size (about a week of sales)
//   node tests/bench/speed.bench.mjs 90         what each device holds after 90 days
// Prints the middle time of several runs, in milliseconds (a shop tablet is about 4–6 times slower than a computer).
import '../unit/resolve.mjs'
import { produce, setAutoFreeze } from 'immer'
import { shopData } from './shopdata.mjs'
setAutoFreeze(false)
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window ??= globalThis

const { diffDb, applyRow, prune, applyStockLevels, indexer } = await import('../../src/core/cloud.js')
// the app applies a batch of rows with one index (older versions of the app had none)
const applyAll = (d, rows) => {
  const at = indexer?.(rows.length <= 16)
  for (const r of rows) applyRow(d, r, at)
}
const { activityOf } = await import('../../src/core/activity.js')
const { sortedView } = await import('../../src/core/sorted.js')
// (versions before 19 Dec 2026 keep viewItems in core/model.js)
const viewItems =
  (await import('../../src/items/catalog.js')).viewItems || (await import('../../src/core/model.js')).viewItems
const { migrate } = await import('../../src/core/data.js')
const { searchItems } = await import('../../src/items/catalog.js')
const { stockForLine } = await import('../../src/stock/stockRules.js')
const { takeReceiptNo } = await import('../../src/sales/ticket.js')
const { changesBetween } = await import('../../src/core/persist.js') // (not in older versions of the app)

const days = Number(process.argv[2]) || 7
const out = []
const time = (name, fn, runs = 7) => {
  const t = []
  for (let k = 0; k < runs; k++) {
    const a = performance.now()
    fn(k)
    t.push(performance.now() - a)
  }
  t.sort((a, b) => a - b)
  const ms = t[Math.floor(t.length / 2)]
  out.push([name, ms])
  console.log(name.padEnd(62), ms.toFixed(1).padStart(9), 'ms')
  return ms
}

const db = shopData({ days })
const store = db.stores[1].id
console.log(
  `\nShop data: ${db.items.length} items, ${db.receipts.length} receipts, ${db.stockMoves.length} stock moves (${days} days), ${(JSON.stringify(db).length / 1e6).toFixed(1)} MB as text\n`,
)

// one sale of 3 lines, the way the till records it
const sale = (d, k = 0) => {
  const lines = [0, 1, 2].map((x) => {
    const it = d.items[(k * 31 + x * 977) % d.items.length]
    return { itemId: it.id, name: it.name, price: it.price, qty: 1 }
  })
  for (const l of lines) stockForLine(d, l, store, { note: '#1', by: 'e_1' })
  d.receipts.push({
    id: 'r_new' + k + Math.random(),
    no: 'ZZ9-0000' + k,
    date: Date.now(),
    type: 'sale',
    lines,
    total: 10,
    payments: [{ type: 'Cash', amount: 10 }],
    storeId: store,
    employeeId: 'e_1',
  })
  d.auditLog.push({ id: 'a_new' + k + Math.random(), at: Date.now(), type: 'x', storeId: store })
}
let next = db
time('SALE  record a 3-line sale (stock, receipt)', (k) => {
  next = produce(db, (d) => sale(d, k))
})
time('SALE  receipt number on a till without the cloud', () => {
  produce(db, (d) => {
    takeReceiptNo(d)
  })
})
time('SALE  what changed, for the cloud (diffDb)', () => diffDb(db, next))
time('SALE  what changed, for the activity log', () => activityOf(db, next))
time('SALE  save: copy the whole shop data for the device storage', () => structuredClone(next), 5)
if (changesBetween)
  time('SALE  save: copy only what changed (a change record)', () => structuredClone(changesBetween(db, next)))
// what the screens hold is worked out again after every sale: the shop after each of 7 different sales, made before
// the clock starts, so each run sees an item list it has not seen (as the till does)
const afterSale = Array.from({ length: 7 }, (_, k) => produce(db, (d) => sale(d, k + 1)))
sortedView(db)
viewItems(db, store)
time('SCREEN items A–Z again after a sale', (k) => sortedView(afterSale[k]))
time("SCREEN this shop's prices and stock after a sale", (k) => viewItems(afterSale[k], store))
const view = viewItems(next, store)
const sellable = () => view.filter((i) => !i.hasVariants && i.available !== false)
time('SEARCH the first letter after the app starts ("m")', () => searchItems(sellable(), 'm'), 1)
for (const q of ['a', 'mi', 'milo', 'milo ais']) time(`SEARCH typing "${q}"`, () => searchItems(sellable(), q))
// with any promotion on the shop's list the till asks for each tile's promotion price the first time it is drawn,
// and the price-tag page asks for every tag
const { promoPriceFor } = await import('../../src/sales/promotions.js')
time('TILES the promotion price of 100 items, drawn the first time', (k) => {
  const d = afterSale[k % afterSale.length]
  for (let n = 0; n < 100; n++) promoPriceFor(d, d.items[n * 50], store, d.items[n * 50].price)
})

// rows arriving from the other shops
const row = (k) => ({
  coll: 'stockMoves',
  id: 'm_remote' + k + Math.random(),
  deleted: false,
  data: {
    id: 'm_remote' + k,
    date: Date.now(),
    itemId: db.items[(k * 53) % db.items.length].id,
    storeId: db.stores[0].id,
    qty: -1,
    reason: 'Sale',
  },
})
const rrow = (k) => ({
  coll: 'receipts',
  id: 'r_remote' + k + Math.random(),
  deleted: false,
  data: {
    id: 'r_remote' + k,
    date: Date.now(),
    type: 'sale',
    lines: [],
    total: 5,
    payments: [],
    storeId: db.stores[0].id,
  },
})
time('SYNC  one row from another shop', (k) => produce(db, (d) => applyAll(d, [row(k)])))
const batch = Array.from({ length: 1000 }, (_, k) => (k % 4 ? row(k) : rrow(k)))
time('SYNC  1,000 rows after being offline (one pull)', () => produce(db, (d) => applyAll(d, batch)), 3)
const levels = {}
for (const it of db.items)
  for (const st of db.stores) if (it.stockBy[st.id] !== undefined) levels[it.id + '|' + st.id] = it.stockBy[st.id]
let sameAfter = null
time('SYNC  stock check every 5 minutes, nothing new', () => {
  sameAfter = produce(db, (d) => applyStockLevels(d, levels)) === db
})
console.log(
  '      (data left untouched by that check: ' + (sameAfter ? 'yes' : 'no — every item is saved and drawn again') + ')',
)
if (days <= 30 || indexer)
  time(
    'SYNC  first download on a new device (every record)',
    () => {
      const d = { ...db, stockMoves: [], receipts: [], items: [] }
      const at = indexer?.()
      for (const c of ['items', 'receipts', 'stockMoves'])
        for (const x of db[c]) applyRow(d, { coll: c, id: x.id, data: x, deleted: false }, at)
    },
    1,
  )

// starting the app
time('START bring saved data up to date (migrate)', () => migrate(structuredClone(db)), 3)
time('START the copy alone (to take off the line above)', () => structuredClone(db), 3)
time(
  'START drop history older than 90 days (prune)',
  () => (indexer ? prune({ ...db }, 90, store) : produce(db, (x) => prune(x, 90, store))),
  3,
)

// reports
const agg = () => {
  const by = {}
  for (const r of db.receipts)
    for (const l of r.lines) {
      const x = (by[l.itemId] ??= { qty: 0, net: 0 })
      x.qty += l.qty
      x.net += l.net
    }
  return by
}
time('REPORT sales by item, every receipt', agg)
if (process.env.BENCH_JSON)
  (await import('node:fs')).writeFileSync(process.env.BENCH_JSON, JSON.stringify({ days, out }))
