import { paymentNotes } from '../sales/paymentNotes'
import { useEffect, useRef, useState, useId, Children, isValidElement, cloneElement } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { legalName, legalSsm } from './model'
import { money, fmtDT } from './format'
import mascot from '../assets/mascot.png'
import { tr, getLang } from './i18n'
import { clip } from './valid'
import { Search } from 'lucide-react'
import { TILE_COLORS } from './format'
import { trapTab } from './focus'

// Escape closes only the top dialog (one press = one dialog, D10).
// onEnter: Enter in a text/number field saves the dialog, like the SAVE button.
const modalStack = []
export function Modal({ title, onClose, children, footer, wide, headExtra, onEnter }) {
  const me = useRef({})
  const box = useRef(null)
  const titleId = useId()
  const [touched, setTouched] = useState(false) // red "what's missing" notes only after the first edit
  const closeRef = useRef(onClose)
  // eslint-disable-next-line react-hooks/refs -- Escape must call the newest onClose without the key listener being put on again
  closeRef.current = onClose
  // the button that opened the dialog (read before a box inside takes the keyboard with autoFocus)
  const opener = useRef(undefined)
  // eslint-disable-next-line react-hooks/refs -- it has to be read in the first draw: afterwards autoFocus has moved the keyboard
  if (opener.current === undefined) opener.current = typeof document !== 'undefined' ? document.activeElement : null
  useEffect(() => {
    const mine = me.current
    const back = opener.current
    modalStack.push(mine)
    const k = (e) => {
      if (modalStack[modalStack.length - 1] !== mine) return
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current?.()
      } else trapTab(e, box.current)
    }
    window.addEventListener('keydown', k)
    // a box with autoFocus already has the keyboard; otherwise the dialog itself takes it
    if (box.current && !box.current.contains(document.activeElement)) box.current.focus({ preventScroll: true })
    return () => {
      window.removeEventListener('keydown', k)
      const i = modalStack.indexOf(mine)
      if (i >= 0) modalStack.splice(i, 1)
      // back to the button that opened it, if it is still on the page and nothing else took the keyboard
      setTimeout(() => {
        const a = document.activeElement
        if (back?.isConnected && (!a || a === document.body || !a.isConnected)) back.focus({ preventScroll: true })
      }, 0)
    }
  }, [])
  const enter = (e) => {
    if (!onEnter || e.key !== 'Enter' || e.defaultPrevented || e.nativeEvent.isComposing) return
    const t = e.target
    if (t.tagName !== 'INPUT' || ['checkbox', 'radio', 'button', 'submit'].includes(t.type)) return
    e.preventDefault()
    onEnter()
  }
  return (
    <div className="modal-wrap" onKeyDown={enter} onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={'modal' + (wide ? ' wide' : '') + (touched ? '' : ' untouched')}
        onInput={touched ? undefined : () => setTouched(true)}
        onChange={touched ? undefined : () => setTouched(true)}
      >
        <div className="modal-head">
          <h3 id={titleId}>{title}</h3>
          {headExtra}
          <button className="iconbtn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

// White or near-black text, whichever is easier to read on this colour
export function textOn(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''))
  if (!m) return '#fff'
  const [r, g, b] = m.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0561 ? '#fff' : '#111'
}

// A row that acts as a button (lists of tickets, customers…): reachable with Tab and Enter, announced as a button
// (a key pressed on a button inside the row belongs to that button, not to the row)
export const rowButton = (fn) => ({
  role: 'button',
  tabIndex: 0,
  onClick: fn,
  onKeyDown: (e) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      fn()
    }
  },
})

// The label is linked to the field when there is one input / select / textarea (screen readers, tap on label)
// error: a message shown under the field (stays until fixed); hint: grey help text
export function Field({ label, children, error, hint }) {
  const auto = useId()
  const kids = Children.toArray(children)
  const i = kids.findIndex((c) => isValidElement(c) && ['input', 'select', 'textarea'].includes(c.type))
  const one =
    i >= 0 && kids.filter((c) => isValidElement(c) && ['input', 'select', 'textarea'].includes(c.type)).length === 1
  const id = one ? kids[i].props.id || auto : null
  const msgId = id ? id + '-msg' : undefined
  if (one)
    kids[i] = cloneElement(kids[i], { id, ...(error ? { 'aria-invalid': true, 'aria-describedby': msgId } : {}) })
  return (
    <div className={'field' + (error ? ' has-err' : '')}>
      <label htmlFor={id || undefined}>{label}</label>
      {kids}
      {error ? (
        <div className="field-err" id={msgId} role="alert">
          {error}
        </div>
      ) : hint ? (
        <div className="small muted" id={msgId}>
          {hint}
        </div>
      ) : null}
    </div>
  )
}

export function Switch({ checked, onChange, labelledBy }) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        aria-labelledby={labelledBy}
        checked={!!checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span />
    </label>
  )
}

export function SwitchRow({ label, hint, checked, onChange }) {
  const id = useId()
  return (
    <div className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
      <div className="grow">
        <div id={id} style={{ fontWeight: 500 }}>
          {label}
        </div>
        {hint && <div className="muted small">{hint}</div>}
      </div>
      <Switch labelledBy={id} checked={checked} onChange={onChange} />
    </div>
  )
}

let toastSetter = null
// problems stay on screen until closed; everything else fades after a few seconds
const PROBLEM =
  /not found|can't|cannot|couldn't|could not|failed|not saved|first\b|refused|invalid|too many|is only|no internet|wrong|expired|not enough|missing|blocked|error|isn't|is not|limit/i
export function toast(msg, opts = {}) {
  toastSetter?.({ msg, sticky: opts.error ?? (typeof msg === 'string' && PROBLEM.test(msg)), at: Date.now() })
}
export function ToastHost() {
  const [t, setT] = useState(null)
  useEffect(() => {
    toastSetter = setT
    return () => {
      toastSetter = null
    }
  }, [])
  useEffect(() => {
    if (!t) return
    const x = setTimeout(() => setT(null), t.sticky ? 12000 : 2600)
    return () => clearTimeout(x)
  }, [t])
  if (!t) return null
  return t.sticky ? (
    <div className="toast problem" role="alert">
      {t.msg}
      <button type="button" className="toast-x" aria-label="Close message" onClick={() => setT(null)}>
        <X size={16} />
      </button>
    </div>
  ) : (
    <div className="toast" role="status" aria-live="polite">
      {t.msg}
    </div>
  )
}

export function ReceiptPaper({ receipt, db }) {
  const s = db.settings
  const t = (k) => tr(k, s.receiptLang || getLang())
  const emp = db.employees.find((e) => e.id === receipt.employeeId)
  const cust = db.customers.find((c) => c.id === receipt.customerId)
  const shop = db.stores?.find((x) => x.id === receipt.storeId)
  const m = (n) => money(n, s)
  const refund = receipt.type === 'refund'
  return (
    <div className="receipt-paper" data-notr="">
      {receipt.training && (
        <div className="c" style={{ fontWeight: 700, fontSize: 14 }}>
          *** TRAINING — NOT A RECEIPT ***
        </div>
      )}
      <div className="c">
        <img src={mascot} alt="" />
      </div>
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>
        {legalName(s)}
      </div>
      <div className="c">SSM: {legalSsm(s)}</div>
      <div className="c" style={{ fontWeight: 700 }}>
        {s.storeName}
      </div>
      {shop && shop.name !== s.storeName && (
        <div className="c" style={{ fontWeight: 700 }}>
          {shop.name}
        </div>
      )}
      {(shop?.address || s.address) && (
        <div className="c" style={{ whiteSpace: 'pre-line' }}>
          {shop?.address || s.address}
        </div>
      )}
      {(shop?.phone || s.phone) && <div className="c">Tel: {shop?.phone || s.phone}</div>}
      {s.receiptHeader && !refund && !(receipt.total < 0) && (
        <div className="c" style={{ marginTop: 6 }}>
          {s.receiptHeader}
        </div>
      )}
      <hr />
      {refund && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('REFUND')} ***
        </div>
      )}
      {refund && receipt.refundOfNo && (
        <div className="c">
          {t('Refund of receipt')} #{receipt.refundOfNo}
        </div>
      )}
      {receipt.exchange && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('EXCHANGE')} ***
        </div>
      )}
      {receipt.type === 'ticket_payment' && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('PAYMENT ON TICKET')} ***
        </div>
      )}
      <div className="r">
        <span>
          {t('Receipt')} #{receipt.no}
        </span>
        <span>{fmtDT(receipt.date)}</span>
      </div>
      <div>
        {t('Cashier')}: {clip(emp?.name || '-', 24)}
      </div>
      {receipt.ticketName && (
        <div>
          {t('Ticket')}: {clip(receipt.ticketName, 24)}
        </div>
      )}
      {cust && s.receiptShowCustomer !== false && (
        <div>
          {t('Customer')}: {clip(cust.name, 24)}
          {cust.phone ? ` (${cust.phone})` : ''}
        </div>
      )}
      {receipt.priceLevel && (
        <div>
          {t('Price level')}: {receipt.priceLevel}
        </div>
      )}
      <hr />
      {receipt.lines.map((l, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <div>
            {l.qty < 0 ? t('RETURN') + ': ' : ''}
            {l.name}
          </div>
          <div className="r">
            <span>
              &nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}
            </span>
            <span>{Number(l.gross).toFixed(2)}</span>
          </div>
          {l.comment && s.receiptShowComments !== false && <div>&nbsp;&nbsp;* {l.comment}</div>}
          {l.promo && <div>&nbsp;&nbsp;{l.promo}</div>}
          {l.discountTotal > 0.004 && (
            <div className="r">
              <span>&nbsp;&nbsp;{t('Discount')}</span>
              <span>-{l.discountTotal.toFixed(2)}</span>
            </div>
          )}
        </div>
      ))}
      <hr />
      {receipt.type === 'ticket_payment' ? (
        <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>
          <span>{t('Paid')}</span>
          <span>{m(receipt.paid)}</span>
        </div>
      ) : (
        <>
          <div className="r">
            <span>{t('Subtotal')}</span>
            <span>{m(receipt.subtotal)}</span>
          </div>
          {receipt.discountTotal > 0 && (
            <div className="r">
              <span>{t('Discounts')}</span>
              <span>-{m(receipt.discountTotal)}</span>
            </div>
          )}
          {(receipt.taxBreak || []).map((x) => (
            <div className="r" key={x.id}>
              <span>
                {x.name} {x.rate}%{x.inclusive ? ' (incl.)' : ''}
              </span>
              <span>{m(x.amount)}</span>
            </div>
          ))}
          {!!receipt.rounding && (
            <div className="r">
              <span>{t('Rounding')}</span>
              <span>{m(receipt.rounding)}</span>
            </div>
          )}
          <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>
            <span>{t('TOTAL')}</span>
            <span>{m(receipt.total)}</span>
          </div>
        </>
      )}
      <hr />
      {receipt.payments.map((p, i) => (
        <div className="r" key={i}>
          <span>
            {p.type}
            {p.voucherCode ? ' ' + p.voucherCode : ''}
          </span>
          <span>{m(p.tendered > p.amount && receipt.change > 0 ? p.tendered : p.amount)}</span>
        </div>
      ))}
      {paymentNotes(receipt, t, m).map(([k, v], i) => (
        <div className="r" key={'pn' + i}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
      {receipt.change > 0 && (
        <div className="r">
          <span>{t('Change')}</span>
          <span>{m(receipt.change)}</span>
        </div>
      )}
      {receipt.creditBalance != null && (
        <div className="r">
          <span>{receipt.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed')}</span>
          <span>{m(Math.abs(receipt.creditBalance))}</span>
        </div>
      )}
      {cust && (receipt.pointsReversed > 0 || receipt.pointsRestored > 0) && (
        <>
          <hr />
          {receipt.pointsReversed > 0 && (
            <div className="r">
              <span>{t('Points taken back')}</span>
              <span>-{receipt.pointsReversed}</span>
            </div>
          )}
          {receipt.pointsRestored > 0 && (
            <div className="r">
              <span>{t('Points returned')}</span>
              <span>+{receipt.pointsRestored}</span>
            </div>
          )}
          <div className="r">
            <span>{t('Points balance')}</span>
            <span>{cust.points}</span>
          </div>
        </>
      )}
      {cust && (receipt.pointsEarned > 0 || receipt.pointsRedeemed > 0) && (
        <>
          <hr />
          {receipt.pointsRedeemed > 0 && (
            <div className="r">
              <span>{t('Points redeemed')}</span>
              <span>{receipt.pointsRedeemed}</span>
            </div>
          )}
          {receipt.pointsEarned > 0 && (
            <div className="r">
              <span>{t('Points earned')}</span>
              <span>{receipt.pointsEarned}</span>
            </div>
          )}
          <div className="r">
            <span>{t('Points balance')}</span>
            <span>{cust.points}</span>
          </div>
        </>
      )}
      {s.receiptFooter && !refund && !(receipt.total < 0) && (
        <>
          <hr />
          <div className="c">{s.receiptFooter}</div>
        </>
      )}
    </div>
  )
}

export function printReceipt(receipt, db) {
  let host = document.getElementById('print-root')
  if (!host) {
    host = document.createElement('div')
    host.id = 'print-root'
    document.body.appendChild(host)
  }
  PrintBus.set?.({ receipt, db, print: true })
}
// print any slip (shift report, voucher) on the receipt-sized page
export function printNode(node) {
  let host = document.getElementById('print-root')
  if (!host) {
    host = document.createElement('div')
    host.id = 'print-root'
    document.body.appendChild(host)
  }
  PrintBus.set?.({ node, print: true })
}
// print a full A4 page (quotations, invoices, bills); the print dialog can also save it as a PDF
// title: the name the computer offers for the PDF
export function printA4(node, title) {
  let host = document.getElementById('print-root')
  if (!host) {
    host = document.createElement('div')
    host.id = 'print-root'
    document.body.appendChild(host)
  }
  PrintBus.set?.({ node, print: true, a4: true, title })
}
// print once the slip is on the page with its pictures (shop logo, QR) and letters loaded
export async function printWhenDrawn(root) {
  const waiting = [...(root?.querySelectorAll('img') || [])].filter((i) => !i.complete)
  await Promise.all(
    waiting.map(
      (i) =>
        new Promise((r) => {
          i.addEventListener('load', r, { once: true })
          i.addEventListener('error', r, { once: true })
        }),
    ),
  )
  try {
    await document.fonts?.ready
  } catch {
    /* old browser */
  }
  window.print()
}
export const PrintBus = { set: null }
export function PrintHost() {
  const [data, setData] = useState(null)
  useEffect(() => {
    PrintBus.set = setData
    const done = () => setData(null)
    window.addEventListener('afterprint', done)
    return () => {
      PrintBus.set = null
      window.removeEventListener('afterprint', done)
    }
  }, [])
  const host = typeof document !== 'undefined' && document.getElementById('print-root')
  useEffect(() => {
    if (!data?.print || !host) return
    // A4 pages need their own paper size while they print
    const page = data.a4
      ? document.head.appendChild(
          Object.assign(document.createElement('style'), { textContent: '@media print{@page{size:A4;margin:12mm}}' }),
        )
      : null
    const was = document.title
    if (data.title) document.title = data.title
    printWhenDrawn(host)
    return () => {
      page?.remove()
      document.title = was
    }
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data || !host) return null
  return createPortal(
    data.a4 ? (
      <div className="a4-paper">{data.node}</div>
    ) : data.node ? (
      <div className="receipt-paper">{data.node}</div>
    ) : (
      <ReceiptPaper receipt={data.receipt} db={data.db} />
    ),
    host,
  )
}

export function initials(name) {
  const w = name
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .split(' ')
    .filter(Boolean)
  return ((w[0]?.[0] || '') + (w[1]?.[0] || w[0]?.[1] || '')).toUpperCase()
}

// In-app confirm dialog (native confirm() is blocked in some embedded viewers)
const ConfirmBus = { set: null }
// message: text or JSX; opts: { ok, cancel } button labels
export function askConfirm(message, opts = {}) {
  return new Promise((resolve) => {
    if (!ConfirmBus.set) return resolve(window.confirm(typeof message === 'string' ? message : 'Continue?'))
    ConfirmBus.set({ message, resolve, ...opts })
  })
}
export function ConfirmHost() {
  const [c, setC] = useState(null)
  useEffect(() => {
    ConfirmBus.set = setC
    return () => {
      ConfirmBus.set = null
    }
  }, [])
  // focus the OK button only after the key press that opened the question is over —
  // otherwise the same Enter would answer "yes" straight away
  const okRef = useRef(null)
  const openedAt = useRef(0)
  useEffect(() => {
    if (!c) return
    openedAt.current = Date.now()
    const t = setTimeout(() => okRef.current?.focus(), 150)
    return () => clearTimeout(t)
  }, [c])
  if (!c) return null
  // a keyboard 'click' (detail 0) right after opening is the Enter that opened it, not an answer
  const done = (v, e) => {
    if (v && e && e.detail === 0 && Date.now() - openedAt.current < 400) return
    c.resolve(v)
    setC(null)
  }
  return (
    <Modal
      title="Please confirm"
      onClose={() => done(false)}
      footer={
        <>
          <button className="btn" onClick={() => done(false)}>
            {c.cancel || 'Cancel'}
          </button>
          <button className="btn primary" ref={okRef} onClick={(e) => done(true, e)}>
            {c.ok || 'OK'}
          </button>
        </>
      }
    >
      <div>{c.message}</div>
    </Modal>
  )
}

export const Toolbar = ({ children }) => <div className="toolbar">{children}</div>
// name: what a screen reader says for the box (the grey hint disappears as soon as a person types)
export const SearchBox = ({ value, onChange, ph = 'Search', name = 'Search' }) => (
  <div className="row" style={{ position: 'relative' }}>
    <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} aria-hidden="true" />
    <input
      className="input"
      type="search"
      aria-label={name}
      style={{ paddingLeft: 32 }}
      placeholder={ph}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  </div>
)
export const ColorPick = ({ value, onChange, allowNone }) => (
  <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
    {allowNone && (
      <button
        aria-label="No colour"
        type="button"
        onClick={() => onChange(null)}
        className="dot pick"
        style={{
          border: value == null ? '3px solid var(--text)' : '1px solid var(--line)',
          background: 'linear-gradient(135deg,#fff 45%,#d32f2f 47%,#d32f2f 53%,#fff 55%)',
        }}
        title="Category colour"
      />
    )}
    {TILE_COLORS.map((c) => (
      <button
        aria-label={'Colour ' + c}
        type="button"
        key={c}
        onClick={() => onChange(c)}
        className="dot pick"
        style={{ background: c, border: value === c ? '3px solid var(--text)' : '0' }}
      />
    ))}
  </div>
)
