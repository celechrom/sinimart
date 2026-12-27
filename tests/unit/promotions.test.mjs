// Promotions: what a tile shows as its promotion price and what comes off a ticket must be exactly what the plain
// way gives (the plain way read the whole item list again for every tile, every price tag and every ticket total).
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)

const { applyPromos, promoPriceFor, activePromos } = await import('../../src/sales/promotions.js')
const { r2 } = await import('../../src/core/format.js')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

// ── the plain way, as it was: a table of every item by id, made at each call ──
function plainEligible(p, item, items) {
  if (!item) return false
  const parent = item.parentId ? items[item.parentId] : null
  if (p.itemIds?.includes(item.id) || (parent && p.itemIds?.includes(parent.id))) return true
  const cat = (parent || item).categoryId
  return !!(cat && p.categoryIds?.includes(cat))
}
function plainApply(lines, db, ctx) {
  const promos = activePromos(db, ctx)
  const res = lines.map(() => ({ amount: 0, promo: null }))
  if (!promos.length) return { perLine: res, used: [] }
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  lines.forEach((l, k) => {
    if (l.noPromo) return
    const it = items[l.itemId]
    const gross = l.price * l.qty
    for (const p of promos) {
      if (p.type === 'multibuy' || !plainEligible(p, it, items)) continue
      let d = 0
      if (p.type === 'percent') d = (gross * (Number(p.percent) || 0)) / 100
      else if (p.type === 'price' && (l.unitQty || 1) === 1 && Number(p.price) < l.price)
        d = (l.price - Number(p.price)) * l.qty
      if (d > res[k].amount) res[k] = { amount: d, promo: p }
    }
  })
  for (const p of promos.filter((x) => x.type === 'multibuy')) {
    const n = Math.max(1, Math.floor(Number(p.qty) || 0)),
      X = Number(p.price) || 0
    const units = []
    lines.forEach((l, k) => {
      if (!l.noPromo && !res[k].promo && (l.unitQty || 1) === 1 && plainEligible(p, items[l.itemId], items))
        for (let i = 0; i < Math.floor(l.qty); i++) units.push({ k, price: l.price })
    })
    const sets = Math.floor(units.length / n)
    if (!sets) continue
    const used = units.slice(0, sets * n)
    const full = used.reduce((a, u) => a + u.price, 0)
    const disc = full - sets * X
    if (disc <= 0) continue
    for (const u of used) {
      res[u.k].amount += disc * (u.price / full)
      res[u.k].promo = p
    }
  }
  const usedMap = {}
  res.forEach((r) => {
    if (r.promo && r.amount > 0) {
      usedMap[r.promo.id] ??= { id: r.promo.id, name: r.promo.name, amount: 0 }
      usedMap[r.promo.id].amount += r.amount
    }
  })
  return {
    perLine: res.map((r) => ({ amount: r2(r.amount), promo: r.promo ? { id: r.promo.id, name: r.promo.name } : null })),
    used: Object.values(usedMap).map((u) => ({ ...u, amount: r2(u.amount) })),
  }
}
function plainPrice(db, item, storeId, price) {
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  let best = null
  for (const p of activePromos(db, { storeId, member: false })) {
    if (!plainEligible(p, item, items)) continue
    if (p.type === 'price' && Number(p.price) < price) best = { label: p.name, price: Number(p.price) }
    if (p.type === 'percent') {
      const v = r2(price * (1 - p.percent / 100))
      if (!best || v < best.price) best = { label: p.name, price: v }
    }
    if (p.type === 'multibuy')
      best = best || { label: `${p.qty} FOR RM${Number(p.price).toFixed(2).replace(/\.00$/, '')}`, multi: true }
  }
  return best
}

// a shop with categories, items with sizes, and promotions of every kind; a few ids are numbers, and one id is
// used twice (the table by id kept the last of them, and found 7 and '7' alike)
function shop(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const some = (a, p) => a.filter(() => rnd() < p)
  const cats = ['c1', 'c2', 'c3', 'c4']
  const items = []
  for (let k = 0; k < 40; k++) {
    const id = k % 13 === 5 ? k : 'i' + k
    items.push({
      id,
      name: 'ITEM ' + k,
      price: 1 + Math.floor(rnd() * 40) / 2,
      categoryId: rnd() < 0.8 ? pick(cats) : undefined,
    })
    if (rnd() < 0.2)
      for (const size of ['S', 'L'])
        items.push({
          id: 'i' + k + size,
          name: 'ITEM ' + k,
          variantName: size,
          parentId: rnd() < 0.5 ? id : String(id),
          price: 2 + k,
        })
  }
  items.push({ ...items[3], name: 'SAME ID AGAIN', categoryId: 'c4' })
  const ids = items.map((i) => i.id)
  const today = new Date()
  const day = (n) => {
    const d = new Date(today)
    d.setDate(d.getDate() + n)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  const promotions = []
  for (let k = 0; k < 7; k++)
    promotions.push({
      id: 'p' + k,
      name: 'PROMO ' + k,
      type: pick(['multibuy', 'price', 'percent']),
      itemIds: rnd() < 0.7 ? some(ids, 0.15) : undefined,
      categoryIds: rnd() < 0.6 ? some(cats, 0.4) : [],
      qty: pick([2, 3, '2', 0]),
      price: pick([1, 2.5, 5, '3']),
      percent: pick([5, 10, 50, '20']),
      ...(rnd() < 0.2 ? { start: day(pick([-3, 2])) } : {}),
      ...(rnd() < 0.2 ? { end: day(pick([-1, 4])) } : {}),
      ...(rnd() < 0.2 ? { days: some([0, 1, 2, 3, 4, 5, 6], 0.7) } : {}),
      ...(rnd() < 0.3 ? { storeIds: some(['st_1', 'st_2'], 0.6) } : {}),
      ...(rnd() < 0.2 ? { memberOnly: true } : {}),
      ...(rnd() < 0.15 ? { active: false } : {}),
    })
  return { items, promotions }
}
const ticket = (db, rnd) =>
  Array.from({ length: 1 + Math.floor(rnd() * 7) }, () => {
    const it = db.items[Math.floor(rnd() * db.items.length)]
    return {
      itemId: rnd() < 0.05 ? 'gone' : rnd() < 0.1 ? String(it.id) : it.id,
      price: it.price,
      qty: [1, 2, 3, 5, 0.5, -1][Math.floor(rnd() * 6)],
      ...(rnd() < 0.15 ? { unitQty: 12 } : {}),
      ...(rnd() < 0.1 ? { noPromo: true } : {}),
    }
  })

test('what promotions take off a ticket, and the promotion price of an item, are what the plain way gives', () => {
  const rnd = rng(1912)
  let off = 0,
    priced = 0
  for (let round = 0; round < 400; round++) {
    const db = shop(rnd)
    for (let t = 0; t < 6; t++) {
      const lines = ticket(db, rnd)
      const ctx = { storeId: rnd() < 0.5 ? 'st_1' : 'st_3', member: rnd() < 0.5 }
      const got = applyPromos(lines, db, ctx)
      assert.deepEqual(got, plainApply(lines, db, ctx), `round ${round}, ticket ${t}`)
      off += got.used.length
    }
    for (const storeId of ['st_1', 'st_2'])
      for (const it of db.items) {
        const got = promoPriceFor(db, it, storeId, it.price)
        assert.deepEqual(got, plainPrice(db, it, storeId, it.price), `round ${round}, item ${it.id}`)
        if (got) priced++
      }
  }
  assert.ok(off > 500 && priced > 5000, `too little was on promotion to prove much (${off} tickets, ${priced} prices)`)
})

test('inside a change, promotions read the items as they are at that moment', () => {
  const db = shop(rng(5))
  db.promotions = [{ id: 'p', name: 'TEN OFF', type: 'percent', percent: 10, itemIds: ['new'] }]
  promoPriceFor(db, db.items[0], 'st_1', 5) // the table of this item list is kept now
  produce(db, (d) => {
    d.items.push({ id: 'kid', name: 'KID', parentId: 'new', price: 4 }, { id: 'new', name: 'NEW', price: 4 })
    assert.deepEqual(promoPriceFor(d, d.items.at(-2), 'st_1', 4), { label: 'TEN OFF', price: 3.6 })
    assert.equal(applyPromos([{ itemId: 'kid', price: 4, qty: 1 }], d, { storeId: 'st_1' }).perLine[0].amount, 0.4)
  })
  assert.equal(promoPriceFor(db, { id: 'kid', parentId: 'new', price: 4 }, 'st_1', 4), null)
})

test('the table of items by id is made once for an item list, not for every tile, tag and total', () => {
  let walks = 0
  class Counted extends Array {
    map(...a) {
      walks++
      return super.map(...a)
    }
    [Symbol.iterator]() {
      walks++
      return super[Symbol.iterator]()
    }
  }
  const made = shop(rng(9))
  const db = { ...made, items: Counted.from(made.items) }
  db.promotions = [{ id: 'p', name: 'TEN OFF', type: 'percent', percent: 10, categoryIds: ['c1', 'c2'] }]
  walks = 0
  for (const it of db.items) promoPriceFor(db, it, 'st_1', it.price) // (this loop is one walk itself)
  for (let k = 0; k < 50; k++) applyPromos([{ itemId: db.items[k % 9].id, price: 3, qty: 2 }], db, { storeId: 'st_1' })
  assert.ok(walks <= 3, `the item list was read ${walks} times for ${db.items.length} prices and 50 totals`)
})
