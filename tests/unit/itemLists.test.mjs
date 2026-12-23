// The item list as the screens see it (A–Z, one shop's prices and stock, a search) is worked out once and kept
// while the items it came from stay the same. Each kept result is held here to the plain way of working it out.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)

// count the name comparisons the A–Z order makes (the app makes its collator once, when it is loaded)
let compares = 0
const RealCollator = Intl.Collator
Intl.Collator = function (...a) {
  const c = new RealCollator(...a)
  return { compare: (x, y) => (compares++, c.compare(x, y)) }
}
const { sortedView } = await import('../../src/core/sorted.js')
Intl.Collator = RealCollator
const { viewItems, searchItems, matchesText, bestFirst, variantsOf, priceOf, allCodes } =
  await import('../../src/items/catalog.js')
const { stockOf } = await import('../../src/stock/levels.js')
const { ALL } = await import('../../src/core/shops.js')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const same = (a, b, msg) => {
  assert.equal(a.length, b.length, msg)
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) assert.fail(`${msg}: place ${k} is another record`)
}

// ── the plain ways, as they were before anything was kept ──
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
function plainSort(items) {
  const name = new Map(items.map((i) => [i.id, i.name]))
  const key = items.map((i, k) => ({
    i,
    k,
    n: i.parentId ? (name.get(i.parentId) ?? i.name) : i.name,
    child: i.parentId ? 1 : 0,
  }))
  key.sort(
    (a, b) => collator.compare(String(a.n ?? '').trim(), String(b.n ?? '').trim()) || a.child - b.child || a.k - b.k,
  )
  return key.map((x) => x.i)
}
function plainView(db, storeId) {
  const unitsFor = (i) =>
    storeId === ALL || !i.units?.some((u) => u.priceBy?.[storeId] != null)
      ? i.units
      : i.units.map((u) => (u.priceBy?.[storeId] != null ? { ...u, price: u.priceBy[storeId] } : u))
  return db.items.map((i) => ({
    ...i,
    stock: stockOf(i, storeId),
    price: storeId === ALL ? i.price : priceOf(i, storeId),
    ...(i.units ? { units: unitsFor(i) } : {}),
  }))
}
function plainMatches(item, q) {
  const t = String(q ?? '')
    .trim()
    .toLowerCase()
  if (!t) return true
  return [item?.name, item?.sku, ...allCodes(item)].some((f) => f != null && String(f).toLowerCase().includes(t))
}
const plainOrder = (q) => {
  const t = String(q || '')
    .trim()
    .toLowerCase()
  const rank = (x) => {
    const n = String(x?.name || '').toLowerCase()
    return !t ? 0 : n.startsWith(t) ? 0 : n.split(/[^a-z0-9]+/).some((w) => w.startsWith(t)) ? 1 : 2
  }
  return (a, b) => rank(a) - rank(b)
}
function plainSearch(items, q, limit = Infinity) {
  const t = String(q || '').trim()
  return t
    ? items
        .filter((i) => plainMatches(i, t))
        .sort(plainOrder(t))
        .slice(0, limit)
    : []
}

// ── a shop whose names clash (same word in other capitals, numbers inside names), and the changes screens make ──
const WORDS = ['MILO', 'milo', 'Milo 2', 'MILO 10', 'ROTI', 'roti (BESAR)', 'GULA 50%', 'AIR 1.5L', ' TEH', 'teh', '']
let seq = 0
const newItem = (rnd) => ({
  id: 'i' + ++seq,
  name: WORDS[Math.floor(rnd() * WORDS.length)] + (rnd() < 0.5 ? '' : ' ' + Math.floor(rnd() * 12)),
  price: Math.round(rnd() * 500) / 10,
  stockBy: { st_1: Math.floor(rnd() * 9), st_2: 2 },
})
const shop = (rnd, n = 300) => ({
  settings: {},
  stores: [{ id: 'st_1' }, { id: 'st_2' }, { id: 'st_3' }],
  categories: [],
  items: Array.from({ length: n }, () => newItem(rnd)),
})
const any = (d, rnd) => d.items[Math.floor(rnd() * d.items.length)]
const steps = [
  // the common one, several times over: a sale or a delivery changes stock and nothing else
  ...Array.from({ length: 6 }, () => (d, r) => {
    any(d, r).stockBy.st_1 -= 1
  }),
  (d, r) => {
    any(d, r).name = WORDS[Math.floor(r() * WORDS.length)] + ' ' + Math.floor(r() * 12)
  },
  (d, r) => {
    d.items.push(newItem(r))
  },
  (d, r) => {
    d.items.splice(Math.floor(r() * d.items.length), 0, newItem(r))
  },
  (d, r) => {
    if (d.items.length > 50) d.items.splice(Math.floor(r() * d.items.length), 1)
  },
  // a size is added to an item (the item becomes a parent)
  (d, r) => {
    const p = any(d, r)
    if (p.parentId) return
    p.hasVariants = true
    d.items.push({ ...newItem(r), name: p.name + ' / S', parentId: p.id })
  },
  // a size moves to another item, or stops being a size
  (d, r) => {
    const kid = d.items.find((i) => i.parentId)
    if (kid) kid.parentId = r() < 0.5 ? undefined : any(d, r).id
  },
  // two items change places (a pull from the cloud can bring the list in another order)
  (d, r) => {
    const a = Math.floor(r() * d.items.length),
      b = Math.floor(r() * d.items.length)
    ;[d.items[a], d.items[b]] = [d.items[b], d.items[a]]
  },
  // an item is replaced by another record in the same place
  (d, r) => {
    const k = Math.floor(r() * d.items.length)
    d.items[k] = { ...d.items[k], id: 'i' + ++seq }
  },
  (d, r) => {
    const i = any(d, r)
    i.priceBy = { ...(i.priceBy || {}), [r() < 0.5 ? 'st_1' : 'st_3']: r() < 0.2 ? '' : Math.round(r() * 90) / 10 }
  },
  (d, r) => {
    any(d, r).price = r() < 0.1 ? null : Math.round(r() * 90) / 10
  },
  (d, r) => {
    const i = any(d, r)
    i.units = [
      {
        id: 'u1',
        name: 'CARTON',
        qty: 12,
        price: 30,
        barcode: '9' + seq,
        priceBy: r() < 0.5 ? { st_1: 28 } : undefined,
      },
      { id: 'u2', name: 'PACK', qty: 6, price: 16 },
    ]
  },
  (d, r) => {
    any(d, r).sharedStock = r() < 0.5
  },
  // something that is not an item at all
  (d) => {
    d.settings.n = ++seq
  },
]
const step = (db, rnd) =>
  produce(db, (d) => {
    for (let k = 1 + Math.floor(rnd() * 2); k > 0; k--) steps[Math.floor(rnd() * steps.length)](d, rnd)
  })

test('items A–Z after any change equals a fresh sort', () => {
  const rnd = rng(5)
  let db = shop(rnd)
  for (let k = 0; k < 2000; k++) {
    db = step(db, rnd)
    same(sortedView(db).items, plainSort(db.items), `step ${k}`)
  }
})

test('a stock change does not sort the items again; a new name does', () => {
  const rnd = rng(6)
  const a = shop(rnd)
  sortedView(a)
  compares = 0
  const b = produce(a, (d) => {
    d.items[7].stockBy.st_1 = 99
    d.items[120].price = 1
  })
  same(sortedView(b).items, plainSort(b.items), 'after a stock change')
  assert.equal(compares, 0, 'names were compared again')
  const c = produce(b, (d) => {
    d.items[7].name = 'ZZZ'
  })
  same(sortedView(c).items, plainSort(c.items), 'after a new name')
  assert.ok(compares > 0)
  assert.equal(sortedView(c).items.at(-1).name, 'ZZZ')
})

test('the shop view of every item equals a fresh one after any change', () => {
  const rnd = rng(8)
  let db = shop(rnd, 120)
  for (let k = 0; k < 700; k++) {
    db = step(db, rnd)
    for (const s of ['st_1', 'st_2', 'st_3', ALL])
      assert.deepEqual(viewItems(db, s), plainView(db, s), `step ${k}, ${s}`)
  }
})

test('the shop view asked for inside a change, on a list put together there, is not kept', () => {
  const rnd = rng(12)
  const base = shop(rnd, 30)
  let inside
  const next = produce(base, (d) => {
    d.items = d.items.filter((i, k) => k % 3)
    inside = viewItems(d, 'st_1').map((v) => v.id)
  })
  assert.deepEqual(
    inside,
    next.items.map((i) => i.id),
  )
  // every part of every view can still be read, and is what a fresh view gives
  for (const s of ['st_1', 'st_2', ALL])
    assert.deepEqual(JSON.parse(JSON.stringify(viewItems(next, s))), JSON.parse(JSON.stringify(plainView(next, s))), s)
  assert.equal(viewItems(next, 'st_1'), viewItems(next, 'st_1'))
})

test('an item that did not change keeps its view, and the same items give the same list', () => {
  const rnd = rng(9)
  const a = shop(rnd, 40)
  const va = viewItems(a, 'st_1')
  assert.equal(viewItems(a, 'st_1'), va)
  assert.equal(viewItems({ ...a, settings: { n: 1 } }, 'st_1'), va, 'a change elsewhere made a new list')
  const b = produce(a, (d) => {
    d.items[5].stockBy.st_1 = 99
  })
  const vb = viewItems(b, 'st_1')
  assert.notEqual(vb, va)
  assert.equal(vb[5].stock, 99)
  assert.notEqual(vb[5], va[5])
  for (let k = 0; k < 40; k++) if (k !== 5) assert.equal(vb[k], va[k], `item ${k} got a new view`)
  // each shop has its own
  assert.notEqual(viewItems(b, 'st_2')[4], vb[4])
  assert.equal(viewItems(b, 'st_2')[5].stock, 2)
  // a view is for reading: a write to it would show on every screen that holds it
  assert.throws(() => {
    vb[4].price = 0
  }, TypeError)
  // inside a change the items are being written to: what is asked there is worked out there and then
  produce(b, (d) => {
    assert.equal(viewItems(d, 'st_1')[6].stock, b.items[6].stockBy.st_1)
    d.items[6].stockBy.st_1 = 41
    assert.equal(viewItems(d, 'st_1')[6].stock, 41)
  })
  assert.equal(viewItems(b, 'st_1'), vb)
})

// ── search ──
const searchShop = (rnd) => {
  const names = [
    'MILO',
    'MILO AIS',
    'MILOMAX 3IN1',
    'NESCAFE (GOLD)',
    'GULA 50% KURANG',
    'AIR 1.5L',
    'SUSU-KOTAK 200ML',
    'roti gardenia',
    'KOPI/TEH',
    'ICE MILO',
    '7UP',
    '100PLUS',
    'KARI AYAM #2',
    'É CLAIR',
  ]
  const items = Array.from({ length: 400 }, (_, k) => ({
    id: 'i' + k,
    name: rnd() < 0.02 ? undefined : names[Math.floor(rnd() * names.length)] + (rnd() < 0.4 ? '' : ' ' + (k % 23)),
    sku: rnd() < 0.2 ? undefined : rnd() < 0.5 ? 'SM-' + (1000 + k) : 2612010000 + k, // some SKUs are numbers
    barcode: rnd() < 0.3 ? undefined : '955' + String(1000000 + Math.floor(rnd() * 8999999)),
    barcodes: rnd() < 0.2 ? ['880' + k, null, ''] : undefined,
    units: rnd() < 0.2 ? [{ id: 'u', barcode: rnd() < 0.5 ? '1955' + k : undefined }] : undefined,
  }))
  items.push({ id: 'zero', name: 0, sku: 0 }, { id: 'bare' })
  return items
}
const QUERIES = (rnd, items) => {
  const out = ['m', 'M', 'mi', 'MILO', 'milo a', ' milo ', 'ais', '(', '(g', '%', '50%', '1.5', '#', '/', '-', '3in1']
  out.push('7', '10', '955', '0', 'sm-1', 'SM-10', '2612', 'é', 'e', 'gardenia roti', '  ', '', 'zzz', 'o', 'a', 'i')
  // the end of a name followed by the start of that item's SKU: two fields, so not a match
  for (const it of items.filter((i) => i.name && i.sku).slice(0, 12))
    out.push(String(it.name).slice(-3) + ' ' + String(it.sku).slice(0, 3))
  while (out.length < 200) {
    const it = items[Math.floor(rnd() * items.length)]
    const from = String(rnd() < 0.5 ? (it.name ?? '') : rnd() < 0.5 ? (it.barcode ?? '') : (it.sku ?? ''))
    const a = Math.floor(rnd() * from.length)
    let q = from.slice(a, a + 1 + Math.floor(rnd() * 5))
    const letters = rnd()
    if (letters < 0.3) q = q.toUpperCase()
    else if (letters < 0.6) q = q.toLowerCase()
    if (rnd() < 0.2) q = ' ' + q + ' '
    out.push(q)
  }
  return out
}

test('smart search finds all the plain way finds, and for one plain word the same in the same order', () => {
  const rnd = rng(12)
  const items = searchShop(rnd)
  // left out of the order check, where it differs on purpose: É (found by typing E now), a size such as 1.5L (it
  // does not begin with 5 any more) and a name that is the number 0
  const plainNames = items.filter((i) => i.name !== 0 && !/[^ -~]|\d\.\d/.test(i.name || ''))
  let found = 0,
    compared = 0
  for (const q of [...QUERIES(rnd, items), null, undefined, 0, 955]) {
    const quick = new Set(searchItems(items, q))
    for (const i of plainSearch(items, q)) assert.ok(quick.has(i), `"${q}" ${i.name}`)
    found += quick.size
    if (!/^[a-z0-9]+$/i.test(String(q ?? '').trim())) continue
    compared++
    for (const limit of [undefined, 8, 1])
      same(searchItems(plainNames, q, limit), plainSearch(plainNames, q, limit), `"${q}" limit ${limit}`)
  }
  assert.ok(found > 2000 && compared > 50, `only ${found} results, ${compared} words compared`)
  // the same ranking is used by lists that show everything until something is typed
  for (const q of ['', 'mi', 'AIS', '(', '7'])
    same(bestFirst(items.slice(0, 150), q), items.slice(0, 150).sort(plainOrder(q)), `best first "${q}"`)
  for (const i of [...items.slice(0, 60), null, undefined])
    for (const q of ['mi', 'MILO ', '955', '0', '', null, undefined, 0, '%'])
      assert.equal(matchesText(i, q), plainMatches(i, q), `${i?.id} "${q}"`)
})

test('what a search reads from an item is worked out once, not at every letter typed', () => {
  let reads = 0
  const items = ['MILO', 'ICE MILO', 'ROTI', 'MILO AIS'].map((n, k) => {
    const it = { id: 'i' + k, sku: 'S' + k }
    Object.defineProperty(it, 'name', {
      enumerable: true,
      get() {
        reads++
        return n
      },
    })
    return it
  })
  assert.deepEqual(
    searchItems(items, 'mi').map((i) => i.id),
    ['i0', 'i3', 'i1'],
  )
  const first = reads
  assert.ok(first > 0 && first <= 2 * items.length, `${first} reads of 4 names`)
  searchItems(items, 'milo a')
  searchItems(items, 'r')
  assert.equal(reads, first, 'names were read again for the next letters')
})

test('the sizes of an item are found without reading the whole list for each item', () => {
  const rnd = rng(3)
  let db = shop(rnd, 60)
  for (let k = 0; k < 80; k++) db = step(db, rnd)
  const sizes = variantsOf(db.items)
  assert.ok(db.items.some((i) => i.parentId))
  for (const p of db.items)
    assert.deepEqual(
      sizes.get(p.id) || [],
      db.items.filter((i) => i.parentId === p.id),
    )
  assert.equal(variantsOf(db.items), sizes)
})
