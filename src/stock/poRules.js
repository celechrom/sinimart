// Purchase orders: their states and sums, what is still on its way, receiving against an order, the text for the supplier.
import { r2, uid, fmtDate } from '../core/format'
import { recordPrice, costAlert } from '../items/priceHistory'
import { recordPurchase } from './supplierItems'
import { showForSale } from './stockRules'
import { addBatch } from './batches'
import { ALL, storeName } from '../core/shops'
import { stockOf, addStock, holderOf } from './levels'
import { groupBy } from '../core/lookup'

export const PO_STATUS = {
  draft: ['Draft', 'badge gray'],
  ordered: ['Ordered', 'badge'],
  partial: ['Partly received', 'badge amber'],
  received: ['Received', 'badge green'],
  closed: ['Closed', 'badge gray'],
}

export const pad = (n) => String(n).padStart(4, '0')

// (an item whose variants share its stock: what is on order of any of them comes into it)
export function incomingOf(db, itemId, storeId) {
  const ids = new Set([itemId, ...(groupBy(db.items, 'stockFrom').get(itemId) || []).map((v) => v.id)])
  return r2(
    db.purchaseOrders
      .filter((p) => ['ordered', 'partial'].includes(p.status) && (storeId === ALL || p.storeId === storeId))
      .flatMap((p) => p.lines)
      .filter((l) => ids.has(l.itemId))
      .reduce((a, l) => a + Math.max(0, l.qty - (l.received || 0)) * (l.unitQty || 1), 0),
  )
}

export const poSubtotal = (po) => r2(po.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0))

export const poExtra = (po) => r2((po.extra || []).reduce((a, x) => a + (Number(x.amount) || 0), 0))

// Receive quantities against a PO (used by the PO screen and by invoice scanning)
export function receiveOnPO(d, poId, recv, user, note = '', expiries = {}) {
  const po = d.purchaseOrders.find((p) => p.id === poId)
  if (!po) return
  const sub = poSubtotal(po),
    extra = poExtra(po)
  const now = Date.now(),
    got = []
  for (const [itemId, qtyRaw] of Object.entries(recv)) {
    const qty = r2(Number(qtyRaw) || 0)
    if (!qty) continue
    const line = po.lines.find((l) => l.itemId === itemId)
    const it = d.items.find((i) => i.id === itemId)
    if (!it) continue
    // landed cost: spread additional costs (delivery etc.) over lines by value
    // qty is in base units (PCS); the PO line may be in cartons
    const uq = Number(line?.unitQty) || 1
    const unit = line ? (Number(line.cost) || 0) / uq : it.cost
    const landed = line && sub > 0 ? r2(unit + (extra * ((Number(line.cost) || 0) / sub)) / uq) : unit
    const have = Math.max(0, stockOf(holderOf(d.items, it), ALL)),
      oldCost = it.cost
    if (landed > 0) it.cost = have + qty > 0 ? r2((have * it.cost + qty * landed) / (have + qty)) : landed
    if (it.cost !== oldCost)
      recordPrice(d, { itemId, field: 'cost', old: oldCost, value: it.cost, by: user.id, source: po.no })
    if (landed > 0) {
      costAlert(d, it, it.lastCost ?? oldCost, landed)
      it.lastCost = landed
    }
    if (line)
      recordPurchase(d, {
        itemId,
        supplier: po.supplier,
        unitCost: unit,
        qty,
        source: [po.no, note].filter(Boolean).join(' · '),
        by: user.id,
        storeId: po.storeId,
      })
    const held = holderOf(d.items, it)
    addStock(held, po.storeId, qty)
    showForSale(d, it)
    if (!it.trackStock) it.trackStock = true
    if (expiries[itemId]) addBatch(d, { itemId, storeId: po.storeId, expiry: expiries[itemId], qty, source: po.no })
    if (line) line.received = r2((line.received || 0) + qty / uq)
    d.stockMoves.push({
      id: uid('m_'),
      date: now,
      itemId: held.id,
      storeId: po.storeId,
      qty,
      reason: 'Purchase order',
      note: [po.no, po.supplier, note].filter(Boolean).join(' · '),
      by: user.id,
    })
    got.push({ itemId, qty })
  }
  po.history = [...(po.history || []), { at: now, by: user.id, lines: got, note }]
  po.status = po.lines.every((l) => (l.received || 0) >= l.qty)
    ? 'received'
    : po.lines.some((l) => (l.received || 0) > 0)
      ? 'partial'
      : po.status
}

export function poText(db, po) {
  const L = [
    `*PURCHASE ORDER ${po.no}*`,
    `From: ${db.settings.storeName} — ${storeName(db, po.storeId)}`,
    `To: ${po.supplier}`,
    `Date: ${fmtDate(po.date)}${po.expected ? ` · Expected: ${fmtDate(po.expected)}` : ''}`,
    '',
  ]
  po.lines.forEach((l, i) => {
    const it = db.items.find((x) => x.id === l.itemId)
    const un =
      l.unitId && l.unitId !== 'base' ? (it?.units || []).find((u) => u.id === l.unitId)?.name : it?.unitName || ''
    L.push(`${i + 1}. ${it?.name || '?'}${it?.sku ? ` [${it.sku}]` : ''} — ${l.qty} ${un || ''}`.trim())
  })
  if (po.notes) L.push('', po.notes)
  return L.join('\n')
}
