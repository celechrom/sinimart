import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { money, fmtDT } from './lib'
import mascot from './assets/mascot.png'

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

export function Field({ label, children }) {
  return <div className="field"><label>{label}</label>{children}</div>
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
  return msg ? <div className="toast">{msg}</div> : null
}

export function ReceiptPaper({ receipt, db }) {
  const s = db.settings
  const emp = db.employees.find((e) => e.id === receipt.employeeId)
  const cust = db.customers.find((c) => c.id === receipt.customerId)
  const shop = db.stores?.find((x) => x.id === receipt.storeId)
  const m = (n) => money(n, s)
  const refund = receipt.type === 'refund'
  return (
    <div className="receipt-paper">
      <div className="c"><img src={mascot} alt="" /></div>
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>{s.storeName}</div>
      {shop && shop.name !== s.storeName && <div className="c" style={{ fontWeight: 700 }}>{shop.name}</div>}
      {(shop?.address || s.address) && <div className="c" style={{ whiteSpace: 'pre-line' }}>{shop?.address || s.address}</div>}
      {(shop?.phone || s.phone) && <div className="c">Tel: {shop?.phone || s.phone}</div>}
      {s.receiptHeader && <div className="c" style={{ marginTop: 6 }}>{s.receiptHeader}</div>}
      <hr />
      {refund && <div className="c" style={{ fontWeight: 700 }}>*** REFUND ***</div>}
      <div className="r"><span>Receipt #{receipt.no}</span><span>{fmtDT(receipt.date)}</span></div>
      <div>Cashier: {emp?.name || '-'}</div>
      {receipt.ticketName && <div>Ticket: {receipt.ticketName}</div>}
      {cust && s.receiptShowCustomer !== false && <div>Customer: {cust.name}{cust.phone ? ` (${cust.phone})` : ''}</div>}
      <hr />
      {receipt.lines.map((l, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <div>{l.name}</div>
          <div className="r"><span>&nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}</span><span>{Number(l.gross).toFixed(2)}</span></div>
          {l.comment && s.receiptShowComments !== false && <div>&nbsp;&nbsp;* {l.comment}</div>}
          {l.discountTotal > 0.004 && <div className="r"><span>&nbsp;&nbsp;Discount</span><span>-{l.discountTotal.toFixed(2)}</span></div>}
        </div>
      ))}
      <hr />
      <div className="r"><span>Subtotal</span><span>{m(receipt.subtotal)}</span></div>
      {receipt.discountTotal > 0 && <div className="r"><span>Discounts</span><span>-{m(receipt.discountTotal)}</span></div>}
      {(receipt.taxBreak || []).map((t) => (
        <div className="r" key={t.id}><span>{t.name} {t.rate}%{t.inclusive ? ' (incl.)' : ''}</span><span>{m(t.amount)}</span></div>
      ))}
      {!!receipt.rounding && <div className="r"><span>Rounding</span><span>{m(receipt.rounding)}</span></div>}
      <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}><span>TOTAL</span><span>{m(receipt.total)}</span></div>
      <hr />
      {receipt.payments.map((p, i) => <div className="r" key={i}><span>{p.type}</span><span>{m(p.amount)}</span></div>)}
      {receipt.change > 0 && <div className="r"><span>Change</span><span>{m(receipt.change)}</span></div>}
      {cust && (receipt.pointsEarned > 0 || receipt.pointsRedeemed > 0) && (
        <>
          <hr />
          {receipt.pointsRedeemed > 0 && <div className="r"><span>Points redeemed</span><span>{receipt.pointsRedeemed}</span></div>}
          {receipt.pointsEarned > 0 && <div className="r"><span>Points earned</span><span>{receipt.pointsEarned}</span></div>}
          <div className="r"><span>Points balance</span><span>{cust.points}</span></div>
        </>
      )}
      {s.receiptFooter && <><hr /><div className="c">{s.receiptFooter}</div></>}
    </div>
  )
}

export function printReceipt(receipt, db) {
  let host = document.getElementById('print-root')
  if (!host) { host = document.createElement('div'); host.id = 'print-root'; document.body.appendChild(host) }
  PrintBus.set?.({ receipt, db })
  setTimeout(() => window.print(), 80)
}
export const PrintBus = { set: null }
export function PrintHost() {
  const [data, setData] = useState(null)
  useEffect(() => { PrintBus.set = setData; const done = () => setData(null); window.addEventListener('afterprint', done); return () => { PrintBus.set = null; window.removeEventListener('afterprint', done) } }, [])
  const host = typeof document !== 'undefined' && document.getElementById('print-root')
  if (!data || !host) return null
  return createPortal(<ReceiptPaper receipt={data.receipt} db={data.db} />, host)
}

export function initials(name) {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean)
  return ((w[0]?.[0] || '') + (w[1]?.[0] || w[0]?.[1] || '')).toUpperCase()
}

// In-app confirm dialog (native confirm() is blocked in some embedded viewers)
const ConfirmBus = { set: null }
export function askConfirm(message) {
  return new Promise((resolve) => { if (!ConfirmBus.set) return resolve(window.confirm(message)); ConfirmBus.set({ message, resolve }) })
}
export function ConfirmHost() {
  const [c, setC] = useState(null)
  useEffect(() => { ConfirmBus.set = setC; return () => { ConfirmBus.set = null } }, [])
  if (!c) return null
  const done = (v) => { c.resolve(v); setC(null) }
  return (
    <Modal title="Please confirm" onClose={() => done(false)} footer={<><button className="btn" onClick={() => done(false)}>Cancel</button><button className="btn primary" autoFocus onClick={() => done(true)}>OK</button></>}>
      <div>{c.message}</div>
    </Modal>
  )
}
