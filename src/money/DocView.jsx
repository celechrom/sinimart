// One quotation, invoice or bill opened: print or PDF, send, make the invoice, take payment, cancel.
import { money, openExternal, waLink, isoDay, addDays, r2, fmtDate } from '../core/format'
import {
  docTotals,
  docTo,
  creditAfter,
  issueInvoice,
  KINDS,
  docText,
  cancelDoc,
  docSettings,
  billFromQuote,
  billCashBlocked,
  payInvoice,
  payBill,
} from './docRules'
import { fmtQty } from '../items/units'
import { askConfirm, toast, Modal, printA4, Field } from '../core/ui'
import { useState } from 'react'
import { askReason } from '../staff/ManagerPin'
import { severalOpen, manyTills } from '../core/shifts'
import { isCashPay } from './payKinds'
import { shareDocPdf } from './docPdf'
import { DocPaper } from './DocPaper'
import { Printer, MessageCircle, Trash2, Pencil, FileClock, FileCheck, Wallet } from 'lucide-react'
import { storeName } from '../core/shops'
import { viewItems } from '../items/catalog'

// an iPhone / iPad (also as a Home Screen app) cannot print a page the way a computer does: its Print button shares a PDF file
const phoneApp = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

// one question before an invoice is issued: it is a sale and goes on the customer's account
export async function makeInvoice(db, setDb, user, doc, fromQuote) {
  const s = db.settings,
    m = (n) => money(n, s)
  const t = docTotals(db, doc),
    to = docTo(db, doc)
  const credit = doc.customerId ? creditAfter(db, doc.customerId, t.total) : { after: t.total, limit: 0, over: false }
  const shop = viewItems(db, doc.storeId)
  const short = doc.lines
    .filter((l) => l.itemId)
    .map((l) => {
      const it = shop.find((i) => i.id === l.itemId)
      const need = (Number(l.qty) || 0) * (l.unitQty || 1)
      return it?.trackStock && it.stock < need ? `${it.name}: ${fmtQty(it, Math.max(0, it.stock))} at this shop` : null
    })
    .filter(Boolean)
  const ok = await askConfirm(
    <>
      <b>Issue this invoice for {m(t.total)}?</b>
      <p>
        It is a sale: the stock goes out of {storeName(db, doc.storeId)} and {m(t.total)} goes on {to.name}'s account
        {doc.customerId ? '' : ' (added as a new customer)'}. Hutang after this: <b>{m(credit.after)}</b>
        {credit.limit ? ` (limit ${m(credit.limit)})` : ''}.
      </p>
      {credit.over && <p style={{ color: 'var(--danger)' }}>This is over {to.name}'s credit limit.</p>}
      {short.length > 0 && (
        <p style={{ color: 'var(--danger)' }}>Not enough stock: {short.join(', ')}. Stock will go below zero.</p>
      )}
      <p className="small muted">
        An issued invoice can't be changed. To correct it later, refund the receipt in Receipts.
      </p>
    </>,
    { ok: 'ISSUE INVOICE' },
  )
  if (!ok) return null
  let made = null
  setDb((d) => {
    made = issueInvoice(d, { ...doc, date: Date.now() }, user, fromQuote ? { fromQuote } : {})
    return d
  })
  toast(`Invoice ${made.no} issued`)
  return made
}

// One document: preview and what can be done with it
export function DocView({ db, setDb, user, doc, onClose, onEdit, onOpen }) {
  const s = db.settings,
    m = (n) => money(n, s),
    k = KINDS[doc.kind]
  const [pay, setPay] = useState(null)
  const to = docTo(db, doc)
  const send = () => openExternal(waLink(to.phone || '', docText(db, doc)))
  const cancel = async () => {
    const why = await askReason({
      title: `Cancel ${k.name.toLowerCase()} ${doc.no}?`,
      why: 'It stays on the list, marked cancelled.',
      options: ['Customer changed their mind', 'Made by mistake', 'Prices changed'],
      ok: 'CANCEL IT',
    })
    if (!why) return
    setDb((d) => {
      cancelDoc(d, doc.id, user, why)
      return d
    })
    toast(`${doc.no} cancelled`)
  }
  const toInvoice = async () => {
    const { id: _i, no: _n, status: _s, createdAt: _c, createdBy: _b, toDoc: _t, ...rest } = doc
    const made = await makeInvoice(
      db,
      setDb,
      user,
      { ...rest, kind: 'invoice', dueDate: isoDay(addDays(Date.now(), Number(docSettings(db).terms) || 30)) },
      doc,
    )
    if (made) onOpen(made.id)
  }
  const toBill = async () => {
    if (
      !(await askConfirm(
        <>
          <b>Make a bill from {doc.no}?</b>
          <p>The customer pays it now; nothing changes until it is paid.</p>
        </>,
        { ok: 'MAKE BILL' },
      ))
    )
      return
    let b = null
    setDb((d) => {
      b = billFromQuote(d, doc, user)
      return d
    })
    toast(`Bill ${b.no} made`)
    onOpen(b.id)
  }
  const unpaid = ['unpaid', 'part'].includes(doc.status)
  const left = r2((doc.total || 0) - (doc.paid || 0))
  const methods = doc.kind === 'invoice' ? [...new Set([...s.paymentTypes, 'Bank transfer', 'Cheque'])] : s.paymentTypes
  const payErr = !pay
    ? ''
    : doc.kind === 'invoice' && !(Number(pay.amount) > 0)
      ? 'Type the amount'
      : doc.kind === 'invoice' && Number(pay.amount) > left + 0.004
        ? `At most ${m(left)} (what is left)`
        : doc.kind === 'bill' && billCashBlocked(db, doc, pay.method)
          ? severalOpen(db, doc.storeId)
            ? manyTills(db, doc.storeId) + '. Or choose another way to pay.'
            : `Open a shift at ${storeName(db, doc.storeId)} first — cash is counted in the shift. Or choose another way to pay.`
          : ''
  const savePay = async () => {
    if (payErr) return
    if (doc.kind === 'invoice') {
      const amt = r2(Number(pay.amount))
      if (
        !(await askConfirm(
          <>
            <b>
              Record {m(amt)} paid by {pay.method} for {doc.no}?
            </b>
            <p>
              {to.name}'s hutang goes down by {m(amt)}.
            </p>
          </>,
          { ok: 'YES, PAID' },
        ))
      )
        return
      setDb((d) => {
        payInvoice(d, doc.id, { amount: amt, method: pay.method }, user)
        return d
      })
      toast('Payment recorded')
    } else {
      if (
        !(await askConfirm(
          <>
            <b>
              {doc.no} paid by {pay.method}?
            </b>
            <p>
              It becomes a sale at {storeName(db, doc.storeId)}: the stock goes out
              {isCashPay(s, pay.method) ? ' and the cash goes into the open shift' : ''}.
            </p>
          </>,
          { ok: 'YES, PAID' },
        ))
      )
        return
      let r = null
      setDb((d) => {
        r = payBill(d, doc.id, pay.method, user)
        return d
      })
      toast(`Paid — receipt #${r.no}`)
    }
    setPay(null)
  }
  return (
    <Modal
      wide
      title={`${k.name} ${doc.no}`}
      onClose={onClose}
      footer={
        <>
          <button
            className="btn"
            onClick={() => {
              const name = [doc.no, to.name].filter(Boolean).join(' ')
              if (phoneApp()) shareDocPdf(db, doc, name)
              else printA4(<DocPaper db={db} doc={doc} />, name)
            }}
          >
            <Printer size={16} />
            Print / PDF
          </button>
          <button className="btn" onClick={send}>
            <MessageCircle size={16} />
            WhatsApp
          </button>
          <div style={{ flex: 1 }} />
          {doc.kind !== 'invoice' && ['open', 'unpaid'].includes(doc.status) && (
            <button className="btn ghost danger" onClick={cancel}>
              <Trash2 size={16} />
              Cancel {k.name.toLowerCase()}
            </button>
          )}
          {doc.kind !== 'invoice' && ['open', 'unpaid'].includes(doc.status) && (
            <button className="btn" onClick={onEdit}>
              <Pencil size={16} />
              Edit
            </button>
          )}
          {doc.kind === 'quote' && doc.status === 'open' && (
            <>
              <button className="btn" onClick={toBill}>
                <FileClock size={16} />
                Make bill
              </button>
              <button className="btn primary" onClick={toInvoice}>
                <FileCheck size={16} />
                Make invoice
              </button>
            </>
          )}
          {doc.kind !== 'quote' && unpaid && !pay && (
            <button
              className="btn primary"
              onClick={() =>
                setPay({
                  method: doc.kind === 'invoice' ? 'Bank transfer' : s.paymentTypes[0],
                  amount: doc.kind === 'invoice' ? String(left) : '',
                })
              }
            >
              <Wallet size={16} />
              {doc.kind === 'invoice' ? 'Record payment' : 'Mark paid'}
            </button>
          )}
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 8 }}>
        {storeName(db, doc.storeId)}
        {doc.fromQuote ? ` · from quotation ${doc.fromQuote}` : ''}
        {doc.toDoc ? ` · became ${doc.toDoc}` : ''}
        {doc.receiptNo ? ` · receipt #${doc.receiptNo}` : ''}
        {doc.status === 'cancelled' && doc.cancelReason ? ` · cancelled: ${doc.cancelReason}` : ''}
      </div>
      {pay && (
        <div className="card card-pad" style={{ marginBottom: 12 }}>
          <div className="row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {doc.kind === 'invoice' && (
              <Field label={`Amount (left: ${m(left)})`} error={pay.amount !== '' ? payErr : ''}>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  inputMode="decimal"
                  value={pay.amount}
                  onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                />
              </Field>
            )}
            <Field label="Paid by" error={doc.kind === 'bill' ? payErr : ''}>
              <select className="input" value={pay.method} onChange={(e) => setPay({ ...pay, method: e.target.value })}>
                {methods.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <div className="row" style={{ marginBottom: 14 }}>
              <button className="btn" onClick={() => setPay(null)}>
                Back
              </button>
              <button className="btn primary" disabled={!!payErr} onClick={savePay}>
                SAVE
              </button>
            </div>
          </div>
          {doc.kind === 'invoice' && (
            <div className="small muted">Recorded in the Back Office: it is not counted in a till's cash drawer.</div>
          )}
        </div>
      )}
      {doc.payments?.length > 0 && doc.kind === 'invoice' && (
        <div className="small" style={{ marginBottom: 10 }}>
          {doc.payments.map((p, i) => (
            <div key={i}>
              {fmtDate(p.at)} · {p.method} · {m(p.amount)}
            </div>
          ))}
        </div>
      )}
      <div className="doc-preview" tabIndex={0} role="region" aria-label="How the document looks">
        <DocPaper db={db} doc={doc} />
      </div>
    </Modal>
  )
}
