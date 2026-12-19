// Back Office → Quotations, Invoices, Bills (owner and managers). The rules are in docRules.js.
import { useMemo, useState } from 'react'
import {
  Plus,
  Printer,
  MessageCircle,
  Pencil,
  Trash2,
  X,
  FileCheck,
  FileClock,
  Wallet,
  Building2,
  Search,
} from 'lucide-react'
import { money, r2, fmtDate, fmtIso, isoDay, addDays, waLink, openExternal, rightNow } from '../core/format'
import { Modal, Field, toast, askConfirm, printA4, rowButton } from '../core/ui'
import { ALL, storeName, viewItems, can } from '../core/model'
import { unitsOf, fmtQty } from '../items/units'
import { useStore } from '../core/store'
import { askReason } from '../staff/ManagerPin'
import { searchItems, findCode } from '../items/catalog'
import { isCashPay } from './payKinds'
import { severalOpen, manyTills } from '../core/shifts'
import { shareDocPdf } from './docPdf'
import {
  KINDS,
  STATUS,
  docSettings,
  docTotals,
  docProblems,
  docTo,
  docText,
  saveDoc,
  issueInvoice,
  payInvoice,
  payBill,
  billFromQuote,
  billCashBlocked,
  cancelDoc,
  creditAfter,
} from './docRules'

// an iPhone / iPad (also as a Home Screen app) cannot print a page the way a computer does: its Print button shares a PDF file
const phoneApp = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export const Quotations = (p) => <DocumentsPage {...p} kind="quote" />
export const Invoices = (p) => <DocumentsPage {...p} kind="invoice" />
export const Bills = (p) => <DocumentsPage {...p} kind="bill" />

const INTRO = {
  quote: 'Prices offered to a customer. Nothing changes until it becomes an invoice or a bill.',
  invoice: "A sale on the customer's account: the stock goes out and the amount goes on their hutang until they pay.",
  bill: "For the customer to pay now. When it is paid it becomes a sale; cash goes into the shop's open shift.",
}
const FILTERS = {
  quote: [
    ['all', 'All'],
    ['open', 'Open'],
    ['done', 'Invoiced / billed'],
    ['cancelled', 'Cancelled'],
  ],
  invoice: [
    ['all', 'All'],
    ['unpaid', 'Not paid yet'],
    ['paid', 'Paid'],
  ],
  bill: [
    ['all', 'All'],
    ['unpaid', 'Unpaid'],
    ['paid', 'Paid'],
    ['cancelled', 'Cancelled'],
  ],
}
// a price for a box: 21.90, or empty when the item has no fixed price
const p2 = (v) => (v === '' || v == null || isNaN(Number(v)) ? '' : Number(v).toFixed(2))
const inFilter = (d, f) =>
  f === 'all' ||
  (f === 'done'
    ? ['invoiced', 'billed'].includes(d.status)
    : f === 'unpaid'
      ? ['unpaid', 'part'].includes(d.status)
      : d.status === f)
const overdue = (d) =>
  d.kind === 'invoice' && ['unpaid', 'part'].includes(d.status) && d.dueDate && d.dueDate < isoDay(Date.now())
const badge = (d) =>
  overdue(d)
    ? 'red'
    : {
        open: 'amber',
        unpaid: 'amber',
        part: 'amber',
        paid: 'green',
        invoiced: 'green',
        billed: 'green',
        cancelled: '',
      }[d.status] || ''

function DocumentsPage({ db, setDb, user, kind }) {
  const s = db.settings,
    m = (n) => money(n, s),
    k = KINDS[kind]
  const { storeId } = useStore()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [edit, setEdit] = useState(null)
  const [viewId, setViewId] = useState(null)
  const [details, setDetails] = useState(false)
  const ds = docSettings(db)
  const mine = (db.documents || []).filter((d) => d.kind === kind && (storeId === ALL || d.storeId === storeId))
  const list = mine
    .filter((d) => inFilter(d, filter))
    .filter((d) => {
      const t = q.trim().toLowerCase()
      if (!t) return true
      const to = docTo(db, d)
      return [d.no, to.name, to.company, to.phone].some((x) =>
        String(x || '')
          .toLowerCase()
          .includes(t),
      )
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  const unpaid = mine.filter((d) => ['unpaid', 'part'].includes(d.status))
  const owed = r2(unpaid.reduce((t, d) => t + (d.total || 0) - (d.paid || 0), 0))
  const late = unpaid.filter(overdue)
  const blank = () => {
    const shop = storeId !== ALL ? storeId : db.stores[0]?.id
    return {
      kind,
      date: Date.now(),
      storeId: shop,
      customerId: null,
      to: { name: '', company: '', phone: '', address: '' },
      lines: [],
      discount: '',
      notes: '',
      validUntil: isoDay(addDays(Date.now(), Number(ds.validDays) || 14)),
      dueDate: isoDay(addDays(Date.now(), Number(ds.terms) || 30)),
    }
  }
  const view = viewId && (db.documents || []).find((d) => d.id === viewId)
  return (
    <div>
      <div className="toolbar" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <b style={{ fontSize: 17 }}>{k.plural}</b>
          <div className="muted small">{INTRO[kind]}</div>
        </div>
        {can(db, user, 'bo.settings') && (
          <button className="btn" onClick={() => setDetails(true)}>
            <Building2 size={16} />
            Business details
          </button>
        )}
        <button className="btn primary" onClick={() => setEdit(blank())}>
          <Plus size={18} />
          NEW {k.name.toUpperCase()}
        </button>
      </div>
      {kind !== 'quote' && (
        <div className="card kpis">
          <div className="kpi">
            <div className="l">Not paid yet</div>
            <div className="v">{m(owed)}</div>
            <div className="small muted">
              {unpaid.length} {unpaid.length === 1 ? k.name.toLowerCase() : k.plural.toLowerCase()}
            </div>
          </div>
          {kind === 'invoice' && (
            <div className="kpi">
              <div className="l">Past the due date</div>
              <div className="v" style={{ color: late.length ? 'var(--danger)' : undefined }}>
                {m(r2(late.reduce((t, d) => t + d.total - (d.paid || 0), 0)))}
              </div>
              <div className="small muted">
                {late.length} invoice{late.length === 1 ? '' : 's'}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="toolbar">
        <div className="seg" role="tablist">
          {FILTERS[kind].map(([v, l]) => (
            <button
              key={v}
              role="tab"
              aria-selected={filter === v}
              className={filter === v ? 'on' : ''}
              onClick={() => setFilter(v)}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="search-wrap" style={{ flex: 1, minWidth: 180, position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            aria-label={'Search ' + k.plural.toLowerCase()}
            placeholder="Number, customer, phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>No.</th>
              <th>Date</th>
              <th>For</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th className="num">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((d) => {
              const to = docTo(db, d)
              return (
                <tr key={d.id} className="click" {...rowButton(() => setViewId(d.id))}>
                  <td>
                    <b>{d.no}</b>
                  </td>
                  <td>{fmtDate(d.date || d.createdAt)}</td>
                  <td className="wrap-words">
                    {to.name}
                    {to.company ? <div className="small muted">{to.company}</div> : null}
                  </td>
                  {storeId === ALL && <td className="hide-sm">{storeName(db, d.storeId)}</td>}
                  <td className="num">
                    {m(d.total || 0)}
                    {d.status === 'part' ? <div className="small muted">paid {m(d.paid)}</div> : null}
                  </td>
                  <td>
                    <span className={'badge ' + badge(d)}>{overdue(d) ? 'Overdue' : STATUS[d.status] || d.status}</span>
                    {d.kind === 'quote' && d.status === 'open' && d.validUntil && d.validUntil < isoDay(rightNow()) ? (
                      <div className="small muted">expired</div>
                    ) : null}
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={6} className="empty">
                  {mine.length
                    ? 'Nothing matches'
                    : `No ${k.plural.toLowerCase()} yet — press NEW ${k.name.toUpperCase()}`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && <DocEditor db={db} doc0={edit} onClose={() => setEdit(null)} onSave={(doc) => save(doc)} />}
      {view && (
        <DocView
          db={db}
          setDb={setDb}
          user={user}
          doc={view}
          onClose={() => setViewId(null)}
          onEdit={() => {
            setEdit({ ...view, discount: view.discount || '' })
            setViewId(null)
          }}
          onOpen={setViewId}
        />
      )}
      {details && <BusinessDetails db={db} setDb={setDb} onClose={() => setDetails(false)} />}
    </div>
  )

  async function save(doc) {
    if (doc.kind === 'invoice') {
      const made = await makeInvoice(db, setDb, user, doc)
      if (made) {
        setEdit(null)
        setViewId(made.id)
      }
      return
    }
    // id and number are taken inside the change: a record that already existed can't be read after it
    let saved = null
    setDb((d) => {
      const { id, no } = saveDoc(d, doc, user)
      saved = { id, no }
      return d
    })
    setEdit(null)
    setViewId(saved.id)
    toast(`${KINDS[doc.kind].name} ${saved.no} saved`)
  }
}

// one question before an invoice is issued: it is a sale and goes on the customer's account
async function makeInvoice(db, setDb, user, doc, fromQuote) {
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

// The document on paper (screen preview, print, PDF)
export function DocPaper({ db, doc }) {
  const s = db.settings,
    m = (n) => money(n, s),
    ds = docSettings(db),
    k = KINDS[doc.kind]
  const t = docTotals(db, doc),
    to = docTo(db, doc),
    shop = db.stores.find((x) => x.id === doc.storeId) || {}
  const balance = r2(t.total - (doc.paid || 0))
  return (
    <div className="doc-paper">
      <div className="doc-head">
        <div>
          <div className="doc-company">{ds.company}</div>
          <div className="small">
            Trade mark: <b>{ds.trade}</b>
          </div>
          {(ds.ssm || ds.sst) && (
            <div className="small">
              {[ds.ssm && `Reg. no. ${ds.ssm}`, ds.sst && `SST no. ${ds.sst}`].filter(Boolean).join(' · ')}
            </div>
          )}
          <div className="small">
            {shop.name}
            {shop.address ? (
              <>
                <br />
                {shop.address}
              </>
            ) : null}
            {shop.phone ? (
              <>
                <br />
                Tel: {shop.phone}
              </>
            ) : null}
          </div>
        </div>
        <div className="doc-title">
          <div className="doc-kind">{k.name.toUpperCase()}</div>
          <table>
            <tbody>
              <tr>
                <td>No.</td>
                <td>
                  <b>{doc.no || '(new)'}</b>
                </td>
              </tr>
              <tr>
                <td>Date</td>
                <td>{fmtDate(doc.date || doc.createdAt || rightNow())}</td>
              </tr>
              {doc.kind === 'quote' && doc.validUntil && (
                <tr>
                  <td>Valid until</td>
                  <td>{fmtIso(doc.validUntil)}</td>
                </tr>
              )}
              {doc.kind === 'invoice' && doc.dueDate && (
                <tr>
                  <td>Due date</td>
                  <td>{fmtIso(doc.dueDate)}</td>
                </tr>
              )}
              {doc.ref && (
                <tr>
                  <td>Your ref.</td>
                  <td>{doc.ref}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="doc-to">
        <div className="doc-label">{doc.kind === 'quote' ? 'Quotation for' : 'Bill to'}</div>
        <b>{to.name}</b>
        {to.company && <div>{to.company}</div>}
        {to.address && <div className="pre">{to.address}</div>}
        {to.phone && <div>Tel: {to.phone}</div>}
        {to.email && <div>{to.email}</div>}
      </div>
      <table className="doc-lines">
        <thead>
          <tr>
            <th style={{ width: 28 }}>#</th>
            <th>Item</th>
            <th className="num">Qty</th>
            <th className="num">Unit price</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{l.name}</td>
              <td className="num">{l.qty}</td>
              <td className="num">{m(l.price)}</td>
              <td className="num">{m(l.gross)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="doc-sum">
        <tbody>
          <tr>
            <td>Subtotal</td>
            <td className="num">{m(t.subtotal)}</td>
          </tr>
          {t.discountTotal > 0 && (
            <tr>
              <td>Discount</td>
              <td className="num">-{m(t.discountTotal)}</td>
            </tr>
          )}
          {t.taxBreak.map((x) => (
            <tr key={x.id}>
              <td>
                {x.name} {x.rate}%{x.inclusive ? ' (included)' : ''}
              </td>
              <td className="num">{m(x.amount)}</td>
            </tr>
          ))}
          <tr className="doc-total">
            <td>Total</td>
            <td className="num">{m(t.total)}</td>
          </tr>
          {doc.paid > 0 && doc.kind === 'invoice' && (
            <>
              <tr>
                <td>Paid</td>
                <td className="num">-{m(doc.paid)}</td>
              </tr>
              <tr className="doc-total">
                <td>Balance due</td>
                <td className="num">{m(balance)}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {doc.notes && <div className="doc-notes pre">{doc.notes}</div>}
      {doc.kind !== 'quote' && (ds.bankAcc || ds.bankName) && (
        <div className="doc-notes">
          <b>Payment</b>
          <br />
          {[ds.bankName, ds.bankHolder].filter(Boolean).join(' · ')}
          {ds.bankAcc ? <> · Account {ds.bankAcc}</> : null}
          <br />
          Please quote {doc.no || 'the number above'} with your payment.
        </div>
      )}
      {doc.kind === 'quote' && (
        <div className="doc-notes">
          Prices are valid until {fmtIso(doc.validUntil) || 'the date above'}, subject to stock.
        </div>
      )}
      {doc.status === 'paid' && <div className="doc-stamp">PAID</div>}
      {doc.status === 'cancelled' && <div className="doc-stamp void">CANCELLED</div>}
      <div className="doc-foot">
        {ds.footer ? <div className="pre">{ds.footer}</div> : null}This document is computer generated; no signature is
        needed.
      </div>
    </div>
  )
}

// One document: preview and what can be done with it
function DocView({ db, setDb, user, doc, onClose, onEdit, onOpen }) {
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

// Making or changing a quotation, bill or invoice
function DocEditor({ db, doc0, onClose, onSave }) {
  const s = db.settings,
    m = (n) => money(n, s),
    k = KINDS[doc0.kind]
  const [f, setF] = useState(doc0)
  const [find, setFind] = useState('')
  const [who, setWho] = useState('')
  const [newCust, setNewCust] = useState(!doc0.customerId && !!doc0.to?.name)
  const shop = useMemo(
    () => viewItems(db, f.storeId).filter((i) => !i.hasVariants && i.available !== false),
    [db, f.storeId],
  )
  const matches = searchItems(shop, find, 8)
  const custMatches = who.trim()
    ? db.customers
        .filter((c) =>
          [c.name, c.phone, c.company].some((x) =>
            String(x || '')
              .toLowerCase()
              .includes(who.trim().toLowerCase()),
          ),
        )
        .slice(0, 6)
    : []
  const cust = f.customerId && db.customers.find((c) => c.id === f.customerId)
  const setTo = (p) => setF({ ...f, to: { ...(f.to || {}), ...p } })
  const lineName = (it, u) =>
    u && u.id !== 'base'
      ? `${it.name} (${u.name}${u.qty > 1 && Number.isInteger(Number(u.qty)) ? ' ' + u.qty : ''})`
      : it.name
  const addItem = (it, u = null) => {
    const unit = u && u.id !== 'base' ? u : null
    setF((x) => ({
      ...x,
      lines: [
        ...x.lines,
        {
          key: 'l' + Date.now().toString(36) + x.lines.length,
          itemId: it.id,
          name: lineName(it, unit),
          qty: 1,
          price: p2(unit ? unit.price : it.price),
          ...(unit ? { unitId: unit.id, unitName: unit.name, unitQty: Number(unit.qty) } : {}),
        },
      ],
    }))
    setFind('')
  }
  const addFound = () => {
    const hit = findCode(shop, find)
    if (hit) addItem(hit.item, hit.unit)
    else if (matches[0]) addItem(matches[0])
  }
  const setLine = (i, p) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }))
  const setUnit = (i, it, uid) => {
    const u = unitsOf(it).find((x) => x.id === uid)
    setLine(i, {
      unitId: u.id === 'base' ? undefined : u.id,
      unitName: u.id === 'base' ? undefined : u.name,
      unitQty: u.id === 'base' ? undefined : Number(u.qty),
      name: lineName(it, u),
      price: p2(u.price),
    })
  }
  const problems = docProblems(db, f)
  const t = f.lines.length ? docTotals(db, f) : null
  const label = f.kind === 'invoice' ? 'ISSUE INVOICE' : f.id ? 'SAVE' : `SAVE ${k.name.toUpperCase()}`
  return (
    <Modal
      wide
      title={f.id ? `${k.name} ${f.no}` : `New ${k.name.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          {problems.length > 0 && <span className="why">{problems[0]}</span>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={problems.length > 0}
            onClick={() =>
              onSave({
                ...f,
                discount: Number(f.discount) || 0,
                to: cust ? { company: f.to?.company || '', address: f.to?.address || '' } : f.to,
              })
            }
          >
            {label}
          </button>
        </>
      }
    >
      <div className="grid2">
        <Field label={f.kind === 'quote' ? 'Shop (prices from)' : 'Shop (stock and prices from)'}>
          <select className="input" value={f.storeId || ''} onChange={(e) => setF({ ...f, storeId: e.target.value })}>
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        {f.kind === 'quote' && (
          <Field label="Valid until">
            <input
              className="input"
              type="date"
              value={f.validUntil || ''}
              onChange={(e) => setF({ ...f, validUntil: e.target.value })}
            />
          </Field>
        )}
        {f.kind === 'invoice' && (
          <Field label="Payment due">
            <input
              className="input"
              type="date"
              value={f.dueDate || ''}
              onChange={(e) => setF({ ...f, dueDate: e.target.value })}
            />
          </Field>
        )}
        {f.kind === 'bill' && (
          <Field label="Customer's reference (optional)">
            <input
              className="input"
              maxLength={40}
              value={f.ref || ''}
              onChange={(e) => setF({ ...f, ref: e.target.value })}
            />
          </Field>
        )}
      </div>
      <h4 style={{ margin: '6px 0 8px' }}>For</h4>
      {cust ? (
        <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
          <b>{cust.name}</b>
          <span className="muted small">{cust.phone}</span>
          <button className="btn sm" onClick={() => setF({ ...f, customerId: null })}>
            <X size={14} />
            Change
          </button>
        </div>
      ) : !newCust ? (
        <div style={{ marginBottom: 10, position: 'relative' }}>
          <input
            className="input"
            aria-label="Find the customer"
            placeholder="Find the customer — name or phone"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          {custMatches.length > 0 && (
            <div className="card" style={{ marginTop: 4 }}>
              {custMatches.map((c) => (
                <button
                  key={c.id}
                  className="list-item"
                  style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}
                  onClick={() => {
                    setF({ ...f, customerId: c.id, to: { company: c.company || '', address: c.address || '' } })
                    setWho('')
                  }}
                >
                  <b>{c.name}</b> <span className="muted small">{c.phone}</span>
                </button>
              ))}
            </div>
          )}
          <button
            className="btn sm"
            style={{ marginTop: 6 }}
            onClick={() => {
              setNewCust(true)
              setTo({ name: who.trim() })
              setWho('')
            }}
          >
            <Plus size={14} />
            Someone not in the list
          </button>
        </div>
      ) : (
        <>
          <div className="grid2">
            <Field label="Name">
              <input
                className="input"
                maxLength={60}
                value={f.to?.name || ''}
                onChange={(e) => setTo({ name: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <input
                className="input"
                inputMode="tel"
                maxLength={20}
                value={f.to?.phone || ''}
                onChange={(e) => setTo({ phone: e.target.value })}
              />
            </Field>
          </div>
          {f.kind === 'invoice' && (
            <div className="small muted" style={{ margin: '-4px 0 8px' }}>
              They are added as a customer, so the invoice can go on their account.
            </div>
          )}
          <button
            className="btn sm"
            style={{ marginBottom: 10 }}
            onClick={() => {
              setNewCust(false)
              setF({ ...f, to: { name: '', company: '', phone: '', address: '' } })
            }}
          >
            Choose a saved customer instead
          </button>
        </>
      )}
      <div className="grid2">
        <Field label="Company (optional)">
          <input
            className="input"
            maxLength={80}
            value={f.to?.company || ''}
            onChange={(e) => setTo({ company: e.target.value })}
          />
        </Field>
        <Field label="Address (optional)">
          <textarea
            className="input"
            rows={2}
            maxLength={200}
            value={f.to?.address || ''}
            onChange={(e) => setTo({ address: e.target.value })}
          />
        </Field>
      </div>
      <h4 style={{ margin: '6px 0 8px' }}>Items</h4>
      <div style={{ position: 'relative', marginBottom: 8 }}>
        <input
          className="input"
          aria-label="Add item"
          placeholder="Add item — name, barcode or SKU"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addFound()
            }
          }}
        />
        {find.trim() && (
          <div className="card" style={{ marginTop: 4 }}>
            {matches.map((it) => (
              <button
                key={it.id}
                className="list-item"
                style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}
                onClick={() => addItem(it)}
              >
                <span className="grow">{it.name}</span>
                <span className="muted small">
                  {it.price == null ? 'Variable' : m(it.price)}
                  {it.trackStock ? ` · ${fmtQty(it, it.stock)}` : ''}
                </span>
              </button>
            ))}
            {!matches.length && <div className="empty small">Nothing found</div>}
          </div>
        )}
        <button
          className="btn sm"
          style={{ marginTop: 6 }}
          onClick={() =>
            setF((x) => ({
              ...x,
              lines: [...x.lines, { key: 'l' + Date.now().toString(36), itemId: null, name: '', qty: 1, price: '' }],
            }))
          }
        >
          <Plus size={14} />
          Other line (delivery, service…)
        </button>
      </div>
      {f.lines.length > 0 && (
        <div className="tbl-wrap">
          <table className="tbl doc-edit">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Price ({s.currency})</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {f.lines.map((l, i) => {
                const it = l.itemId && shop.find((x) => x.id === l.itemId)
                const units = it
                  ? unitsOf(it).filter((u) => u.id === 'base' || (u.price != null && u.price !== ''))
                  : []
                return (
                  <tr key={l.key || i}>
                    <td>
                      {it ? (
                        <>
                          {it.name}
                          {units.length > 1 && (
                            <select
                              className="input"
                              aria-label={'Unit for ' + it.name}
                              style={{ marginTop: 4 }}
                              value={l.unitId || 'base'}
                              onChange={(e) => setUnit(i, it, e.target.value)}
                            >
                              {units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.id === 'base' ? u.name : `${u.name} (${u.qty})`}
                                </option>
                              ))}
                            </select>
                          )}
                        </>
                      ) : (
                        <input
                          className="input"
                          aria-label="Line description"
                          maxLength={80}
                          placeholder="e.g. Delivery"
                          value={l.name}
                          onChange={(e) => setLine(i, { name: e.target.value })}
                        />
                      )}
                    </td>
                    <td className="num">
                      <input
                        className="input rv-n"
                        style={{ width: 80 }}
                        type="number"
                        min="0"
                        step="any"
                        aria-label={'Quantity of ' + (l.name || 'line')}
                        value={l.qty}
                        onChange={(e) => setLine(i, { qty: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input rv-n"
                        style={{ width: 100 }}
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={'Price of ' + (l.name || 'line')}
                        value={l.price}
                        onChange={(e) => setLine(i, { price: e.target.value })}
                      />
                    </td>
                    <td className="num">{m(r2((Number(l.price) || 0) * (Number(l.qty) || 0)))}</td>
                    <td>
                      <button
                        className="iconbtn"
                        aria-label={'Remove ' + (l.name || 'line')}
                        onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid2" style={{ marginTop: 10 }}>
        <Field label={`Discount on the total (${s.currency})`}>
          <input
            className="input"
            type="number"
            min="0"
            step="0.01"
            value={f.discount}
            onChange={(e) => setF({ ...f, discount: e.target.value })}
          />
        </Field>
        <Field label="Note on the document (optional)">
          <textarea
            className="input"
            rows={2}
            maxLength={300}
            value={f.notes || ''}
            onChange={(e) => setF({ ...f, notes: e.target.value })}
            placeholder="Delivery date, terms…"
          />
        </Field>
      </div>
      {t && (
        <div className="doc-totals">
          <span>Subtotal {m(t.subtotal)}</span>
          {t.discountTotal > 0 && <span>Discount -{m(t.discountTotal)}</span>}
          {t.taxAdded > 0 && <span>Tax {m(t.taxAdded)}</span>}
          <b>Total {m(t.total)}</b>
        </div>
      )}
    </Modal>
  )
}

// Business details printed on documents
function BusinessDetails({ db, setDb, onClose }) {
  const [f, setF] = useState(docSettings(db))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const terms = Number(f.terms),
    valid = Number(f.validDays)
  const err = !String(f.company).trim()
    ? 'Type the business name'
    : !(terms >= 0 && terms <= 365 && Number.isInteger(terms))
      ? 'Payment terms: whole days, 0 to 365'
      : !(valid >= 1 && valid <= 365 && Number.isInteger(valid))
        ? 'Quotations valid: whole days, 1 to 365'
        : ''
  const save = () => {
    if (err) return
    setDb((d) => {
      d.settings.docs = { ...f, company: String(f.company).trim(), terms, validDays: valid }
      return d
    })
    toast('Business details saved')
    onClose()
  }
  return (
    <Modal
      title="Business details on documents"
      onClose={onClose}
      onEnter={save}
      footer={
        <>
          {err && <span className="why">{err}</span>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!!err} onClick={save}>
            SAVE
          </button>
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 10 }}>
        Printed at the top of every quotation, invoice and bill. Each shop's address and phone come from Shops.
      </div>
      <Field label="Business name">
        <input className="input" maxLength={80} value={f.company} onChange={set('company')} />
      </Field>
      <div className="grid2">
        <Field label="Company / SSM reg. no. (optional)">
          <input className="input" maxLength={40} value={f.ssm} onChange={set('ssm')} />
        </Field>
        <Field label="SST reg. no. (optional)">
          <input className="input" maxLength={40} value={f.sst} onChange={set('sst')} />
        </Field>
        <Field label="Bank (for payments)">
          <input
            className="input"
            maxLength={40}
            value={f.bankName}
            onChange={set('bankName')}
            placeholder="e.g. Maybank"
          />
        </Field>
        <Field label="Account name">
          <input className="input" maxLength={60} value={f.bankHolder} onChange={set('bankHolder')} />
        </Field>
        <Field label="Account no.">
          <input className="input" maxLength={30} value={f.bankAcc} onChange={set('bankAcc')} />
        </Field>
        <Field label="Invoices due after (days)">
          <input className="input" type="number" min="0" step="1" value={f.terms} onChange={set('terms')} />
        </Field>
        <Field label="Quotations valid for (days)">
          <input className="input" type="number" min="1" step="1" value={f.validDays} onChange={set('validDays')} />
        </Field>
      </div>
      <Field label="Footer note (optional)">
        <textarea
          className="input"
          rows={2}
          maxLength={300}
          value={f.footer}
          onChange={set('footer')}
          placeholder="e.g. Goods sold are not returnable."
        />
      </Field>
    </Modal>
  )
}
