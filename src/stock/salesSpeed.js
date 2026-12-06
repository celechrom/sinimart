// How fast an item sells, and how many days its stock lasts.
import { r2 } from '../core/format'

// ----- sales speed (from the stock history, so bundles count too) -----
export function soldQty(db, itemId, storeId, days) {
  const since = Date.now() - days * 86400000
  let q = 0
  for (const m of db.stockMoves) {
    if (m.itemId !== itemId || m.date < since) continue
    if (storeId && storeId !== 'all' && m.storeId !== storeId) continue
    if (/^Sale|^Refund|^Exchange return/.test(m.reason || '')) q -= m.qty
  }
  return r2(Math.max(0, q))
}
export function lastSold(db, itemId, storeId) {
  let t = 0
  for (const m of db.stockMoves) if (m.itemId === itemId && m.qty < 0 && /^Sale/.test(m.reason || '') && (!storeId || storeId === 'all' || m.storeId === storeId) && m.date > t) t = m.date
  return t || null
}
// days of stock left at the current selling speed (null = not selling)
export function daysLeft(stock, sold, days) {
  const perDay = sold / days
  if (perDay <= 0) return null
  return Math.max(0, Math.round(stock / perDay))
}
