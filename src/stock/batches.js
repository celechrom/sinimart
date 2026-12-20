// Expiry dates: received batches, used first-expiry-first-out.
import { r2, uid } from '../core/format'
import { stockOf, holderOf } from './levels'

// Expiry dates: received batches; what is left is worked out first-expiry-first-out
// (variants that share one stock: the batches are the item's, with any saved on a variant before it shared)
export function batchesLeft(db, itemId, storeId) {
  const item = holderOf(
    db.items,
    db.items.find((i) => i.id === itemId),
  )
  const ids = new Set([item?.id ?? itemId])
  if (item?.sharedVariants) for (const i of db.items) if (i.stockFrom === item.id) ids.add(i.id)
  let left = Math.max(0, stockOf(item, storeId))
  const all = (db.batches || [])
    .filter((b) => ids.has(b.itemId) && b.storeId === storeId)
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
  const held = holderOf(
    d.items || [],
    (d.items || []).find((i) => i.id === itemId),
  )
  if (held) itemId = held.id
  d.batches.push({ id: uid('b_'), itemId, storeId, expiry, qty: r2(qty), receivedAt: Date.now(), source: source || '' })
}
export const daysTo = (iso) => Math.ceil((new Date(iso + 'T23:59:59') - Date.now()) / 86400000)
