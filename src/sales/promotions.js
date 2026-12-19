// Promotions: when they run, which items they cover, and what they take off a ticket.
import { isoDay, r2 } from '../core/format'

// { id, name, type: 'multibuy'|'price'|'percent', itemIds, categoryIds, qty, price, percent,
//   start, end (YYYY-MM-DD), days [0-6], storeIds, memberOnly, active }
export function promoState(p, now = new Date()) {
  if (p.active === false) return 'off'
  const today = isoDay(now)
  if (p.start && today < p.start) return 'scheduled'
  if (p.end && today > p.end) return 'ended'
  if (p.days?.length && !p.days.includes(now.getDay())) return 'not today'
  return 'active'
}
export function activePromos(db, { storeId, member, now = new Date() } = {}) {
  return (db.promotions || []).filter(
    (p) =>
      promoState(p, now) === 'active' &&
      (!p.storeIds?.length || p.storeIds.includes(storeId)) &&
      (!p.memberOnly || member),
  )
}
function eligible(p, item, items) {
  if (!item) return false
  const parent = item.parentId ? items[item.parentId] : null
  if (p.itemIds?.includes(item.id) || (parent && p.itemIds?.includes(parent.id))) return true
  const cat = (parent || item).categoryId
  return !!(cat && p.categoryIds?.includes(cat))
}
// Returns per-line promo discount + the promotions used
export function applyPromos(lines, db, ctx) {
  const promos = activePromos(db, ctx)
  const res = lines.map(() => ({ amount: 0, promo: null }))
  if (!promos.length) return { perLine: res, used: [] }
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  // 1) promo price / percent — best one per line
  lines.forEach((l, k) => {
    if (l.noPromo) return
    const it = items[l.itemId]
    const gross = l.price * l.qty
    for (const p of promos) {
      if (p.type === 'multibuy' || !eligible(p, it, items)) continue
      let d = 0
      if (p.type === 'percent') d = (gross * (Number(p.percent) || 0)) / 100
      else if (p.type === 'price' && (l.unitQty || 1) === 1 && Number(p.price) < l.price)
        d = (l.price - Number(p.price)) * l.qty
      if (d > res[k].amount) res[k] = { amount: d, promo: p }
    }
  })
  // 2) multi-buy (e.g. 2 FOR RM5), on piece lines without another promo; items can be mixed
  for (const p of promos.filter((x) => x.type === 'multibuy')) {
    const n = Math.max(1, Math.floor(Number(p.qty) || 0)),
      X = Number(p.price) || 0
    const units = []
    lines.forEach((l, k) => {
      if (!l.noPromo && !res[k].promo && (l.unitQty || 1) === 1 && eligible(p, items[l.itemId], items))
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
export function promoPriceFor(db, item, storeId, price) {
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  let best = null
  for (const p of activePromos(db, { storeId, member: false })) {
    if (!eligible(p, item, items)) continue
    if (p.type === 'price' && Number(p.price) < price) best = { label: p.name, price: Number(p.price) }
    if (p.type === 'percent') {
      const v = r2(price * (1 - p.percent / 100))
      if (!best || v < best.price) best = { label: p.name, price: v }
    }
    if (p.type === 'multibuy') best = best || { label: `${p.qty} FOR RM${Number(p.price).toFixed(2)}`, multi: true }
  }
  return best
}
