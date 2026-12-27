import { useEffect, useRef, useState, useId, Children, isValidElement, cloneElement } from 'react'
import { createPortal } from 'react-dom'
import { X, Search } from 'lucide-react'
import { TILE_COLORS } from './format'
import { trapTab } from './focus'
import { MoneyInput } from './MoneyInput'

// Escape closes only the top dialog (one press = one dialog, D10).
// onEnter: Enter in a text/number field saves the dialog, like the SAVE button.
const modalStack = []
// guard: a form to fill in. Once something is typed, a tap outside, the X or Escape asks before the work is lost (Cancel does not ask)
export function Modal({ title, onClose: close, children, footer, wide, full, headExtra, onEnter, guard }) {
  const me = useRef({})
  const box = useRef(null)
  const titleId = useId()
  const [touched, setTouched] = useState(false) // red "what's missing" notes only after the first edit
  const onClose =
    guard && touched && close
      ? async () => {
          if (await askConfirm('Close without saving?', { ok: 'Close without saving', cancel: 'Keep editing' })) close()
        }
      : close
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
        className={'modal' + (wide ? ' wide' : '') + (touched ? '' : ' untouched') + (full ? ' full' : '')}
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
const isBox = (t) => ['input', 'select', 'textarea', MoneyInput].includes(t)
export function Field({ label, children, error, hint }) {
  const auto = useId()
  const kids = Children.toArray(children)
  const i = kids.findIndex((c) => isValidElement(c) && isBox(c.type))
  const one = i >= 0 && kids.filter((c) => isValidElement(c) && isBox(c.type)).length === 1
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
  toastSetter?.({
    msg,
    action: opts.action,
    sticky: opts.error ?? (typeof msg === 'string' && PROBLEM.test(msg)),
    at: Date.now(),
  })
}
// takes away a message that offers something (UNDO) once that can no longer be done
export const dropOffer = () => toastSetter?.((t) => (t?.action ? null : t))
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
    const x = setTimeout(() => setT(null), t.sticky ? 12000 : t.action ? 8000 : 2600)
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
    <div className={'toast' + (t.action ? ' has-action' : '')} role="status" aria-live="polite">
      {t.msg}
      {t.action && (
        <button
          type="button"
          className="toast-do"
          onClick={() => {
            setT(null)
            t.action.fn()
          }}
        >
          {t.action.label}
        </button>
      )}
    </div>
  )
}

// the place on the page that gets printed (made the first time something prints)
function toPrinter(what) {
  if (!document.getElementById('print-root')) {
    const host = document.createElement('div')
    host.id = 'print-root'
    document.body.appendChild(host)
  }
  PrintBus.set?.({ ...what, print: true })
}
// print something that draws its own paper (a receipt)
export const printPaper = (node) => toPrinter({ node, bare: true })
// print any slip (shift report, voucher) on the receipt-sized page
export const printNode = (node) => toPrinter({ node })
// print a full A4 page (quotations, invoices, bills); the print dialog can also save it as a PDF
// title: the name the computer offers for the PDF
export const printA4 = (node, title) => toPrinter({ node, a4: true, title })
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
    ) : data.bare ? (
      data.node
    ) : (
      <div className="receipt-paper">{data.node}</div>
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
