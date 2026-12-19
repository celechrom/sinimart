// How fast an item sells, and how many days its stock lasts.
import { r2 } from '../core/format'

// The stock history grouped by item, built once per version of the history.
// Without this every item re-reads the whole history, which is minutes of waiting
// on a shop with a year of sales (items × stock moves).
const grouped = new WeakMap()
const NONE = []
function movesOf(db, itemId) {
  const all = db.stockMoves
  let g = grouped.get(all)
  if (!g || g.n !== all.length) {
    g = { n: all.length, by: new Map() }
    for (const m of all) {
      const l = g.by.get(m.itemId)
      if (l) l.push(m)
      else g.by.set(m.itemId, [m])
    }
    grouped.set(all, g)
  }
  return g.by.get(itemId) || NONE
}

// Sales speed (from the stock history, so bundles count too)
export function soldQty(db, itemId, storeId, days) {
  const since = Date.now() - days * 86400000
  let q = 0
  for (const m of movesOf(db, itemId)) {
    if (m.date < since) continue
    if (storeId && storeId !== 'all' && m.storeId !== storeId) continue
    if (/^Sale|^Refund|^Exchange return/.test(m.reason || '')) q -= m.qty
  }
  return r2(Math.max(0, q))
}
export function lastSold(db, itemId, storeId) {
  let t = 0
  for (const m of movesOf(db, itemId))
    if (
      m.qty < 0 &&
      /^Sale/.test(m.reason || '') &&
      (!storeId || storeId === 'all' || m.storeId === storeId) &&
      m.date > t
    )
      t = m.date
  return t || null
}
// days of stock left at the current selling speed (null = not selling)
export function daysLeft(stock, sold, days) {
  const perDay = sold / days
  if (perDay <= 0) return null
  return Math.max(0, Math.round(stock / perDay))
}
