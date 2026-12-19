// The speed-ups must not change a single result: each one is checked against the plain, slow way of doing the same.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window ??= globalThis

const { diffDb, applyRow, indexer, applyStockLevels, ARRAY_COLLS, Cloud, LIVE_WAIT_MS } =
  await import('../../src/core/cloud.js')
const { changesBetween, applyChanges, replay, changeSize } = await import('../../src/core/persist.js')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const shop = (rnd, n = 30) => ({
  _stamp: 's0',
  settings: { storeName: 'S', nextReceiptNo: 1, paymentTypes: ['Cash'] },
  counters: { po: 1 },
  ocrAliases: { a: 'i_1' },
  stores: [{ id: 'st_1' }, { id: 'st_2' }],
  items: Array.from({ length: n }, (_, k) => ({
    id: 'i_' + k,
    name: 'ITEM ' + k,
    price: k,
    stockBy: { st_1: Math.floor(rnd() * 9), st_2: 3 },
  })),
  receipts: Array.from({ length: n }, (_, k) => ({
    id: 'r_' + k,
    total: k,
    lines: [{ itemId: 'i_' + k, qty: 1 }],
    storeId: 'st_1',
  })),
  stockMoves: Array.from({ length: n }, (_, k) => ({ id: 'm_' + k, itemId: 'i_' + k, storeId: 'st_1', qty: -1 })),
  openTickets: Array.from({ length: 5 }, (_, k) => ({ id: 't_' + k, name: 'T' + k, lines: [] })),
  tagQueue: [],
  damaged: [{ id: 'dm_1', qty: 1 }],
  notes: ['a', 'b'],
})
// one random change of the kind the screens make (inside immer, so unchanged parts stay shared)
let seq = 0
const edits = [
  (d) => {
    d.receipts.push({ id: 'r_n' + ++seq, total: 5, lines: [], storeId: 'st_2' })
  },
  (d, r) => {
    d.stockMoves.push({ id: 'm_n' + ++seq, itemId: 'i_1', storeId: 'st_1', qty: -2 })
    d.items[Math.floor(r() * d.items.length)].stockBy.st_1 -= 2
  },
  (d, r) => {
    if (d.items.length) d.items[Math.floor(r() * d.items.length)].price = Math.round(r() * 100)
  },
  (d, r) => {
    if (d.openTickets.length) d.openTickets.splice(Math.floor(r() * d.openTickets.length), 1)
  },
  (d, r) => {
    const k = Math.floor(r() * d.openTickets.length)
    d.openTickets = d.openTickets.filter((_, i) => i !== k)
    d.openTickets.push({ id: 't_n' + ++seq, name: 'NEW', lines: [] })
  },
  (d) => {
    d.openTickets.unshift({ id: 't_f' + ++seq, name: 'FIRST', lines: [] })
  },
  (d) => {
    d.items.sort((a, b) => a.price - b.price || a.id.localeCompare(b.id))
  },
  (d, r) => {
    d.settings.nextReceiptNo++
    if (r() < 0.3) delete d.settings.storeName
    else d.settings.storeName = 'S' + seq
  },
  (d) => {
    d.tagQueue = [{ id: 'tq_' + ++seq }, ...d.tagQueue.slice(0, 3)]
  },
  (d, r) => {
    d.notes.push('n' + ++seq)
    if (r() < 0.5) d.notes.shift()
  },
  (d, r) => {
    d.ocrAliases['k' + ++seq] = 'i_2'
    if (r() < 0.3) delete d.ocrAliases.a
  },
  (d, r) => {
    if (r() < 0.5) delete d.damaged
    else d.damaged = [...(d.damaged || []), { id: 'dm_n' + ++seq, qty: 2 }]
  },
  (d, r) => {
    if (d.receipts.length > 3) {
      const k = Math.floor(r() * d.receipts.length)
      d.receipts[k].refunded = true
      d.receipts.splice(Math.max(0, k - 1), 1)
    }
  },
  (d) => {
    d.extra = { made: ++seq }
  },
]
const randomEdit = (db, rnd) =>
  produce(db, (d) => {
    for (let k = 1 + Math.floor(rnd() * 3); k > 0; k--) edits[Math.floor(rnd() * edits.length)](d, rnd)
  })

// the plain way diffDb worked before: look every record up by id
function slowDiff(prev, next) {
  const ch = []
  for (const c of ARRAY_COLLS) {
    const a = prev[c] || [],
      b = next[c] || []
    if (a === b) continue
    const am = new Map(a.map((x) => [x.id, x]))
    for (const x of b) {
      if (am.get(x.id) !== x) ch.push({ coll: c, id: x.id, data: x })
      am.delete(x.id)
    }
    for (const id of am.keys()) ch.push({ coll: c, id, data: null })
  }
  return ch
}
const key = (c) => `${c.coll}/${c.id}/${c.data ? JSON.stringify(c.data) : 'deleted'}`

test('what goes to the cloud is the same as before, for 3,000 random changes', () => {
  const rnd = rng(11)
  let db = shop(rnd)
  for (let k = 0; k < 3000; k++) {
    const next = randomEdit(db, rnd)
    const fast = diffDb(db, next)
      .filter((c) => ARRAY_COLLS.includes(c.coll))
      .map(key)
      .sort()
    assert.deepEqual(fast, slowDiff(db, next).map(key).sort(), 'change ' + k)
    db = next
  }
})

test('change records bring the saved copy to exactly the new data, order included, for 3,000 random changes', () => {
  const rnd = rng(5)
  let db = shop(rnd)
  const disk = structuredClone(db) // what the device storage holds
  for (let k = 0; k < 3000; k++) {
    const next = randomEdit(db, rnd)
    const ch = structuredClone(changesBetween(db, next)) // records are copied when they are written
    assert.ok(changeSize(ch) >= 0)
    assert.equal(applyChanges(disk, ch), true, 'change ' + k)
    const want = structuredClone(next)
    delete want._stamp
    const got = { ...disk }
    delete got._stamp
    assert.deepEqual(got, want, 'change ' + k)
    db = next
  }
})

test('nothing changed: no entry; changes for other data are refused whole', () => {
  const rnd = rng(3)
  const db = shop(rnd)
  assert.deepEqual(changesBetween(db, { ...db, _stamp: 'other' }), [])
  const next = produce(db, (d) => {
    d.receipts.push({ id: 'r_x' })
    d.settings.storeName = 'CHANGED'
  })
  const other = structuredClone(db)
  other.receipts.pop() // not the data the change was made from
  const before = structuredClone(other)
  assert.equal(applyChanges(other, changesBetween(db, next)), false)
  assert.deepEqual(other, before, 'left as it was — not even the settings')
})

test('reading: the whole copy plus the records that follow on from it; left-over records are not used', () => {
  const rnd = rng(9)
  const v0 = shop(rnd)
  const step = (db, st) => {
    const next = { ...randomEdit(db, rnd), _stamp: st }
    return [next, { from: db._stamp, to: st, ch: changesBetween(db, next) }]
  }
  const [v1, r1] = step(v0, 's1'),
    [v2, r2] = step(v1, 's2'),
    [v3, r3] = step(v2, 's3')
  // records come back in any order
  assert.deepEqual(replay(structuredClone(v0), structuredClone([r3, r1, r2])), structuredClone(v3))
  // an older version of the app wrote a whole copy (stamp sX) and left r1…r3 behind; then one new record was added
  const old = { ...v1, _stamp: 'sX' }
  const [v4, r4] = step(old, 's4')
  assert.deepEqual(replay(structuredClone(old), structuredClone([r1, r2, r3, r4])), structuredClone(v4))
  assert.deepEqual(replay(structuredClone(old), structuredClone([r1, r2, r3])), structuredClone(old))
  assert.equal(replay(null, [r1]), null)
})

test('rows from the cloud give the same data with the index as without, in any batch', () => {
  const rnd = rng(21)
  let a = shop(rnd),
    b = a
  for (let round = 0; round < 300; round++) {
    const rows = Array.from({ length: 1 + Math.floor(rnd() * 40) }, () => {
      const coll = ['items', 'receipts', 'stockMoves', 'openTickets', 'settings', 'ocrAliases', 'tagQueue'][
        Math.floor(rnd() * 7)
      ]
      const have = a[coll],
        id =
          Array.isArray(have) && have.length && rnd() < 0.6
            ? have[Math.floor(rnd() * have.length)].id
            : coll[0] + '_c' + Math.floor(rnd() * 50)
      const deleted = rnd() < 0.15
      const data =
        coll === 'settings'
          ? { storeName: 'N' + round }
          : coll === 'ocrAliases'
            ? 'i_3'
            : coll === 'stockMoves'
              ? { id, itemId: 'i_' + Math.floor(rnd() * 30), storeId: 'st_2', qty: -1 }
              : coll === 'items'
                ? { id, name: 'CLOUD ' + Math.floor(rnd() * 5), price: 1 }
                : { id, total: Math.floor(rnd() * 3), lines: [] }
      return { coll, id: coll === 'settings' ? 'main' : id, deleted, data }
    })
    a = produce(a, (d) => {
      for (const r of rows) applyRow(d, r)
    })
    b = produce(b, (d) => {
      const at = indexer(round % 2 === 0)
      for (const r of rows) applyRow(d, r, at)
    })
    assert.deepEqual(b, a, 'round ' + round)
    // the same rows again change nothing at all: the very same data object comes back
    assert.equal(
      produce(b, (d) => {
        const at = indexer()
        for (const r of rows.filter((x) => !x.deleted && x.coll !== 'stockMoves')) applyRow(d, r, at)
      }) === b || rows.some((x, i) => rows.findIndex((y) => y.coll === x.coll && y.id === x.id) !== i),
      true,
      'round ' + round,
    )
  }
  // without immer too (the first download on a new device)
  const plainA = structuredClone(a),
    plainB = structuredClone(a)
  const rows = a.receipts.map((r) => ({
    coll: 'receipts',
    id: r.id + 'x',
    deleted: false,
    data: { ...r, id: r.id + 'x' },
  }))
  for (const r of rows) applyRow(plainA, r)
  const at = indexer()
  for (const r of rows) applyRow(plainB, r, at)
  assert.deepEqual(plainB, plainA)
})

test('the 5-minute stock check touches only items whose stock is different', () => {
  const rnd = rng(2)
  const db = shop(rnd)
  const levels = {}
  for (const it of db.items) for (const [st, q] of Object.entries(it.stockBy)) levels[it.id + '|' + st] = q
  assert.equal(
    produce(db, (d) => applyStockLevels(d, levels)),
    db,
    'nothing new: the very same data',
  )
  levels['i_3|st_1'] = 99
  delete levels['i_4|st_2']
  const next = produce(db, (d) => applyStockLevels(d, levels))
  assert.deepEqual(next.items[3].stockBy, { st_1: 99, st_2: 3 })
  assert.deepEqual(next.items[4].stockBy, { st_1: db.items[4].stockBy.st_1 })
  assert.equal(next.items.filter((it, k) => it !== db.items[k]).length, 2)
  const plain = structuredClone(db)
  applyStockLevels(plain, levels)
  assert.deepEqual(plain, next)
})

test('rows that arrive live within a moment are applied together', async () => {
  const got = []
  const me = { h: { applyRows: (r) => got.push(r) }, outbox: new Map(), stopped: false }
  Cloud.prototype.gather.call(Object.setPrototypeOf(me, Cloud.prototype), { coll: 'receipts', id: 'r1' })
  me.gather({ coll: 'stockMoves', id: 'm1' })
  me.gather({ coll: 'stockMoves', id: 'm2' })
  assert.equal(got.length, 0)
  await new Promise((r) => setTimeout(r, LIVE_WAIT_MS + 80))
  assert.deepEqual(
    got.map((b) => b.map((r) => r.id)),
    [['r1', 'm1', 'm2']],
  )
  me.gather({ coll: 'receipts', id: 'r2' })
  me.stopped = true
  await new Promise((r) => setTimeout(r, LIVE_WAIT_MS + 80))
  assert.equal(got.length, 1, 'a stopped engine applies nothing (the next pull brings the rows)')
})

// ── The first save after a start ──
// What was read is remembered as it was (shapeOf) before it is brought up to date in place. The first change
// record must then take what the device holds to what the app has now.
const { shapeOf, smallParts } = await import('../../src/core/persist.js')
// what bringing data up to date does to a record in place: the same result however often it runs
const tidy = (db) => {
  for (const i of db.items) i.priceBy = i.priceBy || {}
  for (const r of db.receipts) if (!r.storeId) r.storeId = 'st_1'
  return db
}
const noStamp = (db) => {
  const c = { ...db }
  delete c._stamp
  return c
}

test('what the device holds, plus the first change record after a start, is the data as it is now', () => {
  const rnd = rng(31)
  let carried = 0
  for (let round = 0; round < 500; round++) {
    const held = shop(rnd, 10 + Math.floor(rnd() * 25)) // what the device holds
    for (const r of held.receipts) if (rnd() < 0.2) delete r.storeId
    held.oldList = [{ id: 'old_1' }, { id: 'old_2' }]
    const raw = structuredClone(held) // as the app reads it when it starts
    const shape = shapeOf(raw),
      small = smallParts(raw)
    // brought up to date in place, the way migrate and prune do it
    tidy(raw)
    raw.settings = { ...raw.settings } // always a new object, with the same content
    if (rnd() < 0.3) raw.vouchers = raw.vouchers || [] // a list this copy did not have yet
    if (rnd() < 0.3) raw.stockMoves = raw.stockMoves.filter((_, k) => k % 3) // history dropped: a new, shorter list
    if (rnd() < 0.2) raw.receipts = raw.receipts.filter((r) => r.total % 4)
    if (rnd() < 0.2) raw.openTickets.push({ id: 't_start' + round, name: 'ADDED IN PLACE', lines: [] })
    if (rnd() < 0.2) raw.openTickets.splice(0, 1)
    if (rnd() < 0.2) delete raw.oldList // a list that is no longer kept
    assert.equal(smallParts(raw), small, 'no part that is not a list was changed')
    // then the screens change things (sign-in, a sale, …) before the first save
    let now = raw
    for (let k = Math.floor(rnd() * 3); k > 0; k--) now = randomEdit(now, rnd)
    const ch = structuredClone(changesBetween(shape, now))
    carried += changeSize(ch)
    const disk = structuredClone(held)
    assert.equal(applyChanges(disk, ch), true, 'round ' + round)
    // the next start reads that, and tidies the records the change did not carry
    assert.deepEqual(noStamp(tidy(disk)), noStamp(structuredClone(now)), 'round ' + round)
  }
  assert.ok(carried > 2000, `the rounds carried only ${carried} records`)
})

test('after a start, a list nobody touched makes no entry; records taken out count towards a big change', () => {
  const db = shop(rng(2))
  assert.deepEqual(changesBetween(shapeOf(db), db), [])
  assert.deepEqual(changesBetween(shapeOf(db), { ...db, _stamp: 'other' }), [])
  const less = { ...db, receipts: db.receipts.slice(10), items: [...db.items] }
  const ch = changesBetween(shapeOf(db), less)
  assert.deepEqual(
    ch.map((e) => e.k),
    ['receipts'],
  )
  assert.equal(changeSize(ch), 10)
  // the shape keeps the lists as they were read, even when one is added to in place afterwards
  const shape = shapeOf(db)
  db.notes.push('in place')
  assert.deepEqual(changesBetween(shape, db), [{ k: 'notes', n: 2, at: [], del: [], add: ['in place'] }])
})

test('the parts that are not lists read the same whatever order their keys are in, and differently for any other value', () => {
  const a = () => ({
    _stamp: 's1',
    settings: { storeName: 'S', pay: ['Cash', 'QR'], deep: { x: 1, y: [1, { p: 1, q: 2 }] }, permsV5: true },
    counters: { po: 1, to: 2 },
    items: [{ id: 1 }],
  })
  const b = {
    items: [],
    counters: { to: 2, po: 1 },
    settings: { permsV5: true, deep: { y: [1, { q: 2, p: 1 }], x: 1 }, pay: ['Cash', 'QR'], storeName: 'S' },
    _stamp: 's2',
  }
  assert.equal(smallParts(a()), smallParts(b))
  const changes = [
    (d) => (d.settings.storeName = 'T'),
    (d) => d.settings.pay.reverse(),
    (d) => (d.settings.deep.y[1].q = 3),
    (d) => (d.settings.deep.x = '1'),
    (d) => delete d.settings.permsV5,
    (d) => (d.settings.permsV6 = true),
    (d) => delete d.counters,
    (d) => (d.ocrAliases = {}),
    (d) => (d.settings = null),
  ]
  for (const change of changes) {
    const d = a()
    change(d)
    assert.notEqual(smallParts(d), smallParts(b), String(change))
  }
})
