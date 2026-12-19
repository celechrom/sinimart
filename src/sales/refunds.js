// Refund money rules:
// - never give back more than the customer paid on the receipt, across all refunds and exchanges
// - money goes back to each payment method only up to what that method paid (minus earlier refunds)
// - cash refunds are rounded to 5 sen like cash sales
// - loyalty points earned on the sale are taken back, points spent on it are given back
import { r2, roundCash } from '../core/format'
import { isCashPay } from '../money/payKinds'

const key = (p) => (p.voucherId ? 'v:' + p.voucherId : 't:' + p.type)

// what earlier refund receipts and exchanges already gave back for this receipt
export function refundedSoFar(db, orig) {
  if (orig.refundedAmount != null) return r2(orig.refundedAmount)
  return r2(-db.receipts.filter((r) => r.refundOf === orig.id).reduce((a, r) => a + r.total, 0))
}
// money paid earlier on the saved ticket (part payments) was taken on those receipts, so this receipt can only give back what it collected itself
const priorPaid = (orig) => r2((orig.priorPayments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0))
export const refundableLeft = (db, orig) => Math.max(0, r2(orig.total - priorPaid(orig) - refundedSoFar(db, orig)))

// each payment method of the sale, with what it paid and what is left to give back on it
export function methodsLeft(db, orig) {
  const map = new Map()
  for (const p of orig.payments || []) {
    if (!(p.amount > 0)) continue
    const k = key(p)
    const x = map.get(k) || {
      key: k,
      type: p.type,
      voucherId: p.voucherId,
      voucherCode: p.voucherCode,
      paid: 0,
      back: 0,
    }
    x.paid = r2(x.paid + p.amount)
    map.set(k, x)
  }
  for (const r of db.receipts) {
    if (r.refundOf !== orig.id) continue
    for (const p of r.payments || []) {
      const x = map.get(key(p))
      if (x) x.back = r2(x.back - p.amount)
    }
  }
  // exchanges: the returned value was used against the new items, take it off the methods in the same order as refunds
  const exch = r2(refundedSoFar(db, orig) - [...map.values()].reduce((a, x) => a + x.back, 0))
  const list = [...map.values()]
  if (exch > 0) {
    let left = exch
    for (const x of list) {
      const t = Math.min(left, r2(x.paid - x.back))
      x.back = r2(x.back + t)
      left = r2(left - t)
    }
  }
  return list.map((x) => ({ ...x, left: Math.max(0, r2(x.paid - x.back)) }))
}

// The refund for some returned lines: amount to give back and the split over payment methods.
// raw = value of the returned lines (positive); final = this refund returns everything left on the receipt.
export function planRefund(db, orig, raw, final, step) {
  const methods = methodsLeft(db, orig).filter((x) => x.left > 0)
  const left = refundableLeft(db, orig)
  let amount = final ? left : Math.min(r2(raw), left)
  if (!methods.length || amount <= 0) return { amount: 0, split: [], methods }
  const total = methods.reduce((a, x) => a + x.left, 0)
  let split
  if (final || amount >= total - 0.004) split = methods.map((x) => ({ ...x, amount: x.left }))
  else {
    split = methods.map((x) => ({ ...x, amount: r2((amount * x.left) / total) }))
    // cash goes back in 5 sen steps; the difference moves to a non-cash method if there is one
    for (const x of split) if (isCashPay(db.settings, x.type)) x.amount = Math.min(x.left, roundCash(x.amount, step))
    const diff = r2(amount - split.reduce((a, x) => a + x.amount, 0))
    if (diff) {
      const other = split.filter((x) => !isCashPay(db.settings, x.type)).sort((a, b) => b.amount - a.amount)[0]
      if (other) other.amount = Math.max(0, Math.min(other.left, r2(other.amount + diff)))
    }
  }
  amount = r2(split.reduce((a, x) => a + x.amount, 0))
  return { amount, split: split.filter((x) => x.amount > 0 || methods.length > 1), methods }
}

// points to take back / give back for a refund of `amount` out of the receipt
export function pointsForRefund(orig, amount, final) {
  const earned = orig.pointsEarned || 0,
    redeemed = orig.pointsRedeemed || 0
  const f = orig.total > 0 ? Math.min(1, amount / orig.total) : 1
  const back = final
    ? earned - (orig.pointsReversed || 0)
    : Math.min(earned - (orig.pointsReversed || 0), Math.floor(earned * f + 1e-9))
  const restore = final
    ? redeemed - (orig.pointsRestored || 0)
    : Math.min(redeemed - (orig.pointsRestored || 0), Math.floor(redeemed * f + 1e-9))
  return { back: Math.max(0, back), restore: Math.max(0, restore) }
}

// apply the points change to the customer and remember it on the original receipt (inside setDb)
export function applyRefundPoints(d, orig, pts) {
  const o = d.receipts.find((r) => r.id === orig.id)
  if (o) {
    o.pointsReversed = (o.pointsReversed || 0) + pts.back
    o.pointsRestored = (o.pointsRestored || 0) + pts.restore
  }
  const c = orig.customerId && d.customers.find((x) => x.id === orig.customerId)
  if (c) c.points = Math.max(0, (c.points || 0) - pts.back + pts.restore)
}

export function addRefunded(d, origId, amount) {
  const o = d.receipts.find((r) => r.id === origId)
  if (!o) return
  const before =
    o.refundedAmount != null
      ? o.refundedAmount
      : -d.receipts.filter((r) => r.refundOf === o.id).reduce((a, r) => a + r.total, 0)
  o.refundedAmount = r2(before + amount)
}

// Loyalty points for a sale: work in whole sen so RM 29.00 at 1% gives 29 points, not 28
export function pointsFor(total, s) {
  if (!(total > 0) || !s.loyaltyEnabled) return 0
  const sen = (Math.round(total * 100) * (Number(s.loyaltyPercent) || 0)) / 100
  const per = Math.round((Number(s.pointValue) || 0.01) * 100) || 1
  return Math.max(0, Math.floor(sen / per + 1e-9))
}

// what one line gives back when `q` of it are returned. A line sold in a multi-buy ("2 for RM 1")
// is re-priced for the units the customer keeps: keeping 2 of 3 MILO keeps the deal, so the third is
// credited at its full price; keeping 1 means that one is no longer in a deal.
export function returnCredit(db, l, q) {
  if (!(q > 0) || !(l.qty > 0)) return 0
  const net = l.net ?? l.gross
  const left = r2(l.qty - (l.refundedQty || 0))
  const paidLeft = r2(net - (l.refundedNet != null ? l.refundedNet : (net * (l.refundedQty || 0)) / l.qty))
  const plain = r2(Math.min(paidLeft, (net / l.qty) * q))
  const promo =
    l.promo &&
    (db.promotions || []).find(
      (p) => p.name === l.promo && p.type === 'multibuy' && Number(p.qty) >= 2 && Number(p.price) > 0,
    )
  if (!promo || (l.unitQty || 1) !== 1) return Math.max(0, plain)
  const keep = Math.max(0, left - q)
  const kept = Math.min(
    keep * l.price,
    Math.floor(keep / promo.qty) * Number(promo.price) + (keep % promo.qty) * l.price,
  )
  return Math.max(0, Math.min(paidLeft, r2(paidLeft - kept)))
}
