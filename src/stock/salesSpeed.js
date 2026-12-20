// How fast an item sells, and how many days its stock lasts.
import { r2 } from '../core/format'
import { groupBy } from '../core/lookup'

// Sales speed (from the stock history, so bundles count too). A question about the last N days reads only the moves of
// those days: an item's moves in date order are found by halving (Slow-moving stock asked three questions of each
// item's whole history; AI promo and reorder two).
const SALE = /^Sale|^Refund|^Exchange return/
const kept = new WeakMap() // an item's stock moves (as grouped by item) → the same in date order
// An item's moves come in the order they were made, which is date order: then they are used as they are (only checked
// once). Otherwise, or when one has no date, a copy is put in order.
function salesOf(db, itemId) {
  const moves = groupBy(db.stockMoves, 'itemId').get(itemId)
  if (!moves) return null
  let e = kept.get(moves)
  if (!e) {
    let ok = true
    for (let k = 0; ok && k < moves.length; k++)
      ok = typeof moves[k].date === 'number' && (k === 0 || moves[k].date >= moves[k - 1].date)
    e = ok
      ? { at: moves, undated: [] }
      : {
          at: moves.filter((m) => typeof m.date === 'number').sort((a, b) => a.date - b.date), // (equal dates keep their order)
          undated: moves.filter((m) => typeof m.date !== 'number'), // (always counted, as they always were)
        }
    kept.set(moves, e)
  }
  return e
}
const inShop = (m, storeId) => !storeId || storeId === 'all' || m.storeId === storeId
export function soldQty(db, itemId, storeId, days) {
  const e = salesOf(db, itemId)
  if (!e) return 0
  const since = Date.now() - days * 86400000
  // the first move on or after `since`
  let lo = 0,
    hi = e.at.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (e.at[mid].date < since) lo = mid + 1
    else hi = mid
  }
  let q = 0
  for (const m of e.undated) if (inShop(m, storeId) && SALE.test(m.reason || '')) q -= m.qty
  for (let k = lo; k < e.at.length; k++) {
    const m = e.at[k]
    if (inShop(m, storeId) && SALE.test(m.reason || '')) q -= m.qty
  }
  return r2(Math.max(0, q))
}
export function lastSold(db, itemId, storeId) {
  const e = salesOf(db, itemId)
  // the latest sale is the last one in date order that is a sale (not a refund) in the shop
  if (e)
    for (let k = e.at.length - 1; k >= 0; k--) {
      const m = e.at[k]
      if (m.qty < 0 && m.date > 0 && /^Sale/.test(m.reason || '') && inShop(m, storeId)) return m.date
    }
  return null
}
// days of stock left at the current selling speed (null = not selling)
export function daysLeft(stock, sold, days) {
  const perDay = sold / days
  if (perDay <= 0) return null
  return Math.max(0, Math.round(stock / perDay))
}
