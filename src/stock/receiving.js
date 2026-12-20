// Receiving stock from a supplier's invoice or delivery order: what accepting it does to stock, cost,
// expiry dates and the supplier's record; finding the same invoice entered twice; finding its purchase order.
import { normText } from './ocr/parse'
import { uid, r2 } from '../core/format'
import { receiveOnPO } from './poRules'
import { showForSale } from './stockRules'
import { addBatch } from './batches'
import { recordPrice, costAlert } from '../items/priceHistory'
import { recordPurchase } from './supplierItems'
import { findBarcode } from '../items/catalog'
import { ALL } from '../core/shops'
import { stockOf, addStock, holderOf } from './levels'

export const STATUS = {
  pending: ['Waiting for approval', 'badge'],
  accepted: ['Accepted', 'badge green'],
  rejected: ['Rejected', 'badge red'],
}

// Stock update when a receiving is accepted
export function applyReceiving(d, rec, user, updateCost) {
  const sup = rec.supplier.trim()
  const rows = rec.rows.filter((r) => r.include && r.itemId && Number.isFinite(r.stockQty) && r.stockQty !== 0) // a negative line is goods returned to the supplier
  // the supplier first, so every item bought here is tagged with it and its price is kept by supplier
  let sp = sup ? d.suppliers.find((s) => normText(s.name) === normText(sup)) : null
  if (sup && !sp) {
    sp = { id: uid('sp_'), name: sup, phone: '', note: '', contact: '', email: '', address: '', terms: '' }
    d.suppliers.push(sp)
  }
  const po = rec.poId ? d.purchaseOrders.find((p) => p.id === rec.poId) : null
  // lines on the linked purchase order are received through the PO (updates its received qty)
  const onPO = po ? rows.filter((r) => r.stockQty > 0 && po.lines.some((l) => l.itemId === r.itemId)) : []
  if (po && onPO.length) {
    const q = {}
    for (const r of onPO) q[r.itemId] = r2((q[r.itemId] || 0) + r.stockQty)
    // invoice price wins over PO price when updating cost
    for (const r of onPO) {
      const l = po.lines.find((x) => x.itemId === r.itemId)
      if (updateCost && r.unitCost > 0) l.cost = r2(r.unitCost * (l.unitQty || 1))
    }
    receiveOnPO(d, po.id, q, user, 'Invoice ' + (rec.invoiceNo || ''))
  }
  for (const row of rows) {
    const it = d.items.find((i) => i.id === row.itemId)
    if (!it) continue
    if (row.stockQty > 0) showForSale(d, it)
    if (row.expiry && row.stockQty > 0)
      addBatch(d, {
        itemId: it.id,
        storeId: rec.storeId,
        expiry: row.expiry,
        qty: row.stockQty,
        source: [sup, rec.invoiceNo].filter(Boolean).join(' '),
      })
    if (!onPO.includes(row)) {
      if (updateCost && row.unitCost > 0 && row.stockQty > 0) {
        // returns never change the cost
        const have = Math.max(0, stockOf(holderOf(d.items, it), ALL)),
          oldCost = it.cost
        it.cost =
          have + row.stockQty > 0
            ? r2((have * it.cost + row.stockQty * row.unitCost) / (have + row.stockQty))
            : row.unitCost
        recordPrice(d, {
          itemId: it.id,
          field: 'cost',
          old: oldCost,
          value: it.cost,
          by: user.id,
          source: 'Invoice ' + (rec.invoiceNo || ''),
        })
        costAlert(d, it, it.lastCost ?? oldCost, row.unitCost)
        it.lastCost = row.unitCost
      }
      if (row.stockQty > 0)
        recordPurchase(d, {
          itemId: it.id,
          supplier: sup,
          unitCost: row.unitCost,
          qty: row.stockQty,
          source: 'Invoice ' + (rec.invoiceNo || ''),
          by: user.id,
          storeId: rec.storeId,
        })
      const held = holderOf(d.items, it)
      addStock(held, rec.storeId, row.stockQty)
      if (!it.trackStock) it.trackStock = true
      d.stockMoves.push({
        id: uid('m_'),
        date: Date.now(),
        itemId: held.id,
        storeId: rec.storeId,
        qty: row.stockQty,
        reason: row.stockQty < 0 ? 'Return to supplier' : 'Receive items',
        note: [sup, rec.invoiceNo].filter(Boolean).join(' · '),
        by: user.id,
      })
    }
    // learn: this supplier's wording / code / barcode → this item (next scan matches automatically)
    if (row.desc) {
      d.ocrAliases[normText(sup) + '|' + normText(row.desc)] = {
        itemId: it.id,
        packSize: row.byPieces ? 1 : row.packSize,
        ...(row.byPieces ? { byPieces: true } : {}),
      }
      d.ocrAliases['*|' + normText(row.desc)] = {
        itemId: it.id,
        packSize: row.byPieces ? 1 : row.packSize,
        ...(row.byPieces ? { byPieces: true } : {}),
      }
    }
    if (row.code) {
      it.supplierCodes = [...new Set([...(it.supplierCodes || []), row.code])]
    }
    // learn the barcode: first one becomes the main barcode, others are kept as extra barcodes
    if (row.barcode && !findBarcode(d.items, row.barcode)) {
      if (!it.barcode) it.barcode = row.barcode
      else it.barcodes = [...(it.barcodes || []), row.barcode]
    }
  }
  const a = rec.ai || {}
  if (sp) {
    // fill what the invoice told us; never overwrite what the shop typed in
    if (!sp.phone && a.supplierPhone) sp.phone = a.supplierPhone
    if (!sp.email && a.supplierEmail) sp.email = a.supplierEmail
    if (!sp.address && a.supplierAddress) sp.address = a.supplierAddress
    if (!sp.terms && a.terms) sp.terms = a.terms + ' days'
    if (!sp.bank && a.bankAccount) sp.bank = a.bankAccount
  }
  const r = d.receivings.find((x) => x.id === rec.id)
  const done = { ...rec, status: 'accepted', acceptedAt: Date.now(), acceptedBy: user.id, images: [] }
  if (r) Object.assign(r, done)
  else d.receivings.push(done)
}

export function findDuplicate(db, rec) {
  if (!rec.invoiceNo) return null
  return db.receivings.find(
    (x) =>
      x.id !== rec.id &&
      x.status !== 'rejected' &&
      normText(x.invoiceNo) === normText(rec.invoiceNo) &&
      normText(x.supplier) === normText(rec.supplier),
  )
}

// Open purchase order from the same supplier for this shop with the most items in common
export function findPO(db, supplier, storeId, rows) {
  const open = db.purchaseOrders.filter(
    (p) =>
      ['ordered', 'partial'].includes(p.status) &&
      p.storeId === storeId &&
      (!supplier || normText(p.supplier) === normText(supplier)),
  )
  let best = null
  for (const p of open) {
    const n = rows.filter((r) => r.itemId && p.lines.some((l) => l.itemId === r.itemId)).length
    if (n && (!best || n > best.n)) best = { id: p.id, n }
  }
  return best?.id || null
}
