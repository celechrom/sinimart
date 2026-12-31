// Stock for one sold or returned line, bundles (hampers) and the low-stock level.
import { r2, uid } from '../core/format'
import { addStock, holderOf } from './levels'
import { onTickets, leftOf } from './onTickets'

// An item that arrives in stock (invoice, purchase order, transfer) is for sale again: it comes back on the
// sales screen if it had been hidden as non-moving. A variant brings its parent back too.
export function showForSale(d, it) {
  if (!it) return
  for (const x of [it, it.parentId ? d.items.find((i) => i.id === it.parentId) : null]) {
    if (x && (x.available === false || x.autoHidden)) {
      x.available = true
      delete x.autoHidden
    }
  }
}

// Non-moving items hide themselves: no sale and nothing received in the last 30 days → off the sales screen
// (still found by scanning, and in Back Office). A variant group counts as one product. Items added in the last
// 30 days (addedAt) and bundles are left alone. `autoHidden` marks the ones hidden here, so they can be told apart.
const ACTIVE = /^(Sale|Refund|Exchange|Receive items|Purchase order|Transfer in)/
export function hideNonMoving(d, now = Date.now(), days = 30) {
  const since = now - days * 86400000
  const root = new Map(d.items.map((i) => [i.id, i.parentId || i.id]))
  const live = new Set()
  for (const m of d.stockMoves || [])
    if (m.date >= since && ACTIVE.test(m.reason || '')) live.add(root.get(m.itemId) || m.itemId)
  let n = 0
  for (const i of d.items) {
    const r = i.parentId || i.id
    if (i.available === false || live.has(r) || i.bundle?.length || (i.addedAt && i.addedAt >= since)) continue
    if (
      i.hasVariants &&
      d.items.some((v) => v.parentId === i.id && (live.has(v.id) || (v.addedAt && v.addedAt >= since)))
    )
      continue
    i.available = false
    i.autoHidden = isoDate(now)
    n++
  }
  return n
}
const isoDate = (t) => new Date(t).toISOString().slice(0, 10)

// Bundles / hampers: selling one takes each component out of stock
export const isBundle = (item) => !!item?.bundle?.length
export function bundleAvail(db, item, storeId, held = onTickets(db)) {
  if (!isBundle(item)) return null
  let n = Infinity
  for (const c of item.bundle) {
    const ci = db.items.find((i) => i.id === c.itemId)
    if (!ci || !ci.trackStock) continue
    n = Math.min(n, Math.floor(leftOf(ci, storeId, held) / (Number(c.qty) || 1)))
  }
  return n === Infinity ? null : Math.max(0, n)
}
export function bundleCost(db, item) {
  return r2(
    (item.bundle || []).reduce(
      (a, c) => a + (db.items.find((i) => i.id === c.itemId)?.cost || 0) * (Number(c.qty) || 1),
      0,
    ),
  )
}
export const lineCost = (db, l) => {
  const it = db.items.find((i) => i.id === l.itemId)
  if (!it) return r2(l.cost || 0)
  return r2((isBundle(it) ? bundleCost(db, it) : it.cost || 0) * (l.unitQty || 1))
}
// Stock change for one sold / returned line. qty > 0 sold, qty < 0 returned.
// sign = -1 for a sale (stock goes down by qty), +1 for a refund of qty.
// Returns the ids of items whose stock changed.
export function stockForLine(
  d,
  l,
  storeId,
  { date = Date.now(), note = '', by = null, sign = -1, reason = 'Sale' } = {},
) {
  const it = d.items.find((i) => i.id === l.itemId)
  if (!it) return []
  const base = r2(l.qty * (l.unitQty || 1))
  const out = []
  const move = (item, q, why) => {
    addStock(item, storeId, q)
    d.stockMoves.push({ id: uid('m_'), date, itemId: item.id, storeId, qty: q, reason: why, note, by })
    out.push(item.id)
  }
  const why = sign < 0 && base < 0 ? 'Exchange return' : reason
  if (isBundle(it)) {
    for (const c of it.bundle) {
      const ci = d.items.find((i) => i.id === c.itemId)
      if (ci?.trackStock) move(ci, r2(sign * base * (Number(c.qty) || 1)), why + ' (bundle)')
    }
  } else if (it.trackStock) move(holderOf(d.items, it), r2(sign * base), why)
  return out
}
// Low stock per shop
export const lowLevel = (item, storeId) =>
  (item.lowBy?.[storeId] ?? '') !== '' && item.lowBy?.[storeId] != null
    ? Number(item.lowBy[storeId])
    : Number(item.lowStock) || 0
