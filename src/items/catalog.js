// Finding items and what they sell for. Every scan, search box and shop price goes through here,
// so an extra barcode or a carton barcode works the same way everywhere.
import { matchOrder } from '../core/sorted'
import { ALL } from '../core/shops'
import { stockOf } from '../stock/levels'

// the item's own barcodes: the main one and extra ones (same product, another supplier or packaging)
export const codesOf = (item) => [item?.barcode, ...(item?.barcodes || [])].filter(Boolean)
// the same, plus the barcodes of its cartons and packs
export const allCodes = (item) => [...codesOf(item), ...(item?.units || []).map((u) => u.barcode).filter(Boolean)]

// a scanned code: { item, unit } — unit is the carton / pack when its barcode was scanned, else null
export function findBarcode(items, code) {
  const c = String(code || '').trim()
  if (!c) return null
  for (const it of items) {
    if (codesOf(it).includes(c)) return { item: it, unit: null }
    for (const u of it.units || []) if (u.barcode && u.barcode === c) return { item: it, unit: u }
  }
  return null
}
// a scanned or typed code: any barcode first, then the SKU
export function findCode(items, code) {
  const hit = findBarcode(items, code)
  if (hit) return hit
  const lc = String(code || '')
    .trim()
    .toLowerCase()
  if (!lc) return null
  const bySku = items.find((i) => i.sku && String(i.sku).toLowerCase() === lc)
  return bySku ? { item: bySku, unit: null } : null
}

// search boxes look through the name, the SKU and every barcode
export function matchesText(item, q) {
  const t = String(q ?? '')
    .trim()
    .toLowerCase()
  if (!t) return true
  return [item?.name, item?.sku, ...allCodes(item)].some((f) => f != null && String(f).toLowerCase().includes(t))
}
// the items that match, best first (names starting with the words typed come first)
export function searchItems(items, q, limit = Infinity) {
  const t = String(q || '').trim()
  return t
    ? items
        .filter((i) => matchesText(i, t))
        .sort(matchOrder(t))
        .slice(0, limit)
    : []
}

// the price at one shop: its own price when it has one, else the item's price
export function priceOf(item, storeId) {
  if (!item) return null
  const o = item.priceBy?.[storeId]
  return o !== undefined && o !== null && o !== '' ? Number(o) : item.price
}
// a price list such as WHOLESALE: null when the item has no price on it
export function levelPrice(item, levelId) {
  if (!levelId || !item) return null
  const v = item.levelPrices?.[levelId]
  return v === undefined || v === null || v === '' ? null : Number(v)
}

export const parseCodes = (text) => [
  ...new Set(
    String(text || '')
      .split(/[\s,;|]+/)
      .map((x) => x.trim())
      .filter(Boolean),
  ),
]
// Price levels (e.g. WHOLESALE): customers or a ticket can use their own price list
export const levelsOf = (db) => db.settings.priceLevels || []

// Items as one shop sees them: stock + price resolved for that shop.
// Read-only view for display/selling; write stock through addStock().
export function viewItems(db, storeId) {
  // packs (e.g. BUNGKUS, PKT) can have their own price per shop too
  const unitsFor = (i) =>
    storeId === ALL || !i.units?.some((u) => u.priceBy?.[storeId] != null)
      ? i.units
      : i.units.map((u) => (u.priceBy?.[storeId] != null ? { ...u, price: u.priceBy[storeId] } : u))
  return db.items.map((i) => ({
    ...i,
    stock: stockOf(i, storeId),
    price: storeId === ALL ? i.price : priceOf(i, storeId),
    ...(i.units ? { units: unitsFor(i) } : {}),
  }))
}
