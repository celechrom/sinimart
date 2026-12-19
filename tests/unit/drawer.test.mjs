// Money that moves through the cash drawer outside a sale: hutang payments, vouchers, bills paid from the drawer.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { seedDb } = await import('../../src/core/data.js')
const { summarizeShift } = await import('../../src/money/shiftSummary.js')
const { receiveCreditPayment, reverseCreditPayment, sellVouchers, saveExpense, payInOut } =
  await import('../../src/money/money.js')
const { openShiftOf, setTill } = await import('../../src/core/shifts.js')
const { balanceOf } = await import('../../src/customers/credit.js')

const user = { id: 'e1', name: 'Alieya' }
function shop() {
  const d = seedDb()
  d.shifts = [{ id: 'sh1', storeId: 'st_1', openedAt: Date.now() - 1000, startCash: 100, moves: [] }]
  d.customers = [{ id: 'c1', name: 'Aisyah', points: 0, visits: 0, spent: 0, creditLimit: 200 }]
  d.creditTx = [{ id: 't0', customerId: 'c1', type: 'charge', amount: 30, at: Date.now() - 500 }]
  return d
}
const drawer = (d) => summarizeShift(d, openShiftOf(d, 'st_1')).expected

test('a hutang payment in cash at the till goes into the drawer; one recorded in Back Office does not', () => {
  const d = shop(),
    aisyah = d.customers[0]
  receiveCreditPayment(d, { customer: aisyah, amount: 20, method: 'Cash', storeId: 'st_1', user })
  assert.equal(drawer(d), 120)
  assert.equal(balanceOf(d, 'c1'), 10)
  receiveCreditPayment(d, { customer: aisyah, amount: 10, method: 'Cash', storeId: 'all', user, drawer: false })
  assert.equal(drawer(d), 120)
  assert.equal(balanceOf(d, 'c1'), 0)
  assert.equal(d.creditTx.at(-1).storeId, null)
})

test('reversing a cash payment takes it out of the drawer, once', () => {
  const d = shop(),
    aisyah = d.customers[0]
  receiveCreditPayment(d, { customer: aisyah, amount: 20, method: 'Cash', storeId: 'st_1', user })
  const tx = d.creditTx.at(-1)
  reverseCreditPayment(d, { tx, customer: aisyah, storeId: 'st_1', user })
  reverseCreditPayment(d, { tx, customer: aisyah, storeId: 'st_1', user })
  assert.equal(drawer(d), 100)
  assert.equal(balanceOf(d, 'c1'), 30)
})

test('vouchers paid by card stay out of the drawer; cash ones are rounded to 5 sen', () => {
  const d = shop()
  d.settings.cashRounding = 0.05
  sellVouchers(d, { count: 2, value: 25, method: 'Card', storeId: 'st_1', user })
  assert.equal(drawer(d), 100)
  const list = sellVouchers(d, { count: 1, value: 10.02, method: 'Cash', storeId: 'st_1', user })
  assert.equal(list.length, 1)
  assert.equal(drawer(d), 110)
  assert.equal(d.vouchers.length, 3)
})

test('a bill paid from the drawer is a pay out, and editing the bill keeps the drawer right', () => {
  const d = shop()
  const row = { id: 'ex1', storeId: 'st_1', amount: 12.5, vendor: 'TNB', category: 'Electricity' }
  assert.match(saveExpense(d, { row: { ...row }, drawer: true, user }), /paid out of the drawer/)
  assert.equal(drawer(d), 87.5)
  saveExpense(d, { row: { ...d.expenses[0], amount: 15 }, drawer: true, user })
  assert.equal(drawer(d), 85)
  saveExpense(d, { row: { ...d.expenses[0] }, drawer: false, user })
  assert.equal(drawer(d), 100, 'paid another way after all')
  assert.equal(d.expenses.length, 1)
})

test('pay in and pay out', () => {
  const d = shop()
  payInOut(d, { shiftId: 'sh1', kind: 'in', amount: 10, note: 'Float', user })
  payInOut(d, {
    shiftId: 'sh1',
    kind: 'out',
    amount: 4,
    note: 'Plastic bags',
    user,
    approvedBy: { id: 'e2', name: 'Fariddy' },
  })
  assert.equal(drawer(d), 106)
  assert.equal(d.shifts[0].moves[1].approvedBy, 'e2')
  assert.match(d.auditLog.at(-1).detail, /approved by Fariddy/)
})
