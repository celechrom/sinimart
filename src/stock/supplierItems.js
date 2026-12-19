// Which items each supplier sells, and what we paid each supplier for them.
// An item has one main supplier (item.supplierId) and any number of other suppliers (item.supplierIds),
// e.g. 7-UP bought from Aeon, Lotus and Etika. Every purchase is kept in the price history with the supplier
// (field 'buy'), so "2.79 then 2.81" shows which supplier each price came from.
import { uid } from '../core/format'
import { normText } from './ocr/parse'

// Suppliers of an item (a variant also counts its parent's suppliers, because they are set on the parent)
export function supplierIdsOf(db, it) {
  if (!it) return []
  const p = it.parentId ? (db.items || []).find((x) => x.id === it.parentId) : null
  return [
    ...new Set([it.supplierId, ...(it.supplierIds || []), p?.supplierId, ...(p?.supplierIds || [])].filter(Boolean)),
  ]
}
// Items that can be ordered from this supplier (variants of a product are listed one by one)
export const itemsOfSupplier = (db, spId) =>
  (db.items || []).filter((i) => !i.hasVariants && supplierIdsOf(db, i).includes(spId))
export const supplierByName = (db, name) => {
  const n = normText(name)
  return n ? (db.suppliers || []).find((s) => normText(s.name) === n) || null : null
}

// Add / take away a supplier on an item (the main supplier is cleared when it is the one taken away)
export function tagSupplier(it, spId) {
  if (!it || !spId || it.supplierId === spId || (it.supplierIds || []).includes(spId)) return false
  it.supplierIds = [...(it.supplierIds || []), spId]
  return true
}
export function untagSupplier(it, spId) {
  if (!it) return
  if (it.supplierId === spId) it.supplierId = null
  it.supplierIds = (it.supplierIds || []).filter((x) => x !== spId)
}

// Purchase prices (price per single piece, as the stock is counted)
const c4 = (n) => Math.round(Number(n) * 10000) / 10000
export function recordPurchase(d, { itemId, supplier, unitCost, qty, source, by, storeId }) {
  const cost = Number(unitCost)
  if (!itemId || !(cost > 0)) return null
  const name = String(supplier || '').trim()
  const sp = supplierByName(d, name)
  d.priceHistory = d.priceHistory || []
  const row = {
    id: uid('ph_'),
    at: Date.now(),
    itemId,
    field: 'buy',
    old: null,
    value: c4(cost),
    qty: qty > 0 ? Number(qty) : null,
    supplier: sp?.name || name,
    supplierId: sp?.id || null,
    by: by || null,
    source: source || '',
    storeId: storeId || null,
  }
  d.priceHistory.push(row)
  // buying it from a supplier means it can be bought there
  if (sp)
    tagSupplier(
      d.items.find((i) => i.id === itemId),
      sp.id,
    )
  return row
}
const sameSupplier = (h, sp) =>
  (sp.id && h.supplierId === sp.id) || (!!h.supplier && normText(h.supplier) === normText(sp.name))
// All purchases of an item, newest first
export const buyHistory = (db, itemId) =>
  (db.priceHistory || [])
    .map((h, i) => [h, i])
    .filter(([h]) => h.itemId === itemId && h.field === 'buy')
    .sort((a, b) => b[0].at - a[0].at || b[1] - a[1])
    .map(([h]) => h)
// Last price paid to each supplier of an item: [{ id, name, last: purchase | null }]
export function pricesBySupplier(db, it) {
  const log = buyHistory(db, it.id)
  const rows = supplierIdsOf(db, it)
    .map((id) => (db.suppliers || []).find((s) => s.id === id))
    .filter(Boolean)
  for (const h of log)
    if (!rows.some((sp) => sameSupplier(h, sp)))
      rows.push({ id: h.supplierId || null, name: h.supplier || 'Unknown supplier' })
  return rows.map((sp) => ({ id: sp.id, name: sp.name, last: log.find((h) => sameSupplier(h, sp)) || null }))
}
// Last price paid to one supplier (by name, as the order and invoice screens know it)
export function lastBuyFrom(db, itemId, supplierName) {
  const sp = supplierByName(db, supplierName)
  const log = buyHistory(db, itemId)
  return (
    (sp ? log.find((h) => sameSupplier(h, sp)) : log.find((h) => normText(h.supplier) === normText(supplierName))) ||
    null
  )
}
