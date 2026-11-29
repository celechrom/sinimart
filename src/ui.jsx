import { useEffect, useRef, useState, useId, Children, isValidElement, cloneElement } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { money, fmtDT } from './lib'
import mascot from './assets/mascot.png'
import { tr } from './i18n'

export function Modal({ title, onClose, children, footer, wide, headExtra }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={'modal' + (wide ? ' wide' : '')}>
        <div className="modal-head">
          <h3>{title}</h3>
          {headExtra}
          <button className="iconbtn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

// A row that acts as a button (lists of tickets, customers…): reachable with Tab and Enter, announced as a button
export const rowButton = (fn) => ({ role: 'button', tabIndex: 0, onClick: fn, onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } } })

// The label is linked to the field when there is one input / select / textarea (screen readers, tap on label)
export function Field({ label, children }) {
  const auto = useId()
  const kids = Children.toArray(children)
  const i = kids.findIndex((c) => isValidElement(c) && ['input', 'select', 'textarea'].includes(c.type))
  const one = i >= 0 && kids.filter((c) => isValidElement(c) && ['input', 'select', 'textarea'].includes(c.type)).length === 1
  const id = one ? kids[i].props.id || auto : null
  if (one && !kids[i].props.id) kids[i] = cloneElement(kids[i], { id })
  return <div className="field"><label htmlFor={id || undefined}>{label}</label>{kids}</div>
}

export function Switch({ checked, onChange }) {
  return (
    <label className="switch">
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  )
}

export function SwitchRow({ label, hint, checked, onChange }) {
  return (
    <div className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
      <div className="grow"><div style={{ fontWeight: 500 }}>{label}</div>{hint && <div className="muted small">{hint}</div>}</div>
      <Switch checked={checked} onChange={onChange} />
    </div>
  )
}

let toastSetter = null
export function toast(msg) { toastSetter?.(msg) }
export function ToastHost() {
  const [msg, setMsg] = useState(null)
  useEffect(() => { toastSetter = setMsg; return () => { toastSetter = null } }, [])
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(null), 2400); return () => clearTimeout(t) }, [msg])
  return msg ? <div className="toast" role="status" aria-live="polite">{msg}</div> : null
}

export function ReceiptPaper({ receipt, db }) {
  const s = db.settings
  const t = (k) => tr(k, s.receiptLang || 'en')
  const emp = db.employees.find((e) => e.id === receipt.employeeId)
  const cust = db.customers.find((c) => c.id === receipt.customerId)
  const shop = db.stores?.find((x) => x.id === receipt.storeId)
  const m = (n) => money(n, s)
  const refund = receipt.type === 'refund'
  return (
    <div className="receipt-paper" data-notr="">
      {receipt.training && <div className="c" style={{ fontWeight: 700, fontSize: 14 }}>*** TRAINING — NOT A RECEIPT ***</div>}
      <div className="c"><img src={mascot} alt="" /></div>
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>{s.storeName}</div>
      {shop && shop.name !== s.storeName && <div className="c" style={{ fontWeight: 700 }}>{shop.name}</div>}
      {(shop?.address || s.address) && <div className="c" style={{ whiteSpace: 'pre-line' }}>{shop?.address || s.address}</div>}
      {(shop?.phone || s.phone) && <div className="c">Tel: {shop?.phone || s.phone}</div>}
      {s.receiptHeader && !refund && !(receipt.total < 0) && <div className="c" style={{ marginTop: 6 }}>{s.receiptHeader}</div>}
      <hr />
      {refund && <div className="c" style={{ fontWeight: 700 }}>*** {t('REFUND')} ***</div>}
      {refund && receipt.refundOfNo && <div className="c">{t('Refund of receipt')} #{receipt.refundOfNo}</div>}
      {receipt.exchange && <div className="c" style={{ fontWeight: 700 }}>*** {t('EXCHANGE')} ***</div>}
      <div className="r"><span>{t('Receipt')} #{receipt.no}</span><span>{fmtDT(receipt.date)}</span></div>
      <div>{t('Cashier')}: {emp?.name || '-'}</div>
      {receipt.ticketName && <div>{t('Ticket')}: {receipt.ticketName}</div>}
      {cust && s.receiptShowCustomer !== false && <div>{t('Customer')}: {cust.name}{cust.phone ? ` (${cust.phone})` : ''}</div>}
      {receipt.priceLevel && <div>{t('Price level')}: {receipt.priceLevel}</div>}
      <hr />
      {receipt.lines.map((l, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <div>{l.qty < 0 ? t('RETURN') + ': ' : ''}{l.name}</div>
          <div className="r"><span>&nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}</span><span>{Number(l.gross).toFixed(2)}</span></div>
          {l.comment && s.receiptShowComments !== false && <div>&nbsp;&nbsp;* {l.comment}</div>}
          {l.promo && <div>&nbsp;&nbsp;{l.promo}</div>}
          {l.discountTotal > 0.004 && <div className="r"><span>&nbsp;&nbsp;{t('Discount')}</span><span>-{l.discountTotal.toFixed(2)}</span></div>}
        </div>
      ))}
      <hr />
      <div className="r"><span>{t('Subtotal')}</span><span>{m(receipt.subtotal)}</span></div>
      {receipt.discountTotal > 0 && <div className="r"><span>{t('Discounts')}</span><span>-{m(receipt.discountTotal)}</span></div>}
      {(receipt.taxBreak || []).map((x) => (
        <div className="r" key={x.id}><span>{x.name} {x.rate}%{x.inclusive ? ' (incl.)' : ''}</span><span>{m(x.amount)}</span></div>
      ))}
      {!!receipt.rounding && <div className="r"><span>{t('Rounding')}</span><span>{m(receipt.rounding)}</span></div>}
      <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}><span>{t('TOTAL')}</span><span>{m(receipt.total)}</span></div>
      <hr />
      {receipt.payments.map((p, i) => <div className="r" key={i}><span>{p.type}{p.voucherCode ? ' ' + p.voucherCode : ''}</span><span>{m(p.tendered > p.amount && receipt.change > 0 ? p.tendered : p.amount)}</span></div>)}
      {receipt.change > 0 && <div className="r"><span>{t('Change')}</span><span>{m(receipt.change)}</span></div>}
      {receipt.creditBalance != null && <div className="r"><span>{receipt.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed')}</span><span>{m(Math.abs(receipt.creditBalance))}</span></div>}
      {cust && (receipt.pointsEarned > 0 || receipt.pointsRedeemed > 0) && (
        <>
          <hr />
          {receipt.pointsRedeemed > 0 && <div className="r"><span>{t('Points redeemed')}</span><span>{receipt.pointsRedeemed}</span></div>}
          {receipt.pointsEarned > 0 && <div className="r"><span>{t('Points earned')}</span><span>{receipt.pointsEarned}</span></div>}
          <div className="r"><span>{t('Points balance')}</span><span>{cust.points}</span></div>
        </>
      )}
      {s.receiptFooter && !refund && !(receipt.total < 0) && <><hr /><div className="c">{s.receiptFooter}</div></>}
    </div>
  )
}

export function printReceipt(receipt, db) {
  let host = document.getElementById('print-root')
  if (!host) { host = document.createElement('div'); host.id = 'print-root'; document.body.appendChild(host) }
  PrintBus.set?.({ receipt, db })
  setTimeout(() => window.print(), 80)
}
// print any slip (shift report, voucher) on the receipt-sized page
export function printNode(node) {
  let host = document.getElementById('print-root')
  if (!host) { host = document.createElement('div'); host.id = 'print-root'; document.body.appendChild(host) }
  PrintBus.set?.({ node })
  setTimeout(() => window.print(), 80)
}
export const PrintBus = { set: null }
export function PrintHost() {
  const [data, setData] = useState(null)
  useEffect(() => { PrintBus.set = setData; const done = () => setData(null); window.addEventListener('afterprint', done); return () => { PrintBus.set = null; window.removeEventListener('afterprint', done) } }, [])
  const host = typeof document !== 'undefined' && document.getElementById('print-root')
  if (!data || !host) return null
  return createPortal(data.node ? <div className="receipt-paper">{data.node}</div> : <ReceiptPaper receipt={data.receipt} db={data.db} />, host)
}

export function initials(name) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean)
  return ((w[0]?.[0] || '') + (w[1]?.[0] || w[0]?.[1] || '')).toUpperCase()
}

// In-app confirm dialog (native confirm() is blocked in some embedded viewers)
const ConfirmBus = { set: null }
// message: text or JSX; opts: { ok, cancel } button labels
export function askConfirm(message, opts = {}) {
  return new Promise((resolve) => { if (!ConfirmBus.set) return resolve(window.confirm(typeof message === 'string' ? message : 'Continue?')); ConfirmBus.set({ message, resolve, ...opts }) })
}
export function ConfirmHost() {
  const [c, setC] = useState(null)
  useEffect(() => { ConfirmBus.set = setC; return () => { ConfirmBus.set = null } }, [])
  // focus the OK button only after the key press that opened the question is over —
  // otherwise the same Enter would answer "yes" straight away
  const okRef = useRef(null)
  const openedAt = useRef(0)
  useEffect(() => { if (!c) return; openedAt.current = Date.now(); const t = setTimeout(() => okRef.current?.focus(), 150); return () => clearTimeout(t) }, [c])
  if (!c) return null
  // a keyboard 'click' (detail 0) right after opening is the Enter that opened it, not an answer
  const done = (v, e) => { if (v && e && e.detail === 0 && Date.now() - openedAt.current < 400) return; c.resolve(v); setC(null) }
  return (
    <Modal title="Please confirm" onClose={() => done(false)} footer={<><button className="btn" onClick={() => done(false)}>{c.cancel || 'Cancel'}</button><button className="btn primary" ref={okRef} onClick={(e) => done(true, e)}>{c.ok || 'OK'}</button></>}>
      <div>{c.message}</div>
    </Modal>
  )
}
