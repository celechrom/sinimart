// Finding items and what they sell for. Every scan, search box and shop price goes through here,
// so an extra barcode or a carton barcode works the same way everywhere.
import { isDraft } from 'immer'
import { ofList, groupBy } from '../core/lookup'
import { ALL } from '../core/shops'
import { stockOf, holderOf } from '../stock/levels'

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

// What a code scanned or typed at the till is, in the order it is looked for:
//   { item, pack }      a carton's or pack's barcode
//   { item, kg }        a scale label: 2 + the item's 5-digit number + the weight in grams + a check digit
//   { item }            a barcode or SKU of the item (also a scale label that says 0 g)
//   { customer }        a member card, or a phone number of 9 digits or more however it is written
//   null                nothing known
export function readCode(code, items, customers) {
  const c = code.trim()
  const hit = findCode(items, c)
  if (hit?.unit) return { item: hit.item, pack: hit.unit }
  let it = hit?.item
  if (!it && /^2\d{12}$/.test(c)) {
    const plu = c.slice(1, 6)
    const w = Number(c.slice(7, 12)) / 1000
    it = items.find((i) => i.barcode && i.barcode.startsWith('2' + plu))
    if (it && w > 0) return { item: it, kg: w }
  }
  if (it) return { item: it }
  const dg = c.replace(/\D/g, '')
  const customer = customers.find(
    (x) =>
      (x.code && x.code === c) ||
      (dg.length >= 9 && (x.phone || '').replace(/\D/g, '').replace(/^6?0/, '') === dg.replace(/^6?0/, '')),
  )
  return customer ? { customer } : null
}

// What a search reads from an item, worked out the first time the item is searched and kept with it (an item is
// never changed in place): every letter typed used to lower-case 5,400 names and split them into words again.
const searchText = new WeakMap()
function textOf(item) {
  let p = searchText.get(item)
  if (!p) {
    const name = String(item?.name || '').toLowerCase()
    p = {
      // the name, the SKU and every barcode, in small letters
      fields: [item?.name, item?.sku, ...allCodes(item)].filter((f) => f != null).map((f) => String(f).toLowerCase()),
      name,
      words: name.split(/[^a-z0-9]+/),
    }
    if (item && typeof item === 'object') searchText.set(item, p)
  }
  return p
}
// search boxes look through the name, the SKU and every barcode
export function matchesText(item, q) {
  const t = String(q ?? '')
    .trim()
    .toLowerCase()
  if (!t) return true
  return textOf(item).fields.some((f) => f.includes(t))
}
// best first: names that start with what was typed, then names with a word that starts with it, then the rest.
// Each group keeps the order of the list (which is already A–Z).
export function bestFirst(list, q) {
  const t = String(q || '')
    .trim()
    .toLowerCase()
  if (!t) return list
  const groups = [[], [], []]
  for (const x of list) {
    const p = textOf(x)
    groups[p.name.startsWith(t) ? 0 : p.words.some((w) => w.startsWith(t)) ? 1 : 2].push(x)
  }
  return groups.flat()
}
// the items that match, best first
export function searchItems(items, q, limit = Infinity) {
  const t = String(q || '').trim()
  return t
    ? bestFirst(
        items.filter((i) => matchesText(i, t)),
        t,
      ).slice(0, limit)
    : []
}
// the sizes of each variant item: variantsOf(items).get(parent.id) → its sizes in list order (undefined when none)
export const variantsOf = (items) => groupBy(items, 'parentId')

// the price at one shop: its own price when it has one, else the item's price
export function priceOf(item, storeId) {
  if (!item) return null
  const o = item.priceBy?.[storeId]
  return o !== undefined && o !== null && o !== '' ? Number(o) : item.price
}
// The price the stock of an item is sold at in a shop (stock value). An item whose variants share its stock has no
// price of its own: its stock is valued at its cheapest variant's price there, never higher than it can sell for.
export function stockPriceOf(items, item, storeId) {
  if (!item?.sharedVariants) return priceOf(item, storeId)
  const prices = (groupBy(items, 'stockFrom').get(item.id) || [])
    .map((v) => Number(priceOf(v, storeId)))
    .filter((n) => Number.isFinite(n))
  return prices.length ? Math.min(...prices) : item.price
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
// An item that has not changed keeps the view it had (so a sale redraws the items sold, not all 5,400), and the
// same item list gives the same list of views.
function makeView(i, storeId, held = i) {
  // packs (e.g. BUNGKUS, PKT) can have their own price per shop too
  const units =
    storeId === ALL || !i.units?.some((u) => u.priceBy?.[storeId] != null)
      ? i.units
      : i.units.map((u) => (u.priceBy?.[storeId] != null ? { ...u, price: u.priceBy[storeId] } : u))
  return {
    ...i,
    stock: stockOf(held, storeId),
    price: storeId === ALL ? i.price : priceOf(i, storeId),
    ...(i.units ? { units } : {}),
  }
}
const views = new WeakMap() // item → { shop: the item as that shop sees it }
function viewOf(i, storeId) {
  let v = views.get(i)
  if (!v) views.set(i, (v = {}))
  // frozen: a screen that wrote to it would change what every other screen shows
  return (v[storeId] ??= Object.freeze(makeView(i, storeId)))
}
export const viewItems = (db, storeId) =>
  ofList(db.items, 'as seen at ' + storeId, (l) =>
    // (inside a change the items are stand-ins that are being written to: nothing is kept for those)
    // (a variant of a shared stock shows the item's number, which changes without the variant changing: no kept view)
    l.map((i) =>
      i.stockFrom ? makeView(i, storeId, holderOf(l, i)) : isDraft(i) ? makeView(i, storeId) : viewOf(i, storeId),
    ),
  )
