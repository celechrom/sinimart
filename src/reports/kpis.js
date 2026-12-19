// The Sales summary's figures, one definition everywhere (same as the shift report): gross = items sold,
// returns = items given back (refund receipts + return lines in exchanges / no-receipt returns), all before cash rounding.
// Sales paid with a gift voucher are kept apart: Net sales, Cost price and Gross profit leave out the part of each sale
// that a voucher paid (the money came in when the voucher was sold), and "voucher" shows what that part was.
import { r2 } from '../core/format'
import { voucherShare } from '../money/voucherLedger'

// a receipt's net sales without the part paid by voucher
export const netExVoucher = (r) => (r.subtotal - r.discountTotal) * (1 - voucherShare(r))

export function kpis(recs) {
  const sales = recs.filter((r) => r.type === 'sale')
  const gross = r2(sales.reduce((a, r) => a + r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0), 0))
  const refunds = r2(
    -recs.reduce(
      (a, r) =>
        a + (r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0)),
      0,
    ),
  )
  const netAll = r2(recs.reduce((a, r) => a + r.subtotal - r.discountTotal, 0))
  const net = r2(recs.reduce((a, r) => a + netExVoucher(r), 0))
  const voucher = r2(netAll - net)
  const cost = r2(recs.reduce((a, r) => a + r.costTotal * (1 - voucherShare(r)), 0))
  const rounding = r2(recs.reduce((a, r) => a + (Number(r.rounding) || 0), 0))
  const saleNet = r2(sales.reduce((a, r) => a + Math.max(0, r.subtotal - r.discountTotal), 0))
  return {
    gross,
    refunds,
    discounts: r2(recs.reduce((a, r) => a + r.discountTotal, 0)),
    voucher,
    net,
    cost,
    profit: r2(net - cost),
    count: sales.length,
    rounding,
    avg: sales.length ? r2(saleNet / sales.length) : 0,
  }
}
