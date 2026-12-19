// Quotations, invoices and bills for customers (owner and managers, in the Back Office).
// A quotation is paper only: prices offered, nothing changes. An invoice is a real sale on account: stock goes out
// of the shop, it counts in sales and the amount goes on the customer's hutang until they pay. A bill asks the
// customer to pay now; nothing changes until it is paid, then it becomes a sale like any other.
import { r2, uid, money, fmtDate, roundCash, fmtIso } from '../core/format'
import { calcTicket, buildReceipt, takeReceiptNo } from '../sales/ticket'
import { lineCost } from '../stock/stockRules'
import { recordSale, receiveCreditPayment, cashNeedsShift } from './money'
import { openShiftOf } from '../core/shifts'
import { CREDIT, isCashPay } from './payKinds'
import { nextDeviceNo, loadCfg } from '../core/cloud'
import { logAudit } from '../core/audit'
import { balanceOf } from '../customers/credit'
import { storeName, legalName, legalSsm } from '../core/model'

export const KINDS = {
  quote: { name: 'Quotation', plural: 'Quotations', prefix: 'Q' },
  invoice: { name: 'Invoice', plural: 'Invoices', prefix: 'INV' },
  bill: { name: 'Bill', plural: 'Bills', prefix: 'BILL' },
}
export const STATUS = {
  open: 'Open',
  invoiced: 'Invoiced',
  billed: 'Billed',
  unpaid: 'Unpaid',
  part: 'Part paid',
  paid: 'Paid',
  cancelled: 'Cancelled',
}

// the business details printed on every document (Back Office → the documents page → Business details)
export const docSettings = (db) => ({
  company: legalName(db.settings),
  ssm: legalSsm(db.settings),
  trade: db.settings.storeName || 'Sini Mart',
  sst: '',
  bankName: '',
  bankHolder: '',
  bankAcc: '',
  terms: 30,
  validDays: 14,
  footer: '',
  ...(db.settings.docs || {}),
})

// Q-00001, INV-00001, BILL-00001; with cloud sync each device numbers its own (Q-<device>-00001) so two never clash
export function nextDocNo(d, kind) {
  const p = KINDS[kind].prefix
  if (loadCfg()?.orgId) return `${p}-${nextDeviceNo('doc-' + kind)}`
  const used = new Set((d.documents || []).map((x) => x.no))
  let n = (d.settings.docNo?.[kind] || 0) + 1
  while (used.has(`${p}-${String(n).padStart(5, '0')}`)) n++
  d.settings.docNo = { ...(d.settings.docNo || {}), [kind]: n }
  return `${p}-${String(n).padStart(5, '0')}`
}

// Totals worked out the same way as at the till (item taxes, a discount never below zero), with the prices
// typed on the document: automatic promotions are not added.
export function docTotals(db, doc) {
  const lines = (doc.lines || []).map((l, k) => ({
    key: l.key || 'l' + k,
    itemId: l.itemId || null,
    name: l.name,
    price: r2(Number(l.price) || 0),
    qty: Number(l.qty) || 0,
    discountIds: [],
    noPromo: true,
    taxIds: l.itemId ? db.items.find((i) => i.id === l.itemId)?.taxIds || [] : [],
    ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}),
  }))
  const disc = r2(Number(doc.discount) || 0)
  const withDisc =
    disc > 0
      ? { ...db, discounts: [...db.discounts, { id: '__doc', name: 'Discount', type: 'amount', value: disc }] }
      : db
  return calcTicket({ lines, discountIds: disc > 0 ? ['__doc'] : [], customerId: doc.customerId }, withDisc, {
    storeId: doc.storeId,
  })
}

// what is wrong with a document before it can be saved (empty = fine)
export function docProblems(db, doc) {
  const p = []
  if (!doc.lines?.length) p.push('Add at least one item')
  for (const l of doc.lines || []) {
    if (!String(l.name || '').trim()) p.push('Every line needs a name')
    else if (!(Number(l.qty) > 0)) p.push(`${l.name}: quantity above 0`)
    else if (l.price === '' || !(Number(l.price) >= 0)) p.push(`${l.name}: type the price`)
  }
  if (!doc.customerId && !String(doc.to?.name || '').trim())
    p.push(
      doc.kind === 'invoice'
        ? 'An invoice goes on a customer account: choose the customer, or type a new one'
        : 'Who is it for? Choose a customer or type a name',
    )
  if (!doc.storeId) p.push('Choose the shop')
  const t = (doc.lines || []).length ? docTotals(db, doc) : null
  if (t && Number(doc.discount) > t.subtotal) p.push('The discount is more than the items')
  return [...new Set(p)]
}

// the customer it is for, as printed: a saved customer, or the name typed on the document
export function docTo(db, doc) {
  const c = doc.customerId && db.customers.find((x) => x.id === doc.customerId)
  return c
    ? {
        name: c.name,
        company: doc.to?.company || c.company || '',
        phone: c.phone || '',
        email: c.email || '',
        address: doc.to?.address || c.address || '',
      }
    : { name: '', company: '', phone: '', email: '', address: '', ...(doc.to || {}) }
}

const receiptLines = (db, t) => t.lines.map((l) => ({ ...l, cost: lineCost(db, l) }))
const number = (d) => (loadCfg()?.orgId ? nextDeviceNo('receipt') : takeReceiptNo(d))

// save a quotation or a bill (new or edited). Returns the saved document.
export function saveDoc(d, doc, user) {
  d.documents = d.documents || []
  const old = d.documents.find((x) => x.id === doc.id)
  const row = { ...doc, total: docTotals(d, doc).total, updatedAt: Date.now(), updatedBy: user.id }
  if (!old)
    Object.assign(row, {
      id: uid('doc_'),
      no: nextDocNo(d, doc.kind),
      createdAt: Date.now(),
      createdBy: user.id,
      status: doc.kind === 'quote' ? 'open' : 'unpaid',
      paid: 0,
      payments: [],
    })
  if (old) Object.assign(old, row)
  else d.documents.push(row)
  return old || row
}

// an invoice: saved and sold on the customer's account in one go. Returns the document.
export function issueInvoice(d, doc, user, { fromQuote } = {}) {
  d.documents = d.documents || []
  // someone new: they become a customer, so the invoice can go on their account
  if (!doc.customerId) {
    const to = doc.to || {}
    const c = {
      id: uid('cu_'),
      name: String(to.name).trim(),
      phone: String(to.phone || '').trim(),
      email: String(to.email || '').trim(),
      company: String(to.company || '').trim(),
      address: String(to.address || '').trim(),
      points: 0,
      visits: 0,
      spent: 0,
      creditLimit: 0,
      note: '',
      createdAt: Date.now(),
    }
    d.customers.push(c)
    doc = { ...doc, customerId: c.id }
  }
  const t = docTotals(d, doc)
  const no = nextDocNo(d, 'invoice')
  const lines = receiptLines(d, t)
  const receipt = buildReceipt({
    no: 0,
    date: Date.now(),
    lines,
    calc: t,
    customerId: doc.customerId,
    employeeId: user.id,
    payments: [{ type: CREDIT, amount: t.total }],
    storeId: doc.storeId,
    shiftId: null,
    extra: { invoiceNo: no, ...(doc.ref ? { ref: doc.ref } : {}) },
  })
  recordSale(d, {
    receipt,
    lines,
    ticket: { customerId: doc.customerId },
    payments: receipt.payments,
    ptsUsed: 0,
    pointsEarned: 0,
    storeId: doc.storeId,
    user,
    number,
  })
  const row = {
    ...doc,
    id: uid('doc_'),
    kind: 'invoice',
    no,
    total: t.total,
    status: 'unpaid',
    paid: 0,
    payments: [],
    receiptId: receipt.id,
    receiptNo: receipt.no,
    createdAt: Date.now(),
    createdBy: user.id,
    ...(fromQuote ? { fromQuote: fromQuote.no } : {}),
  }
  d.documents.push(row)
  if (fromQuote) {
    const q = d.documents.find((x) => x.id === fromQuote.id)
    if (q) {
      q.status = 'invoiced'
      q.toDoc = row.no
    }
  }
  logAudit(d, {
    type: 'invoice',
    storeId: doc.storeId,
    employeeId: user.id,
    detail: `${no} · ${docTo(d, doc).name} · receipt #${receipt.no}`,
    amount: t.total,
  })
  return row
}

// a payment against an invoice: the customer's hutang goes down (recorded in the Back Office, not in a drawer)
export function payInvoice(d, docId, { amount, method }, user) {
  const doc = d.documents.find((x) => x.id === docId)
  const customer = d.customers.find((c) => c.id === doc.customerId)
  receiveCreditPayment(d, { customer, amount, method, storeId: doc.storeId, user, drawer: false })
  doc.payments = [...(doc.payments || []), { at: Date.now(), amount, method, by: user.id }]
  doc.paid = r2((doc.paid || 0) + amount)
  doc.status = doc.paid >= doc.total - 0.004 ? 'paid' : 'part'
}

// a bill paid: it becomes a sale. Cash goes into the shop's open shift (rounded to 5 sen like any cash sale).
export function payBill(d, docId, method, user) {
  const doc = d.documents.find((x) => x.id === docId)
  const t = docTotals(d, doc)
  const cash = isCashPay(d.settings, method)
  const due = cash ? roundCash(t.total, d.settings.cashRounding) : t.total
  const lines = receiptLines(d, t)
  const receipt = buildReceipt({
    no: 0,
    date: Date.now(),
    lines,
    calc: t,
    customerId: doc.customerId || null,
    employeeId: user.id,
    payments: [{ type: method, amount: due, tendered: due }],
    rounding: r2(due - t.total),
    storeId: doc.storeId,
    shiftId: openShiftOf(d, doc.storeId)?.id || null,
    extra: { billNo: doc.no },
  })
  recordSale(d, {
    receipt,
    lines,
    ticket: { customerId: doc.customerId || null },
    payments: receipt.payments,
    ptsUsed: 0,
    pointsEarned: 0,
    storeId: doc.storeId,
    user,
    number,
  })
  Object.assign(doc, {
    status: 'paid',
    paid: due,
    total: t.total,
    payments: [{ at: Date.now(), amount: due, method, by: user.id }],
    receiptId: receipt.id,
    receiptNo: receipt.no,
  })
  return receipt
}
// cash for a bill needs an open shift at that shop (Settings), like any cash sale
export const billCashBlocked = (db, doc, method) => isCashPay(db.settings, method) && cashNeedsShift(db, doc.storeId)

// a quotation turned into a bill (an invoice is made with issueInvoice(..., { fromQuote }))
export function billFromQuote(d, quote, user) {
  const { id: _i, no: _n, status: _s, validUntil: _v, createdAt: _c, createdBy: _b, toDoc: _t, ...rest } = quote
  const bill = saveDoc(d, { ...rest, kind: 'bill', date: Date.now(), fromQuote: quote.no }, user)
  const q = d.documents.find((x) => x.id === quote.id)
  if (q) {
    q.status = 'billed'
    q.toDoc = bill.no
  }
  return bill
}

export function cancelDoc(d, docId, user, why) {
  const doc = d.documents.find((x) => x.id === docId)
  doc.status = 'cancelled'
  doc.cancelledAt = Date.now()
  doc.cancelledBy = user.id
  doc.cancelReason = why || ''
  logAudit(d, {
    type: 'doc_cancelled',
    storeId: doc.storeId,
    employeeId: user.id,
    detail: `${doc.no}${why ? ' — ' + why : ''}`,
    amount: doc.total || 0,
  })
}

// hutang after an invoice, and whether it goes over the customer's limit
export function creditAfter(db, customerId, amount) {
  const c = db.customers.find((x) => x.id === customerId)
  const after = r2(balanceOf(db, customerId) + amount)
  return {
    after,
    limit: Number(c?.creditLimit) || 0,
    over: !!c && Number(c.creditLimit) > 0 && after > Number(c.creditLimit),
  }
}

// the document as text, for WhatsApp
export function docText(db, doc) {
  const s = docSettings(db),
    m = (n) => money(n, db.settings),
    t = docTotals(db, doc),
    to = docTo(db, doc)
  const k = KINDS[doc.kind]
  const L = [
    `*${s.company}${s.ssm ? ' (' + s.ssm + ')' : ''}*`,
    `Trade mark: ${s.trade}`,
    `*${k.name} ${doc.no || ''}*`.replace(/ \*$/, '*'),
    `Date: ${fmtDate(doc.date || Date.now())}${doc.kind === 'quote' && doc.validUntil ? ' · valid until ' + fmtIso(doc.validUntil) : ''}${doc.kind === 'invoice' && doc.dueDate ? ' · due ' + fmtIso(doc.dueDate) : ''}`,
    `To: ${[to.name, to.company].filter(Boolean).join(', ')}`,
    '',
  ]
  for (const l of t.lines) L.push(`${l.qty} × ${l.name} @ ${m(l.price)} = ${m(l.gross)}`)
  L.push('')
  if (t.discountTotal) L.push(`Discount: -${m(t.discountTotal)}`)
  if (t.taxAdded) L.push(`Tax: ${m(t.taxAdded)}`)
  L.push(`*Total: ${m(t.total)}*`)
  if (doc.kind === 'invoice' && doc.paid > 0) L.push(`Paid: ${m(doc.paid)} · Balance: ${m(r2(t.total - doc.paid))}`)
  if (doc.kind !== 'quote' && s.bankAcc)
    L.push('', `Pay to: ${[s.bankName, s.bankHolder, s.bankAcc].filter(Boolean).join(' · ')}`)
  if (doc.notes) L.push('', doc.notes)
  L.push('', storeName(db, doc.storeId))
  return L.join('\n')
}
