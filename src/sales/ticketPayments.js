// Part payments on saved tickets. A saved ticket carries `payments` (what was paid so far, with the receipt of each);
// every part payment is its own receipt of type 'ticket_payment' (money in, not a sale); the sale itself is booked
// once, when the ticket is paid in full (recordSale in money/money.js).
import { r2, money } from '../core/format'
import { calcTicket, buildReceipt } from './ticket'
import { archiveTicket } from './ticketArchive'
import { logAudit } from '../core/audit'

export const isTicketPayment = (r) => r?.type === 'ticket_payment'
export const paidOf = (t) => r2(((t && t.payments) || []).reduce((a, p) => a + (Number(p.amount) || 0), 0))
export const ticketBalance = (t, total) => r2(total - paidOf(t))
// both lists together, each payment (by its receipt) once, oldest first
export function unionPayments(a, b) {
  const seen = new Map()
  for (const p of [...(a || []), ...(b || [])]) if (!seen.has(p.receiptId)) seen.set(p.receiptId, p)
  return [...seen.values()].sort((x, y) => (x.at || 0) - (y.at || 0))
}

// Take part of the money for a saved ticket. `rec` is the saved-ticket record to keep (as saveTicket builds it);
// `payments` are what the customer paid now. Writes the payment receipt (number(d) gives its number) and puts the
// payment on the ticket. No stock, points, customer visits or hutang change: that all happens when the ticket is paid in full.
export function recordPartPayment(d, { rec, payments, rounding = 0, change = 0, storeId, user, number, shiftId = null }) {
  const old = d.openTickets.find((t) => t.id === rec.id)
  const paid = r2(payments.reduce((a, p) => a + p.amount, 0))
  // total 0 and no lines: every sum of sales (net, total, cost, items) stays as it was; the money is in `payments` and `paid`
  const calc = { subtotal: 0, discountTotal: 0, promos: [], taxIncluded: 0, taxAdded: 0, taxBreak: [], total: 0 }
  const receipt = buildReceipt({ no: 0, date: Date.now(), lines: [], calc, discountIds: [], payments, rounding: 0, change, pointsEarned: 0, pointsRedeemed: 0, ticketName: rec.name, shiftId, storeId, customerId: rec.customerId || null, employeeId: user.id, type: 'ticket_payment', extra: { ticketId: rec.id, paid } })
  receipt.no = number(d)
  const entry = { receiptId: receipt.id, no: receipt.no, at: receipt.date, amount: paid, types: [...new Set(payments.map((p) => p.type))] }
  const saved = { ...rec, payments: unionPayments(unionPayments(old?.payments, rec.payments), [entry]), updatedAt: Date.now(), updatedBy: user.id }
  receipt.balanceAfter = r2(calcTicket(saved, d, { storeId }).total - paidOf(saved))
  d.openTickets = d.openTickets.filter((t) => t.id !== rec.id)
  d.openTickets.push(saved)
  d.receipts.push(receipt)
  archiveTicket(d, saved, 'part_paid', { by: user.id, storeId, receiptNo: receipt.no, total: paid })
  logAudit(d, { type: 'ticket_payment', storeId, employeeId: user.id, detail: `#${receipt.no} on ${rec.name}: ${payments.map((p) => p.type).join(' + ')}, balance ${money(receipt.balanceAfter, d.settings)}`, amount: paid, ticket: rec.name })
  return receipt
}

// Extra lines under the payments on a receipt, as [label, amount] pairs (printed and WhatsApp/email receipts share them):
// the final receipt lists what was paid earlier; a part-payment receipt says what is left on the ticket.
export function paymentNotes(r, t, m) {
  if (r.type === 'ticket_payment') return r.balanceAfter != null ? [[t('Balance left on the ticket'), m(r.balanceAfter)]] : []
  return (r.priorPayments || []).map((p) => [`${t('Paid earlier')} #${p.no}`, m(p.amount)])
}
