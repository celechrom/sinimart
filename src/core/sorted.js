// Every list people pick from or read is shown A–Z (numbers in names counted as numbers: 2 before 10).
// The data itself keeps its order; screens get a sorted view of it, so nothing is rewritten or re-synced.
// Not sorted: shops (the owner's order; screens use the first one as the default), roles (Owner → Cashier),
// shelves (arranged by the owner), and the sizes of a variant item (S, M, L stay as entered).
import { ofList } from './lookup'

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export const byName = (a, b) => collator.compare(String(a?.name ?? '').trim(), String(b?.name ?? '').trim())
const LISTS = ['categories', 'customers', 'suppliers', 'discounts', 'taxes', 'employees', 'promotions']
// (a list is put in order once and that order kept for as long as the list is in use)
const sortList = (list, fn) => (Array.isArray(list) ? ofList(list, 'A–Z', fn) : list)
// items: A–Z by name; a variant stays with its siblings in the order it was entered
// → the places of the list in that order
function orderOf(items) {
  const name = new Map(items.map((i) => [i.id, i.name]))
  const key = items.map((i, k) => ({
    k,
    n: i.parentId ? (name.get(i.parentId) ?? i.name) : i.name,
    child: i.parentId ? 1 : 0,
  }))
  key.sort(
    (a, b) => collator.compare(String(a.n ?? '').trim(), String(b.n ?? '').trim()) || a.child - b.child || a.k - b.k,
  )
  return key.map((x) => x.k)
}
// A sale or a delivery makes a new item list in which every record still has the id, the name and the parent it
// had, in the same place. The order is then the one worked out last time: it is used again, not worked out again
// (comparing 5,400 names at every sale is what the till waited for).
let lastItems = null // { list, order } of the item list put in order last
const sameOrder = (a, b) =>
  a.length === b.length &&
  a.every((x, k) => x === b[k] || (x.id === b[k].id && x.name === b[k].name && x.parentId === b[k].parentId))
function sortItems(items) {
  const order = lastItems && sameOrder(lastItems.list, items) ? lastItems.order : orderOf(items)
  lastItems = { list: items, order }
  return order.map((k) => items[k])
}
// the settings with their price levels A–Z (one view per settings object, so the same settings give the same view)
const settingsViews = new WeakMap()
function settingsView(s) {
  let v = settingsViews.get(s)
  if (!v) settingsViews.set(s, (v = { ...s, priceLevels: [...s.priceLevels].sort(byName) }))
  return v
}
const viewCache = new WeakMap()
const storedData = new WeakMap() // view → the data as kept
// the data as kept (a backup is written from it, in the order the lists are kept); data that is not a view is itself
export const storedOf = (v) => storedData.get(v) || v
export function sortedView(db) {
  if (!db || typeof db !== 'object') return db
  if (viewCache.has(db)) return viewCache.get(db)
  const v = { ...db, items: sortList(db.items, sortItems) }
  for (const k of LISTS) v[k] = sortList(db[k], (l) => [...l].sort(byName))
  if (db.settings?.priceLevels?.length > 1) v.settings = settingsView(db.settings)
  viewCache.set(db, v)
  storedData.set(v, db)
  return v
}
