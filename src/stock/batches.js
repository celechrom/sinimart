// Expiry dates: received batches, used first-expiry-first-out.
import { r2, uid } from '../core/format'
import { stockOf } from '../core/model'

// Expiry dates: received batches; what is left is worked out first-expiry-first-out
export function batchesLeft(db, itemId, storeId) {
  const item = db.items.find((i) => i.id === itemId)
  let left = Math.max(0, stockOf(item, storeId))
  const all = (db.batches || [])
    .filter((b) => b.itemId === itemId && b.storeId === storeId)
    .sort((a, b) => (b.expiry > a.expiry ? 1 : -1))
  const out = []
  for (const b of all) {
    if (left <= 0) break
    const q = Math.min(left, b.qty)
    left -= q
    out.push({ ...b, left: r2(q) })
  }
  return out.sort((a, b) => (a.expiry > b.expiry ? 1 : -1))
}
export function addBatch(d, { itemId, storeId, expiry, qty, source }) {
  if (!expiry || !(qty > 0)) return
  d.batches = d.batches || []
  d.batches.push({ id: uid('b_'), itemId, storeId, expiry, qty: r2(qty), receivedAt: Date.now(), source: source || '' })
}
export const daysTo = (iso) => Math.ceil((new Date(iso + 'T23:59:59') - Date.now()) / 86400000)
