// How many of an item a shop has. Stock is kept per shop on the item (stockBy).
import { ALL } from '../core/shops'
import { r2 } from '../core/format'

// An item with sharedStock has ONE combined stock for all shops: every shop sees the same number, a sale or a delivery
// at any shop changes it. The per-shop numbers in stockBy still record where each movement happened.
export function stockOf(item, storeId) {
  if (!item) return 0
  const by = item.stockBy || {}
  if (!storeId || storeId === ALL || item.sharedStock)
    return r2(Object.values(by).reduce((a, v) => a + (Number(v) || 0), 0))
  return Number(by[storeId]) || 0
}

export function addStock(item, storeId, delta) {
  item.stockBy = item.stockBy || {}
  item.stockBy[storeId] = r2((Number(item.stockBy[storeId]) || 0) + delta)
}

export function setStock(item, storeId, qty) {
  item.stockBy = item.stockBy || {}
  // combined stock: make the TOTAL equal qty by adjusting this shop's part
  if (item.sharedStock) {
    const others = Object.entries(item.stockBy).reduce((a, [k, v]) => (k === storeId ? a : a + (Number(v) || 0)), 0)
    item.stockBy[storeId] = r2(qty - others)
    return
  }
  item.stockBy[storeId] = r2(qty)
}

// Variants that share ONE stock (the item says sharedVariants, each variant says stockFrom): the item holds the number
// and a sale, return or delivery of any variant is written on the item. holdsStock = "this record keeps a number".
export const holdsStock = (i) => !!i.trackStock && !i.stockFrom && (!i.hasVariants || !!i.sharedVariants)
export const holderOf = (items, it) => (it?.stockFrom ? items.find((x) => x.id === it.stockFrom) || it : it)
