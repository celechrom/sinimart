# Part payments on saved tickets (design, approved 15 Dec 2026)

## Intent
Saved tickets are how Sini Mart does hutang (the Credit tile is off). Today a saved ticket is all-or-nothing: paying removes it and issues one receipt. The owner needs a customer to pay an **amount** now and the rest later, with the ticket keeping the balance.

## Goals
- Pay part of a saved ticket (an amount, up to the balance) through the normal pay screen (cash, card, QR, voucher, split).
- Each part-payment gets its own receipt and number, goes into the shift drawer and per-payment-type reports.
- The sale (stock, items, points, cost) is recorded once, when the ticket is finally paid in full; the final receipt lists the earlier part-payments.
- Ticket shows "Paid RM x · Balance RM y" on screen and in Open tickets; each payment is in the ticket log and Past tickets.

## Non-goals
- Paying for specific items (amount only).
- Part-paying a ticket that has refunds/returns lines.

## Anti-goals
- Revenue or stock counted twice. A part-payment must never lose money (drawer must match).
- A ticket with money paid silently vanishing.

## Approaches
1. **Payment records on the ticket, sale on final payment (chosen):** ticket keeps `payments[]`; part-payment writes a payment receipt (kind `ticket_payment`) + drawer move; final pay creates the normal sale receipt for the full total with `priorPayments`, collecting only the balance. Reports stay correct if sales reports ignore `ticket_payment` receipts and payment-type/shift reports count them.
2. Record the full sale at the first part-payment and track the debt as credit: simpler, but books stock and revenue before the customer finishes, and duplicates hutang.
3. Per-item payment: rejected (not wanted, much larger).

## Rules
- Amount must be > 0 and <= balance; paying the whole balance = normal pay.
- Editing: adding items raises the balance; removing items or deleting a ticket with payments needs manager PIN and the paid amount must stay <= new total (else refuse; refund via the existing refund flow of the payment receipt).
- Training mode: nothing saved.
- Cash needs an open shift, as for any cash sale.
- Past tickets archive and cloud sync carry `payments`.

## Left to the builder
Exact UI placement, Malay words, receipt layout, report filters.
