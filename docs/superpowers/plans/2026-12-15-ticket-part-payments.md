# Part payments on saved tickets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A cashier can take an amount (not the whole balance) against a saved ticket; the ticket keeps the balance and the sale is booked once when it is finally paid.

**Architecture:** The saved ticket carries `payments: [{ receiptId, no, at, amount, types }]` (durable: tills keep receipts only a few days, hutang tickets last weeks). Each part-payment is a receipt of `type: 'ticket_payment'` (no lines, `ticketId`, `total` = money settled) numbered like any receipt. The final pay runs the normal `recordSale` for the full total, collecting only `total - paid`, and stores `priorPayments` on the receipt. Reports that count sales skip `ticket_payment` receipts; reports that total payments by type or shift cash keep them.

**Tech Stack:** React (Vite), plain-JS money modules, `node --test` unit tests (`npm test`), browser tests (`npm run test:browser`).

**Spec:** `docs/superpowers/specs/2026-12-15-ticket-part-payments-design.md`

## Global Constraints

- Amounts are `r2()`-rounded RM; cash rounding follows `roundCash(x, settings.cashRounding)`.
- Receipt numbers come from the same sequence as sales (`number(d)` in `recordSale`).
- Nothing is saved in training mode.
- Cash needs an open shift (`cashNeedsShift`).
- Names, items, UI text in CAPITAL buttons like the rest of the POS; every new visible string gets a Malay entry in `src/core/i18n-ms.js` (`tests/unit/malay.test.mjs` and `noemoji.test.mjs` must stay green; no emoji).
- Pushing to `main` releases straight to the shops: push only after `npm test` and `npm run test:browser` pass.

## Review Focus

- Cash part-payment of RM 20.02 settles RM 20.00 (rounding −0.02): the ticket's paid amount is 20.00, balance exact. (Task 2 test)
- Part-payment receipts must not raise sales count, net sales, gross profit, items sold, customer visits/spent, loyalty points. (Tasks 2 and 3 tests)
- Final receipt: stock leaves once; `sum(payments) + sum(priorPayments) = total`. (Task 2 test)
- Items added after a part-payment raise the balance; a change that would push the total below what was paid is refused. (Task 4 test)
- Two tills saving the same part-paid ticket never drop a payment already on either copy. (Task 1 test, `unionPayments`)
- Deleting/clearing a part-paid ticket is blocked for non-owners; owner delete is audited with the amount. (Task 4 test)

---

### Task 1: Ticket payment helpers

**Files:**
- Create: `src/sales/ticketPayments.js`
- Test: `tests/unit/ticketPayments.test.mjs`

**Interfaces:**
- Produces: `isTicketPayment(r) -> boolean`; `paidOf(t) -> number`; `ticketBalance(t, total) -> number`; `unionPayments(a, b) -> payment[]` (by `receiptId`, ordered by `at`).

- [ ] **Step 1: Write failing tests** (pattern: `import './resolve.mjs'` then dynamic import): `paidOf({payments:[{amount:20},{amount:5.5}]}) === 25.5`; `paidOf({}) === 0`; `ticketBalance({payments:[{amount:20}]}, 100) === 80`; `unionPayments([{receiptId:'a',at:1,amount:5}], [{receiptId:'a',at:1,amount:5},{receiptId:'b',at:2,amount:3}])` has length 2 in order a, b; `isTicketPayment({type:'ticket_payment'})` true, `{type:'sale'}` false.
- [ ] **Step 2: Run** `node --test tests/unit/ticketPayments.test.mjs` — expect FAIL (module missing).
- [ ] **Step 3: Implement** the four exports above in `src/sales/ticketPayments.js` using `r2` from `../core/format`.
- [ ] **Step 4: Run** the test — expect PASS.
- [ ] **Step 5: Commit** `git add src/sales/ticketPayments.js tests/unit/ticketPayments.test.mjs && git commit -m "ticket payments: helpers"`

### Task 2: Recording part payments and the final payment

**Files:**
- Modify: `src/sales/ticketPayments.js`, `src/money/money.js` (`recordSale`), `src/PosApp.jsx` (`completeSale`), `src/sales/ticketArchive.js` (new reason `part_paid`)
- Test: `tests/unit/ticketPayments.test.mjs`

**Interfaces:**
- Consumes: Task 1 helpers; `buildReceipt`, `takeReceiptNo` from `src/sales/ticket.js`; `archiveTicket(d, ticket, reason, opts)`; `logAudit`.
- Produces: `recordPartPayment(d, { rec, payments, rounding, change, storeId, user, number, shiftId }) -> receipt` — `rec` is the saved-ticket record to persist (same shape `saveTicket` builds in `POS.jsx`); the function replaces it in `d.openTickets` with `payments` extended by this receipt (union by `receiptId`), builds and pushes a `ticket_payment` receipt (`lines: []`, `subtotal: 0`, `total = r2(sum(payments.amount))`, `ticketId: rec.id`, `ticketName`, `customerId`, `employeeId`, `shiftId`), archives the ticket as `part_paid`, writes audit `ticket_payment` (amount, ticket name, receipt no), and does **not** touch stock, points, `customer.visits/spent`, or hutang. `recordSale` additionally sets `receipt.priorPayments = (ticket.payments||[]).map(({no,at,amount,types})=>({no,at,amount,types}))` when present.

- [ ] **Step 1: Write failing tests** with `seedDb()` and a saved ticket of 2 × RM 50: (a) `recordPartPayment` with one cash payment of 20 → `d.receipts` gains one receipt `type==='ticket_payment'`, `total===20`, `d.openTickets[0].payments` has one entry `amount 20`, `paidOf === 20`, item stock unchanged, `customer.visits` unchanged; (b) cash rounding: payment `{type:'Cash',amount:20,tendered:20.02}` with `rounding:-0.02`… use `total` from the sum of `amount` so paid is 20.00; (c) `recordSale` for the same ticket with `payments:[{type:'Cash',amount:80}]` and `ticket.payments` set → receipt `total===100`, `priorPayments` has one entry 20, stock reduced once, `d.openTickets` empty, and `80 + 20 === receipt.total`; (d) `unionPayments` run during `recordPartPayment` when `rec.payments` is stale (missing a payment already in the db record) keeps both.
- [ ] **Step 2: Run** `node --test tests/unit/ticketPayments.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement** `recordPartPayment` and the `priorPayments` line in `recordSale`; add `part_paid` to the reason labels in `src/sales/ticketArchive.js` ("Part paid"); pass `ticket.payments` through `completeSale` into `recordSale` (the `ticket` argument already carries it once Task 4 adds it to the screen ticket).
- [ ] **Step 4: Run** the unit tests, then `npm test` — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "ticket payments: record part payments and final payment"`

### Task 3: Reports ignore part-payments as sales, keep them as money

**Files:**
- Modify: every consumer of `db.receipts` listed by `grep -ln "receipts" src/reports/*.js* src/money/shiftSummary.js src/core/alerts.js` that counts sales: at least `src/reports/kpis.js`, `src/money/shiftSummary.js`, `src/reports/accounting.js`, `src/reports/Reports.jsx`, `src/reports/Insights.jsx`, `src/reports/activityFeed.js`
- Test: `tests/unit/kpis.test.mjs`, `tests/unit/shifts.test.mjs`

**Interfaces:**
- Consumes: `isTicketPayment` (Task 1).

- [ ] **Step 1: Write failing tests:** with one RM 100 sale receipt plus one `ticket_payment` receipt of RM 20 (cash) in the same period/shift: `kpis` sales count is 1, net sales and gross profit equal the sale's alone; the by-payment-type totals include the RM 20 cash; the shift summary's expected cash includes the RM 20 while its sales count and net sales do not; `accounting` rows do not list the payment as a sale.
- [ ] **Step 2: Run** `node --test tests/unit/kpis.test.mjs tests/unit/shifts.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement:** in each sale-counting consumer filter `!isTicketPayment(r)` before counting, summing lines, items, discounts, customers; leave payment-type and shift-cash sums on the unfiltered list. Receipts list screens show the payment with the label "Payment on ticket NAME".
- [ ] **Step 4: Run** `npm test` — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "reports: part-payments are money, not sales"`

### Task 4: Till screens and rules

**Files:**
- Modify: `src/sales/POS.jsx` (`emptyTicket`, `saveTicket`, `openTicket`, line removal, delete/clear/merge handlers, charge area, `OpenTicketsModal`), `src/sales/Payment.jsx`
- Create: `src/sales/PartPayModal.jsx`
- Test: `tests/e2e/partpay.test.mjs` (pattern: `tests/e2e/ticketarchive.test.mjs`)

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `<PartPayModal balance onPay onClose />` — a number box (placeholder = balance), PAY PART button; refuses `<= 0` or `> balance` with an inline message. `Payment` gets two optional props: `prior` (money already paid, default 0: `remaining = calc.total + rounding - paid - prior`) and `part` (boolean: no points earned, done screen title "Payment taken", shows "Balance left RM x"; `calc` passed in is `{...calc, total: amount}`).

- [ ] **Step 1: Write failing browser test:** save a RM 100 ticket "CAFE"; open it; PAY PART → 20 → CASH; receipt screen says "Payment taken"; Open tickets shows "Paid RM 20.00 · Balance RM 80.00"; add an RM 10 item and save → balance RM 90.00; open and CHARGE → pay screen shows RM 90.00 due; pay cash; sale complete; Past tickets lists "Part paid" then "Paid". Also: PAY PART with 0 and with more than the balance shows the inline message; a cashier cannot delete or clear the part-paid ticket (message names the paid amount); removing a line that drops the total below RM 20 is refused.
- [ ] **Step 2: Run** `node tests/e2e/build.mjs && node --test tests/e2e/partpay.test.mjs` — expect FAIL.
- [ ] **Step 3: Implement.** `emptyTicket` gets `payments: []`; `saveTicket` writes `payments: unionPayments(db record's payments, ticket.payments)` and refuses a total below `paidOf`; `openTicket` loads `payments`. Menu item "Pay part of ticket" (only when `ticket.openId` and total − paid > 0) saves the ticket as `saveTicket` does, opens `PartPayModal`, then `Payment` with `part` and `onComplete` → `setDb(d => recordPartPayment(d, …))` (same `number` and shift logic as `completeSale` in `PosApp.jsx`; training returns an unsaved receipt). After the receipt screen the till returns to an empty sale like SAVE. Ticket totals line and the open-tickets rows show Paid/Balance. Line removal, Clear and Delete on a ticket with `paidOf > 0`: non-owners get the toast "RM x already paid on this ticket"; the owner may delete, which audits `delete_ticket` with "paid RM x kept" (the owner pays any money back by Pay out). Merge adds both tickets' `payments` together. CHARGE on a ticket with payments passes `prior = paidOf(ticket)` to `Payment`.
- [ ] **Step 4: Run** the browser test and `npm run test:browser` — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "till: part payments on saved tickets"`

### Task 5: Receipts, Malay, notes

**Files:**
- Modify: `src/sales/Payment.jsx` (`receiptText`), `src/devices/printer.js` (receipt layout), `src/core/i18n-ms.js`, `src/sales/TicketArchive.jsx` (filter label)
- Test: `tests/unit/malay.test.mjs`, `tests/unit/ticketPayments.test.mjs`

- [ ] **Step 1: Write failing tests:** `receiptText` of a `ticket_payment` receipt contains "Payment on ticket CAFE", the amount and "Balance" (store the balance on the receipt as `balanceAfter`); `receiptText` of a sale with `priorPayments` lists each earlier payment ("Paid earlier #00123 RM 20.00") and the balance paid now; each new English string has a Malay entry.
- [ ] **Step 2: Run** `npm test` — expect FAIL.
- [ ] **Step 3: Implement** both receipt layouts (the printer layout follows `receiptText`), the Malay words, and the Past tickets "Part paid" filter option; set `balanceAfter` in `recordPartPayment`.
- [ ] **Step 4: Run** `npm test` and `npm run test:browser` — expect PASS.
- [ ] **Step 5: Commit** `git commit -am "part payments: receipts and Malay"`

### Task 6: Document and release

- [ ] Add `claude/ticket-part-payments.md` to the project docs (what it does, the rules, owner-delete behaviour, the two-tills limit) and a line in `claude/release-process.md`.
- [ ] With all tests green, push `main` (releases to the shops) and note the new `shops-…` tag.
