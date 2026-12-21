// Two items that are the same product, merged. Everything that pointed at the one let go then points at the one kept
// (sales, open tickets, stock history, invoices, orders, transfers, quotations, price history, price tags, promotions,
// bundles, the invoice wording learned), its stock and barcodes go to the one kept, and it is gone. The activity log
// keeps what happened then. Before 21 Dec 2026 an item already sold was kept hidden as "NAME (merged)": its stock
// history stayed with it, so the stock the cloud works out from the history left the kept item short. leftovers()
// finds those, and finishMerges() finishes them.
import { isDraft, current } from 'immer'
import { addStock } from '../stock/levels'

const AS_IT_WAS = new Set(['items', 'activityLog', 'auditLog']) // (items: below; the logs say what happened then)
const plain = (x) => (isDraft(x) ? current(x) : x)
// does it mention one of the ids (a value that is exactly the id, at any depth)
function mentions(x, to) {
  if (typeof x === 'string') return to.has(x)
  if (!x || typeof x !== 'object') return false
  if (Array.isArray(x)) {
    for (const v of x) if (mentions(v, to)) return true
    return false
  }
  for (const k in x) if (mentions(x[k], to)) return true
  return false
}
// the same with each such id swapped (new objects only where something changed)
function swapped(x, to) {
  if (typeof x === 'string') return to.has(x) ? to.get(x) : x
  if (!x || typeof x !== 'object' || !mentions(x, to)) return x
  if (Array.isArray(x)) return x.map((v) => swapped(v, to))
  const out = {}
  for (const k of Object.keys(x)) out[k] = swapped(x[k], to)
  return out
}

// to: Map(id let go → id kept). Every record of the shop's data that mentions one of them is changed to the kept one.
export function repointItems(d, to) {
  for (const k of Object.keys(d)) {
    if (AS_IT_WAS.has(k)) continue
    const v = d[k]
    if (Array.isArray(v)) {
      const base = plain(v)
      for (let i = 0; i < base.length; i++) if (mentions(base[i], to)) v[i] = swapped(base[i], to)
    } else if (v && typeof v === 'object' && mentions(plain(v), to)) d[k] = swapped(plain(v), to)
  }
  const base = plain(d.items)
  for (let i = 0; i < base.length; i++)
    if (!to.has(base[i].id) && mentions(base[i], to)) d.items[i] = swapped(base[i], to)
}
export const repointItem = (d, fromId, toId) => repointItems(d, new Map([[fromId, toId]]))

// pairs: [id let go, id kept]. Returns how many were merged. An item with variants, or a variant, is left as it is.
export function finishMerges(d, pairs) {
  const to = new Map()
  for (const [fromId, keepId] of pairs) {
    const from = d.items.find((i) => i.id === fromId),
      keep = d.items.find((i) => i.id === keepId)
    if (!from || !keep || from === keep || to.has(keepId) || from.hasVariants || from.parentId || keep.parentId)
      continue
    for (const [sid, q] of Object.entries(from.stockBy || {})) if (Number(q)) addStock(keep, sid, Number(q))
    const codes = new Set([keep.barcode, ...(keep.barcodes || [])].filter(Boolean))
    if (!keep.barcode && from.barcode) codes.add((keep.barcode = from.barcode))
    for (const c of [from.barcode, ...(from.barcodes || [])].filter(Boolean))
      if (!codes.has(c)) {
        keep.barcodes = [...(keep.barcodes || []), c]
        codes.add(c)
      }
    to.set(fromId, keepId)
  }
  if (!to.size) return 0
  repointItems(d, to)
  d.items = d.items.filter((i) => !to.has(i.id))
  return to.size
}
export const finishMerge = (d, fromId, keepId) => finishMerges(d, [[fromId, keepId]]) === 1

// merge items that are the same product typed twice (Item check-up): the empty fields of the one kept are filled from
// the others first
export function mergeItems(d, keepId, otherIds, newName) {
  const keep = d.items.find((i) => i.id === keepId)
  if (!keep) return 0
  for (const oid of otherIds) {
    const o = d.items.find((i) => i.id === oid)
    if (!o || o === keep) continue
    for (const k of ['categoryId', 'sku', 'image']) if (!keep[k] && o[k]) keep[k] = o[k]
    if (!Number(keep.cost) && Number(o.cost)) keep.cost = o.cost
    if (!(Number(keep.price) > 0) && Number(o.price) > 0) keep.price = o.price
  }
  const n = finishMerges(
    d,
    otherIds.map((oid) => [oid, keepId]),
  )
  if (newName) keep.name = newName
  return n
}

// items left hidden by a merge before 21 Dec 2026 ("NAME (merged)"; not the ones hidden for no sales)
export const leftovers = (d) =>
  d.items.filter((i) => i.available === false && !i.autoHidden && /\(merged\)\s*$/i.test(i.name || ''))
// the item a leftover went into, when its old barcode (in the activity log) is now on an item shown for sale
export function mergeTarget(d, item) {
  const codes = new Set()
  for (const a of d.activityLog || [])
    if (a.recordId === item.id) for (const c of a.changes || []) if (c.f === 'barcode' && c.from) codes.add(c.from)
  if (!codes.size) return null
  return (
    d.items.find(
      (i) =>
        i.id !== item.id && i.available !== false && [i.barcode, ...(i.barcodes || [])].some((c) => c && codes.has(c)),
    ) || null
  )
}
