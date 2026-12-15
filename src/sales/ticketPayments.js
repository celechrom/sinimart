// Part payments on saved tickets. A saved ticket carries `payments` (what was paid so far, with the receipt of each);
// every part payment is its own receipt of type 'ticket_payment' (money in, not a sale); the sale itself is booked
// once, when the ticket is paid in full (recordSale in money/money.js).
import { r2 } from '../core/format'

export const isTicketPayment = (r) => r?.type === 'ticket_payment'
export const paidOf = (t) => r2(((t && t.payments) || []).reduce((a, p) => a + (Number(p.amount) || 0), 0))
export const ticketBalance = (t, total) => r2(total - paidOf(t))
// both lists together, each payment (by its receipt) once, oldest first
export function unionPayments(a, b) {
  const seen = new Map()
  for (const p of [...(a || []), ...(b || [])]) if (!seen.has(p.receiptId)) seen.set(p.receiptId, p)
  return [...seen.values()].sort((x, y) => (x.at || 0) - (y.at || 0))
}
