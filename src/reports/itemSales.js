// Sales by item: what was sold of each item in a list of receipts, added up (refunds and items brought back in an
// exchange carry their own minus sign; quantities in the unit stock is counted in: a carton of 24 counts as 24).
// itemById: the item records by id. Returns { [item id, or the line's name]: { name, cat, sku, qty, gross, disc, net, cost } }.
import { r2 } from '../core/format'

export function itemSales(recs, itemById) {
  const by = {}
  for (const r of recs)
    for (const l of r.lines) {
      const k = l.itemId || l.name
      let x = by[k]
      if (x === undefined) {
        // (the item and its parent are looked up once per item, not for every line)
        const it = itemById.get(l.itemId)
        const parent = it?.parentId ? itemById.get(it.parentId) : null
        x = by[k] = {
          name: (it && !l.unitQty ? it.name : null) || l.name,
          cat: (parent || it)?.categoryId || null,
          sku: it?.sku || '',
          qty: 0,
          gross: 0,
          disc: 0,
          net: 0,
          cost: 0,
        }
      }
      // (a whole number needs no rounding: r2 gives it back as it is, and it was most of the time spent here)
      const q = x.qty + l.qty * (l.unitQty || 1)
      x.qty = Number.isInteger(q) ? q || 0 : r2(q)
      x.gross += l.gross
      x.disc += l.discountTotal || 0
      x.net += l.net ?? l.gross
      x.cost += (l.cost || 0) * l.qty
    }
  return by
}
