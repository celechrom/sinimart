// "Cost as % of selling price": an item like TOP UP has no fixed price, but what it costs us is a share of what we charge
// (97.5% of RM 20 = RM 19.50). New sales work this out at the till (see lineCost in sales/ticket.js);
// this fixes the earlier sales of the item that were saved with no cost, so the reports show the same profit as new sales.
import { r2 } from '../core/format'
import { costPctOf, lineCost } from '../sales/ticket'

// d is the database (a draft inside setDb). Returns how many sale lines were corrected.
export function fixPastCost(d, itemId, pct) {
  const p = costPctOf(pct)
  if (!p) return 0
  let fixed = 0
  for (const r of d.receipts || []) {
    let hit = false
    for (const l of r.lines || []) {
      if (l.itemId !== itemId || costPctOf(l.costPct) || (Number(l.cost) || 0) !== 0) continue
      l.costPct = p
      l.cost = lineCost({ price: l.price, costPct: p })
      hit = true
      fixed++
    }
    if (hit) r.costTotal = r2(r.lines.reduce((s, l) => s + (Number(l.cost) || 0) * l.qty, 0))
  }
  return fixed
}
