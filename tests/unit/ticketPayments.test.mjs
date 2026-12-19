// Part payments on saved tickets: the helpers and the recording of a part payment.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const tp = await import('../../src/sales/ticketPayments.js')

test('paid and balance of a ticket come from its payments', () => {
  assert.equal(tp.paidOf({ payments: [{ amount: 20 }, { amount: 5.5 }] }), 25.5)
  assert.equal(tp.paidOf({}), 0)
  assert.equal(tp.ticketBalance({ payments: [{ amount: 20 }] }, 100), 80)
})

test('a part-payment receipt is told apart from a sale', () => {
  assert.equal(tp.isTicketPayment({ type: 'ticket_payment' }), true)
  assert.equal(tp.isTicketPayment({ type: 'sale' }), false)
  assert.equal(tp.isTicketPayment({ type: 'refund' }), false)
})

test('two copies of a ticket never drop a payment already on either', () => {
  const a = [{ receiptId: 'a', at: 1, amount: 5 }]
  const u = tp.unionPayments(a, [
    { receiptId: 'a', at: 1, amount: 5 },
    { receiptId: 'b', at: 2, amount: 3 },
  ])
  assert.deepEqual(
    u.map((p) => p.receiptId),
    ['a', 'b'],
  )
  assert.deepEqual(
    tp.unionPayments(undefined, a).map((p) => p.receiptId),
    ['a'],
  )
})

// ── recording ──
const { demoDb } = await import('../../src/core/demo.js')
const { stockOf } = await import('../../src/core/model.js')
const { calcTicket, takeReceiptNo, buildReceipt } = await import('../../src/sales/ticket.js')
const { recordSale } = await import('../../src/money/money.js')

const ME = { id: 'e_cashier', name: 'Cashier 1' }
const mk = () => {
  const d = demoDb()
  d.openTickets = []
  d.ticketHistory = []
  d.auditLog = []
  d.receipts = []
  const it = d.items[0]
  const rec = {
    id: 'ot_1',
    storeId: 'st_1',
    name: 'CAFE',
    comment: '',
    lines: [{ key: 'k1', itemId: it.id, name: it.name, price: 50, qty: 2, discountIds: [], taxIds: [] }],
    discountIds: [],
    discountVals: {},
    customerId: d.customers[0].id,
    createdAt: 1,
    employeeId: 'e_cashier',
    updatedAt: 2,
    log: [],
    payments: [],
  }
  d.openTickets.push(rec)
  return { d, it, rec }
}
const number = (d) => takeReceiptNo(d)

test('a part payment is its own receipt, adds to what the ticket has paid, and is not a sale', () => {
  const { d, it, rec } = mk()
  const stock0 = stockOf(d.items[0], 'st_1'),
    visits0 = d.customers[0].visits
  const r = tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
    shiftId: 's1',
  })
  assert.equal(r.type, 'ticket_payment')
  assert.equal(r.total, 0, 'not a sale: every sales sum stays as it was')
  assert.equal(r.paid, 20)
  assert.equal(r.lines.length, 0)
  assert.equal(r.ticketId, 'ot_1')
  assert.equal(r.balanceAfter, 80)
  assert.equal(d.receipts.length, 1)
  assert.equal(tp.paidOf(d.openTickets[0]), 20)
  assert.equal(d.openTickets[0].payments[0].receiptId, r.id)
  assert.equal(stockOf(d.items[0], 'st_1'), stock0)
  assert.equal(d.customers[0].visits, visits0)
  assert.ok(d.ticketHistory.some((h) => h.why === 'part_paid'))
  assert.ok(d.auditLog.some((e) => e.type === 'ticket_payment' && e.amount === 20))
})

test('cash rounding: RM 20.02 given settles RM 20.00 and the balance stays exact', () => {
  const { d, rec } = mk()
  const r = tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20.02 }],
    rounding: -0.02,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  assert.equal(r.paid, 20)
  assert.equal(tp.paidOf(d.openTickets[0]), 20)
  assert.equal(tp.ticketBalance(d.openTickets[0], 100), 80)
})

test('a stale copy of the ticket cannot drop a payment already saved', () => {
  const { d, rec } = mk()
  tp.recordPartPayment(d, {
    rec: { ...rec },
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  tp.recordPartPayment(d, {
    rec: { ...rec },
    payments: [{ type: 'Card', amount: 10, tendered: 10 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  assert.equal(tp.paidOf(d.openTickets[0]), 30)
  assert.equal(d.openTickets[0].payments.length, 2)
})

test('the final payment books the sale once for the full total and lists the earlier payments', () => {
  const { d, it, rec } = mk()
  const stock0 = stockOf(d.items[0], 'st_1')
  tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  const saved = d.openTickets[0]
  const ticket = { ...saved, openId: saved.id }
  const calc = calcTicket(ticket, d, { storeId: 'st_1' })
  assert.equal(calc.total, 100)
  const lines = calc.lines.map((l) => ({ ...l, cost: 0 }))
  const payments = [{ type: 'Cash', amount: 80, tendered: 100 }]
  const receipt = buildReceipt({
    no: 0,
    date: Date.now(),
    lines,
    calc,
    discountIds: [],
    payments,
    rounding: 0,
    change: 20,
    pointsEarned: 0,
    pointsRedeemed: 0,
    storeId: 'st_1',
  })
  recordSale(d, { receipt, lines, ticket, payments, ptsUsed: 0, pointsEarned: 0, storeId: 'st_1', user: ME, number })
  assert.equal(receipt.total, 100)
  assert.deepEqual(
    receipt.priorPayments.map((p) => p.amount),
    [20],
  )
  assert.equal(
    payments.reduce((a, p) => a + p.amount, 0) + receipt.priorPayments.reduce((a, p) => a + p.amount, 0),
    receipt.total,
  )
  assert.equal(stockOf(d.items[0], 'st_1'), stock0 - 2)
  assert.equal(d.openTickets.length, 0)
  assert.equal(d.receipts.filter((r) => r.type === 'sale').length, 1)
})

// ── reports: a part payment is money in, never a sale ──
const { kpis } = await import('../../src/reports/kpis.js')
const { summarizeShift } = await import('../../src/money/shiftSummary.js')
const { dailySalesRows } = await import('../../src/reports/accounting.js')
const { activityFeed } = await import('../../src/reports/activityFeed.js')

test('reports count the part payment as takings, not as a sale', () => {
  const { d, it, rec } = mk()
  const calc = calcTicket({ lines: rec.lines, discountIds: [] }, d, { storeId: 'st_1' })
  const lines = calc.lines.map((l) => ({ ...l, cost: 0 }))
  const sale = buildReceipt({
    no: 1,
    date: Date.now(),
    lines,
    calc,
    discountIds: [],
    payments: [{ type: 'Cash', amount: 100, tendered: 100 }],
    rounding: 0,
    change: 0,
    pointsEarned: 0,
    pointsRedeemed: 0,
    storeId: 'st_1',
    shiftId: 's1',
  })
  const part = tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
    shiftId: 's1',
  })
  assert.deepEqual(kpis([sale, part]), kpis([sale]))
  d.receipts = [sale, part]
  const sh = summarizeShift(d, { id: 's1', startCash: 0, moves: [] })
  assert.equal(sh.count, 1)
  assert.equal(sh.net, 100)
  assert.equal(sh.cashSales, 120, 'the cash taken on the ticket is in the drawer')
  assert.equal(sh.byPay.Cash, 120)
  const rows = dailySalesRows(d, [sale, part], ['Cash'])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].receipts, 1)
  assert.equal(rows[0].total, 100)
  assert.equal(rows[0].pay.Cash, 120)
})

test('the activity feed lists a part payment as a payment on the ticket, not a sale', () => {
  const { d, rec } = mk()
  const r = tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  const ev = activityFeed(d).filter((e) => e.detail.includes('#' + r.no))
  assert.ok(ev.length >= 1)
  assert.ok(
    ev.every((e) => e.what !== 'Sale' && e.what !== 'Exchange'),
    JSON.stringify(ev),
  )
  assert.ok(activityFeed(d).some((e) => e.what === 'Ticket part-paid' && e.amount === 20))
})

// ── receipts ──
test('the extra receipt lines: earlier payments on the final receipt, the balance on a part payment', () => {
  const t = (k) => k,
    m = (n) => 'RM ' + n.toFixed(2)
  const fin = {
    type: 'sale',
    priorPayments: [
      { no: '00007', amount: 20 },
      { no: '00009', amount: 5 },
    ],
  }
  assert.deepEqual(tp.paymentNotes(fin, t, m), [
    ['Paid earlier #00007', 'RM 20.00'],
    ['Paid earlier #00009', 'RM 5.00'],
  ])
  const part = { type: 'ticket_payment', balanceAfter: 80 }
  assert.deepEqual(tp.paymentNotes(part, t, m), [['Balance left on the ticket', 'RM 80.00']])
  assert.deepEqual(tp.paymentNotes({ type: 'sale' }, t, m), [])
})

// ── fixes from the whole-branch review ──
const { voucherBalance } = await import('../../src/money/voucherLedger.js')
const { restoreTicket } = await import('../../src/sales/ticketArchive.js')
const { applyRow } = await import('../../src/core/cloud.js')
const { refundableLeft } = await import('../../src/sales/refunds.js')

test('a part payment by gift voucher uses up the voucher', () => {
  const { d, rec } = mk()
  d.vouchers = [{ id: 'gv1', code: 'GV12345678', value: 50, issuedAt: 1, expiry: null, paid: true }]
  d.voucherTx = []
  tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'GIFT VOUCHER', amount: 20, tendered: 20, voucherId: 'gv1', voucherCode: 'GV12345678' }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  assert.equal(voucherBalance(d, d.vouchers[0]), 30)
})

test('Past tickets keeps what was paid, shows the ticket total, and Bring back keeps the payments', () => {
  const { d, rec } = mk()
  const r = tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  const h = d.ticketHistory.find((x) => x.why === 'part_paid')
  assert.equal(h.total, 100, 'the ticket is shown at its own total, not at what was paid')
  assert.equal(h.payments.length, 1)
  assert.equal(h.payments[0].receiptId, r.id)
  const back = restoreTicket(
    d,
    d.ticketHistory.find((x) => x.why === 'part_paid'),
    ME,
  )
  assert.equal(tp.paidOf(back), 20)
})

test('the final receipt lists a payment that landed on the saved ticket after the screen was opened', () => {
  const { d, rec } = mk()
  tp.recordPartPayment(d, {
    rec,
    payments: [{ type: 'Cash', amount: 20, tendered: 20 }],
    rounding: 0,
    change: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  const stale = { ...d.openTickets[0], openId: 'ot_1', payments: [d.openTickets[0].payments[0]] }
  // another till takes RM 10 more before this till finishes the sale
  d.openTickets[0].payments.push({ receiptId: 'r_late', no: '00099', at: Date.now(), amount: 10, types: ['Card'] })
  const calc = calcTicket(stale, d, { storeId: 'st_1' })
  const lines = calc.lines.map((l) => ({ ...l, cost: 0 }))
  const payments = [{ type: 'Cash', amount: 80, tendered: 80 }]
  const receipt = buildReceipt({
    no: 0,
    date: Date.now(),
    lines,
    calc,
    discountIds: [],
    payments,
    rounding: 0,
    change: 0,
    pointsEarned: 0,
    pointsRedeemed: 0,
    storeId: 'st_1',
  })
  recordSale(d, {
    receipt,
    lines,
    ticket: stale,
    payments,
    ptsUsed: 0,
    pointsEarned: 0,
    storeId: 'st_1',
    user: ME,
    number,
  })
  assert.deepEqual(
    receipt.priorPayments.map((p) => p.amount),
    [20, 10],
  )
  assert.ok(
    d.auditLog.some((e) => e.type === 'ticket_overpaid' && e.amount === 10),
    'the owner is told the customer paid RM 10 more than was asked',
  )
})

test('a saved ticket arriving from the cloud never loses a payment the device already has', () => {
  const { d } = mk()
  d.openTickets[0].payments = [{ receiptId: 'a', at: 1, amount: 20 }]
  applyRow(d, {
    coll: 'openTickets',
    id: 'ot_1',
    deleted: false,
    data: { ...d.openTickets[0], payments: [], updatedAt: 99 },
  })
  assert.equal(tp.paidOf(d.openTickets[0]), 20)
  assert.equal(d.openTickets[0].updatedAt, 99)
})

test('a final receipt can only be refunded up to what it collected itself', () => {
  const { d } = mk()
  const r = {
    id: 'r1',
    type: 'sale',
    total: 100,
    payments: [{ type: 'Cash', amount: 80 }],
    priorPayments: [{ no: '1', amount: 20 }],
  }
  assert.equal(refundableLeft(d, r), 80)
})
