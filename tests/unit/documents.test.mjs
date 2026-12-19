// Quotations, invoices and bills: what each one changes, and that the money adds up.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { demoDb } = await import('../../src/core/demo.js')
const { stockOf } = await import('../../src/stock/levels.js')
const { balanceOf } = await import('../../src/customers/credit.js')
const { summarizeShift } = await import('../../src/money/shiftSummary.js')
const {
  saveDoc,
  issueInvoice,
  payInvoice,
  payBill,
  billFromQuote,
  billCashBlocked,
  docTotals,
  docProblems,
  cancelDoc,
} = await import('../../src/money/docRules.js')

const user = { id: 'e_owner', name: 'Owner' }
function shop() {
  const d = demoDb()
  d.settings.cashRounding = 0.05
  d.settings.cashNeedsShift = true
  d.shifts = [{ id: 'sh1', storeId: 'st_1', openedAt: Date.now() - 1000, startCash: 100, moves: [] }]
  return d
}
const malt = (d) => d.items.find((i) => i.barcode === '9556001000059')
const aisyah = (d) => d.customers.find((c) => /Aisyah/.test(c.name))
const doc = (d, kind, patch = {}) => ({
  kind,
  date: Date.now(),
  storeId: 'st_1',
  customerId: aisyah(d).id,
  to: {},
  lines: [{ itemId: malt(d).id, name: malt(d).name, qty: 10, price: 20 }],
  discount: 0,
  notes: '',
  ...patch,
})

test('a quotation changes nothing but itself, and becomes an invoice that is a sale on account', () => {
  const d = shop(),
    stock = stockOf(malt(d), 'st_1'),
    sales = d.receipts.length
  const q = saveDoc(d, doc(d, 'quote', { discount: 5 }), user)
  assert.equal(q.no, 'Q-00001')
  assert.equal(q.status, 'open')
  assert.equal(q.total, 195)
  assert.equal(stockOf(malt(d), 'st_1'), stock)
  assert.equal(d.receipts.length, sales)
  const before = balanceOf(d, aisyah(d).id)
  const inv = issueInvoice(d, { ...q, kind: 'invoice' }, user, { fromQuote: q })
  assert.equal(inv.no, 'INV-00001')
  assert.equal(inv.total, 195)
  assert.equal(inv.status, 'unpaid')
  assert.equal(stockOf(malt(d), 'st_1'), stock - 10, 'stock went out')
  const r = d.receipts.find((x) => x.id === inv.receiptId)
  assert.equal(r.total, 195)
  assert.equal(r.payments[0].type, 'Credit (hutang)')
  assert.equal(r.invoiceNo, 'INV-00001')
  assert.equal(balanceOf(d, aisyah(d).id), before + 195, 'on her hutang')
  assert.equal(d.documents.find((x) => x.id === q.id).status, 'invoiced')
  payInvoice(d, inv.id, { amount: 95, method: 'Bank transfer' }, user)
  assert.equal(d.documents.find((x) => x.id === inv.id).status, 'part')
  payInvoice(d, inv.id, { amount: 100, method: 'Cash' }, user)
  assert.equal(d.documents.find((x) => x.id === inv.id).status, 'paid')
  assert.equal(balanceOf(d, aisyah(d).id), before)
  assert.equal(summarizeShift(d, d.shifts[0]).expected, 100, 'Back Office payments are not in a till drawer')
})

test('a bill is a sale only once it is paid; cash goes into the open shift, rounded', () => {
  const d = shop(),
    stock = stockOf(malt(d), 'st_1')
  const b = saveDoc(
    d,
    doc(d, 'bill', {
      customerId: null,
      to: { name: 'Kedai Ah Seng' },
      lines: [{ itemId: malt(d).id, name: 'MALT', qty: 1, price: 21.92 }],
    }),
    user,
  )
  assert.equal(b.status, 'unpaid')
  assert.equal(stockOf(malt(d), 'st_1'), stock)
  payBill(d, b.id, 'Cash', user)
  assert.equal(stockOf(malt(d), 'st_1'), stock - 1)
  assert.equal(summarizeShift(d, d.shifts[0]).expected, 121.9)
  assert.equal(d.documents.find((x) => x.id === b.id).status, 'paid')
  d.shifts[0].closedAt = Date.now()
  assert.ok(billCashBlocked(d, b, 'Cash'))
  assert.ok(!billCashBlocked(d, b, 'Card'))
})

test('a quotation can become a bill; a cancelled one stays on the list', () => {
  const d = shop()
  const q = saveDoc(d, doc(d, 'quote'), user)
  const b = billFromQuote(d, q, user)
  assert.equal(b.kind, 'bill')
  assert.equal(b.no, 'BILL-00001')
  assert.equal(b.fromQuote, 'Q-00001')
  assert.equal(d.documents.find((x) => x.id === q.id).status, 'billed')
  cancelDoc(d, b.id, user, 'Customer changed mind')
  assert.equal(d.documents.length, 2)
  assert.equal(d.documents.find((x) => x.id === b.id).status, 'cancelled')
})

test('totals use item taxes and never let the discount go below zero; problems are named', () => {
  const d = shop()
  const t = docTotals(d, doc(d, 'quote', { discount: 500 }))
  assert.equal(t.total >= 0, true)
  assert.match(docProblems(d, doc(d, 'quote', { discount: 500 })).join(), /discount is more/)
  assert.match(docProblems(d, doc(d, 'invoice', { customerId: null, to: {} })).join(), /customer account/)
  const inv = issueInvoice(
    d,
    doc(d, 'invoice', { customerId: null, to: { name: 'Kedai Runcit Ali', phone: '013-1112222' } }),
    user,
  )
  assert.equal(
    d.customers.find((c) => c.id === inv.customerId).name,
    'Kedai Runcit Ali',
    'a new customer is added for the invoice',
  )
  assert.deepEqual(docProblems(d, doc(d, 'bill')), [])
})

test('only the owner and managers make documents; older data gives managers the right once', async () => {
  const { migrateMulti } = await import('../../src/core/data.js')
  const { DEFAULT_ROLES, can } = await import('../../src/core/perms.js')
  const db = { roles: structuredClone(DEFAULT_ROLES), settings: {} }
  assert.ok(can(db, { roleId: 'r_owner' }, 'bo.documents'))
  assert.ok(can(db, { roleId: 'r_manager' }, 'bo.documents'))
  assert.ok(!can(db, { roleId: 'r_cashier' }, 'bo.documents'))
  const old = demoDb()
  delete old.roles.find((r) => r.id === 'r_manager').boPerms.documents
  delete old.settings.permsV4
  migrateMulti(old)
  assert.equal(old.roles.find((r) => r.id === 'r_manager').boPerms.documents, true)
})
