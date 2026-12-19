// Every list people pick from or read is shown A–Z (numbers in names counted as numbers: 2 before 10).
// The data itself keeps its order; screens get a sorted view of it, so nothing is rewritten or re-synced.
// Not sorted: shops (the owner's order; screens use the first one as the default), roles (Owner → Cashier),
// shelves (arranged by the owner), and the sizes of a variant item (S, M, L stay as entered).
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
export const byName = (a, b) => collator.compare(String(a?.name ?? '').trim(), String(b?.name ?? '').trim())
const LISTS = ['categories', 'customers', 'suppliers', 'discounts', 'taxes', 'employees', 'promotions']
const cache = new WeakMap()
const sortList = (list, fn) => {
  if (!Array.isArray(list)) return list
  let s = cache.get(list)
  if (!s) {
    s = fn(list)
    cache.set(list, s)
  }
  return s
}
// items: A–Z by name; a variant stays with its siblings in the order it was entered
function sortItems(items) {
  const name = new Map(items.map((i) => [i.id, i.name]))
  const key = items.map((i, k) => ({
    i,
    k,
    n: i.parentId ? (name.get(i.parentId) ?? i.name) : i.name,
    child: i.parentId ? 1 : 0,
  }))
  key.sort(
    (a, b) => collator.compare(String(a.n ?? '').trim(), String(b.n ?? '').trim()) || a.child - b.child || a.k - b.k,
  )
  return key.map((x) => x.i)
}
const viewCache = new WeakMap()
export function sortedView(db) {
  if (!db || typeof db !== 'object') return db
  if (viewCache.has(db)) return viewCache.get(db)
  const v = { ...db, items: sortList(db.items, sortItems) }
  for (const k of LISTS) v[k] = sortList(db[k], (l) => [...l].sort(byName))
  if (db.settings?.priceLevels)
    v.settings = sortList(db.settings, (s) => ({ ...s, priceLevels: [...s.priceLevels].sort(byName) }))
  viewCache.set(db, v)
  return v
}
// search results: names that start with what was typed first, then names with a word that starts
// with it, then the rest — each group A–Z (the list is already A–Z and the sort keeps that order)
export const matchOrder = (q) => {
  const t = String(q || '')
    .trim()
    .toLowerCase()
  const rank = (x) => {
    const n = String(x?.name || '').toLowerCase()
    return !t ? 0 : n.startsWith(t) ? 0 : n.split(/[^a-z0-9]+/).some((w) => w.startsWith(t)) ? 1 : 2
  }
  return (a, b) => rank(a) - rank(b)
}
