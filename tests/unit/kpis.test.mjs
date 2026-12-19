// Sales summary figures: the part of a sale paid with a gift voucher is shown on its own line
// and left out of Net sales, Cost price and Gross profit.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { kpis, netExVoucher } = await import('../../src/reports/kpis.js')
const { voucherShare } = await import('../../src/money/voucherLedger.js')

const sale = (net, cost, payments, extra = {}) => ({
  type: 'sale',
  lines: [{ qty: 1, gross: net + (extra.discountTotal || 0), cost }],
  subtotal: net + (extra.discountTotal || 0),
  discountTotal: 0,
  costTotal: cost,
  rounding: 0,
  payments,
  ...extra,
})

test('what part of a sale a voucher paid', () => {
  assert.equal(voucherShare(sale(10, 6, [{ type: 'Cash', amount: 10 }])), 0)
  assert.equal(voucherShare(sale(10, 6, [{ type: 'Voucher', amount: 10, voucherId: 'gv_1' }])), 1)
  assert.equal(
    voucherShare(
      sale(10, 6, [
        { type: 'Voucher', amount: 4, voucherId: 'gv_1' },
        { type: 'Cash', amount: 6 },
      ]),
    ),
    0.4,
  )
  assert.equal(voucherShare(sale(10, 6, [])), 0)
})

test('Net sales, cost and profit leave out what vouchers paid; the voucher line shows it', () => {
  const recs = [
    sale(10, 6, [{ type: 'Cash', amount: 10 }]),
    sale(5, 3, [{ type: 'Voucher', amount: 5, voucherId: 'gv_1' }]),
    sale(20, 12, [
      { type: 'Voucher', amount: 5, voucherId: 'gv_2' },
      { type: 'Card', amount: 15 },
    ]), // a quarter on voucher
  ]
  const k = kpis(recs)
  assert.equal(k.gross, 35)
  assert.equal(k.voucher, 10) // 5 + a quarter of 20
  assert.equal(k.net, 25) // 10 + 0 + 15
  assert.equal(k.cost, 6 + 0 + 9) // the cost of what the voucher paid goes with it
  assert.equal(k.profit, 25 - 15)
  assert.equal(k.gross - k.refunds - k.discounts - k.voucher, k.net) // the figures add up on the screen
  assert.equal(netExVoucher(recs[1]), 0)
})

test('a refund of a sale paid by voucher takes it off the voucher line, not off Net sales', () => {
  const recs = [
    sale(10, 6, [{ type: 'Voucher', amount: 10, voucherId: 'gv_1' }]),
    {
      type: 'refund',
      lines: [{ qty: -1, gross: -10 }],
      subtotal: -10,
      discountTotal: 0,
      costTotal: -6,
      rounding: 0,
      payments: [{ type: 'Voucher', amount: -10, voucherId: 'gv_1' }],
    },
    sale(8, 5, [{ type: 'Cash', amount: 8 }]),
  ]
  const k = kpis(recs)
  assert.equal(k.voucher, 0)
  assert.equal(k.net, 8)
  assert.equal(k.cost, 5)
})

test('without vouchers nothing changes: Net sales is gross − returns − discounts', () => {
  const recs = [
    sale(10, 6, [{ type: 'Cash', amount: 10 }]),
    { ...sale(18, 9, [{ type: 'Card', amount: 18 }]), discountTotal: 2 },
  ]
  const k = kpis(recs)
  assert.equal(k.voucher, 0)
  assert.equal(k.net, 26) // 10 + (18 − 2)
  assert.equal(k.gross - k.refunds - k.discounts, k.net)
})
