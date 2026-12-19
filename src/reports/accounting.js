// Monthly accounting export: daily sales by payment type, and purchases.
import { isoDay, toCsv, r2 } from '../core/format'
import { storeName } from '../core/shops'

// Accounting export (monthly)
export function dailySalesRows(db, receipts, payTypes) {
  const by = {}
  for (const r of receipts) {
    const k = isoDay(r.date) + '|' + r.storeId
    const x = (by[k] ??= {
      day: isoDay(r.date),
      storeId: r.storeId,
      receipts: 0,
      gross: 0,
      returns: 0,
      disc: 0,
      net: 0,
      rounding: 0,
      total: 0,
      cost: 0,
      pay: {},
    })
    if (r.type === 'sale') x.receipts++
    for (const l of r.lines) {
      if (r.type === 'refund' || l.qty < 0) x.returns += -l.gross
      else x.gross += l.gross
    }
    x.disc += r.discountTotal
    x.net += r.subtotal - r.discountTotal
    x.rounding += r.rounding || 0
    x.total += r.total
    x.cost += r.costTotal || 0
    for (const p of r.payments) x.pay[p.type] = (x.pay[p.type] || 0) + p.amount
  }
  return Object.values(by)
    .sort((a, b) => (a.day + a.storeId > b.day + b.storeId ? 1 : -1))
    .map((x) => ({ ...x, payTypes }))
}
export function dailySalesCsv(db, rows) {
  const types = [...new Set([...(db.settings.paymentTypes || []), ...rows.flatMap((r) => Object.keys(r.pay))])]
  return toCsv([
    [
      'Date',
      'Shop',
      'Receipts',
      'Gross sales',
      'Returns & refunds',
      'Discounts',
      'Net sales',
      'Rounding',
      'Total collected',
      ...types,
      'Cost of goods',
      'Gross profit',
    ],
    ...rows.map((x) => [
      x.day,
      storeName(db, x.storeId),
      x.receipts,
      r2(x.gross),
      r2(x.returns),
      r2(x.disc),
      r2(x.net),
      r2(x.rounding),
      r2(x.total),
      ...types.map((t) => r2(x.pay[t] || 0)),
      r2(x.cost),
      r2(x.net - x.cost),
    ]),
  ])
}
export function purchaseRows(db, a, b, storeId) {
  const rows = []
  const inShop = (id) => !storeId || storeId === 'all' || id === storeId
  for (const r of db.receivings || []) {
    if (r.status !== 'accepted' || !(r.acceptedAt >= a && r.acceptedAt < b) || !inShop(r.storeId)) continue
    const amt = r2(
      (r.rows || [])
        .filter((x) => x.include && x.itemId)
        .reduce((s, x) => s + (Number(x.stockQty) || 0) * (Number(x.unitCost) || 0), 0),
    )
    rows.push({
      date: isoDay(r.acceptedAt),
      storeId: r.storeId,
      supplier: r.supplier || '',
      ref: r.invoiceNo || '',
      source: 'Invoice scan',
      amount: r.total ? r2(r.total) : amt,
    })
  }
  for (const po of db.purchaseOrders || []) {
    if (!inShop(po.storeId)) continue
    for (const h of po.history || []) {
      if (!(h.at >= a && h.at < b) || /^Invoice/.test(h.note || '')) continue
      const amt = r2(
        (h.lines || []).reduce((s, g) => {
          const l = po.lines.find((x) => x.itemId === g.itemId)
          return s + (l ? (g.qty / (l.unitQty || 1)) * (Number(l.cost) || 0) : 0)
        }, 0),
      )
      rows.push({
        date: isoDay(h.at),
        storeId: po.storeId,
        supplier: po.supplier,
        ref: po.no,
        source: 'Purchase order',
        amount: amt,
      })
    }
  }
  return rows.sort((x, y) => (x.date > y.date ? 1 : -1))
}
