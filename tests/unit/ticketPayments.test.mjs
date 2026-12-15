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
  const u = tp.unionPayments(a, [{ receiptId: 'a', at: 1, amount: 5 }, { receiptId: 'b', at: 2, amount: 3 }])
  assert.deepEqual(u.map((p) => p.receiptId), ['a', 'b'])
  assert.deepEqual(tp.unionPayments(undefined, a).map((p) => p.receiptId), ['a'])
})
