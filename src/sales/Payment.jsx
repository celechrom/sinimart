import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Banknote,
  CreditCard,
  QrCode,
  Wallet,
  Check,
  Printer,
  Mail,
  Trash2,
  SplitSquareHorizontal,
  BookUser,
  Gift,
  MessageCircle,
  Undo2,
} from 'lucide-react'
import { money, r2, roundCash, fmtDT, waLink, openExternal, emailOk, fmtIso } from '../core/format'
import { toast, askConfirm } from '../core/ui'
import { balanceOf } from '../customers/credit'
import { printReceiptDirect, openDrawer, printerCfg } from '../devices/printer'
import { cdsSend } from './cds'
import { findVoucher, voucherState, voucherBalance } from '../money/voucherLedger'
import { tr, getLang } from '../core/i18n'
import { saleQrText, qrDataUrl, shopQr } from '../money/duitnow'
import { clip, RESERVED_PAY } from '../core/valid'
import { useStore } from '../core/store'
import { Modal } from '../core/ui'
import { pointsFor } from './refunds'
import { CREDIT, VOUCHER, payKind, isCashPay } from '../money/payKinds'
import { cashOptions } from '../money/cashQuick'
import { cashNeedsShift } from '../money/money'
import { paymentNotes } from './paymentNotes'

// how long the "Sale complete" screen stays before the next sale starts
const DONE_MS = 10000
const ICON = { cash: Banknote, card: CreditCard, qr: QrCode, credit: BookUser, voucher: Gift }
const iconFor = (s, t) => ICON[payKind(s, t)] || Wallet

// prior: money already paid on this saved ticket (part payments), so only the balance is asked for
// part: set when the cashier pays only an amount of the ticket (calc.total is then that amount); { balanceAfter } is what stays on the ticket
export default function Payment({
  db,
  calc,
  ticket,
  customer,
  onBack,
  onComplete,
  onNewSale,
  training,
  prior = 0,
  part = null,
}) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [payments, setPayments] = useState([])
  const [split, setSplit] = useState(false)
  const [rounding, setRounding] = useState(0)
  const paid = r2(payments.reduce((a, p) => a + p.amount, 0))
  const remaining = r2(calc.total + rounding - paid - prior)
  const cashDue = roundCash(remaining, s.cashRounding)
  const [cash, setCash] = useState('')
  const [done, setDone] = useState(null)
  // the "Sale complete" screen goes back to a new sale by itself after 10 seconds (the receipt prints on its own if auto-print is on);
  // touching the phone, e-mail or print options keeps it open for as long as the cashier needs
  const touched = useRef(false)
  useEffect(() => {
    if (!done) return
    const t = setTimeout(() => {
      if (!touched.current && !window.__keepSaleDone) onNewSale()
    }, DONE_MS) // __keepSaleDone: set by the browser tests that read this screen
    return () => clearTimeout(t)
  }, [done]) // eslint-disable-line
  const [email, setEmail] = useState(customer?.email || '')
  const [phone, setPhone] = useState(customer?.phone || '')
  const [vcode, setVcode] = useState(null) // voucher code being entered
  const giveBack = calc.total < 0
  const pureReturn = giveBack && !calc.lines.some((l) => l.qty > 0)
  const { storeId } = useStore()
  // cash only goes in or out of the drawer while a shift is open in this shop (every role)
  const noShift = cashNeedsShift(db, storeId, training)
  const shiftMsg = 'Open a shift first — cash is counted in the shift. Menu → Shift, or pay another way.'
  const qrImg = shopQr(db, storeId).image
  const qrText = giveBack ? null : saleQrText(db, storeId, remaining)
  const [showQr, setShowQr] = useState(false)
  useEffect(() => {
    cdsSend({
      type: 'pay',
      total: giveBack ? 0 : remaining,
      currency: s.currency,
      qr: giveBack ? null : qrImg || null,
      qrText,
    })
  }, [remaining]) // eslint-disable-line

  const finish = (pays, round, change) => {
    const pointsEarned = customer && !training && !part ? pointsFor(calc.total, s) : 0
    const receipt = onComplete({ payments: pays, rounding: round, change, pointsEarned })
    setDone({ change, receipt: receipt || null, total: r2(calc.total + round - prior) })
    cdsSend({
      type: 'done',
      total: r2(calc.total + round - prior),
      change,
      saved: (calc.promos || []).reduce((a, x) => a + x.amount, 0),
      currency: s.currency,
    })
    const pc = printerCfg()
    if (!training && pc.drawerOnCash && pays.some((p) => isCashPay(s, p.type) && p.amount !== 0)) openDrawer()
    if (pc.autoPrint && receipt) printReceiptDirect(receipt, db)
  }

  const bal = customer ? balanceOf(db, customer.id) : 0
  const creditRoom =
    customer && s.creditEnabled !== false ? Math.max(0, r2((Number(customer.creditLimit) || 0) - bal)) : 0
  const hasVouchers = (db.vouchers || []).length > 0
  // built-in buttons (credit, voucher) never come from the payment type list a second time
  // the credit (hutang) tile is always on the pay screen while credit is allowed, so nobody has to guess where it went:
  // without a customer, a limit or room left it has a dashed edge and says why when tapped
  const creditOn = s.creditEnabled !== false
  const payTypes = [
    ...s.paymentTypes.filter((t) => !RESERVED_PAY.test(t)),
    ...(creditOn && !part ? [CREDIT] : []),
    ...(hasVouchers ? [VOUCHER] : []),
  ]
  // the credit button says how much can still go on the account (prepaid money first)
  const label = (t) =>
    t === CREDIT
      ? bal < 0 && !(customer?.creditLimit > 0)
        ? `PREPAID (${m(-bal)})`
        : bal < 0
          ? `PREPAID ${m(-bal)} + CREDIT`
          : creditRoom > 0
            ? `CREDIT (HUTANG) · ${m(creditRoom)} left`
            : !customer
              ? 'CREDIT (HUTANG)'
              : customer.creditLimit > 0
                ? 'CREDIT (HUTANG) · limit reached'
                : 'CREDIT (HUTANG) · no limit set'
      : t === VOUCHER
        ? 'GIFT VOUCHER'
        : t.toUpperCase()

  const applyVoucher = (code) => {
    const v = findVoucher(db, code)
    const st = voucherState(db, v)
    if (st !== 'active') {
      toast(`Voucher ${String(code).toUpperCase()}: ${st}`)
      return
    }
    if (payments.some((p) => p.voucherId === v.id)) {
      toast('This voucher is already used on this sale')
      return
    }
    const amount = r2(Math.min(voucherBalance(db, v), remaining))
    const pays = [...payments, { type: VOUCHER, amount, tendered: amount, voucherId: v.id, voucherCode: v.code }]
    setVcode(null)
    if (r2(remaining - amount) <= 0) finish(pays, rounding, 0)
    else {
      setPayments(pays)
      toast(`Voucher ${v.code}: ${m(amount)} used — ${m(r2(remaining - amount))} left to pay`)
    }
  }

  const pay = async (type, sure, given) => {
    // given: an amount tapped on a quick button
    if (type === VOUCHER) {
      setVcode('')
      return
    }
    const isC = isCashPay(s, type)
    if (remaining <= 0) return
    if (isC && noShift) {
      toast(shiftMsg)
      return
    }
    if (type === CREDIT) {
      if (!customer) {
        toast('Add the customer to the ticket first')
        return
      }
      const want = split && Number(cash) > 0 ? r2(Number(cash)) : remaining
      if (want > creditRoom) {
        toast(
          bal < 0 && !(customer.creditLimit > 0)
            ? `Prepaid balance is only ${m(creditRoom)}`
            : !(customer.creditLimit > 0)
              ? `${customer.name} has no hutang limit yet — the owner sets it in Back Office → Customers`
              : `Credit limit reached — ${customer.name} can owe ${m(creditRoom)} more`,
        )
        return
      }
    }
    const typed = given > 0 ? r2(given) : Number(cash) > 0 ? r2(Number(cash)) : 0
    if (isC) {
      // cash pays the rounded amount: RM 2.01 is settled with RM 2.00; RM 0.01–0.02 left rounds to nothing
      const due = cashDue
      if (due <= 0) {
        const round = r2(rounding - remaining)
        setRounding(round)
        finish(payments, round, 0)
        return
      }
      const amount = typed || due
      if (amount >= due - 0.0001) {
        const round = r2(rounding + due - remaining)
        setRounding(round)
        finish([...payments, { type, amount: due, tendered: amount }], round, r2(amount - due))
        return
      }
      if (!split && !payments.length) {
        toast(`Cash received is less than ${m(due)}`)
        return
      }
      setPayments([...payments, { type, amount, tendered: amount }])
      setCash('')
      return
    }
    // card, QR, e-wallet, credit: never more than what is left
    if (typed > remaining + 0.0001) {
      toast(`${type}: the most you can charge is ${m(remaining)}`)
      return
    }
    const amount = typed || remaining
    const pays = [...payments, { type, amount, tendered: amount }]
    // card / QR / e-wallet can't be undone: one short check before the sale is finished
    if (
      !sure &&
      !(await askConfirm(
        <>
          <b>
            {label(type)}: {m(amount)}
          </b>
          <p>
            {type === CREDIT
              ? `Put ${m(amount)} on ${customer?.name}'s account?`
              : 'Has the payment gone through (terminal approved / payment notification received)?'}
          </p>
        </>,
        { ok: type === CREDIT ? 'YES, ON ACCOUNT' : 'YES, PAID', cancel: 'Not yet' },
      ))
    )
      return
    if (r2(remaining - amount) <= 0) finish(pays, rounding, 0)
    else {
      setPayments(pays)
      setCash('')
    }
  }
  // exchange where the customer gets money back
  const payBack = async (type) => {
    const due = isCashPay(s, type) ? roundCash(calc.total, s.cashRounding) : calc.total
    if (isCashPay(s, type) && noShift) {
      toast(shiftMsg)
      return
    }
    if (
      !(await askConfirm(
        <>
          <b>
            Give back {m(Math.abs(due))} by {type}?
          </b>
          <p>This finishes the {pureReturn ? 'return' : 'exchange'} and can't be undone.</p>
        </>,
        { ok: 'GIVE BACK' },
      ))
    )
      return
    finish([{ type, amount: due, tendered: due }], r2(due - calc.total), 0)
  }

  // Escape does what the Back arrow does (not on the finished sale, and not while a pop-up is open)
  const splitOn = payments.length > 0
  useEffect(() => {
    if (done) return
    const k = (e) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.modal-wrap')) {
        e.preventDefault()
        if (splitOn) toast('Remove split payments first')
        else onBack()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [done, splitOn, onBack])

  if (done) {
    const receipt = done.receipt
    return (
      <div className="payscreen">
        <header className="topbar">
          <h1 className="title">
            {training
              ? 'Training sale complete (not saved)'
              : part
                ? 'Payment taken'
                : done.total < 0
                  ? calc.lines.some((l) => l.qty > 0)
                    ? 'Exchange complete'
                    : 'Return complete'
                  : 'Sale complete'}
          </h1>
        </header>
        <div className="pay-body">
          <div className="pay-main">
            <div className="done-check">
              <Check size={48} />
            </div>
            <div className="grid2" style={{ marginTop: 22, width: '100%', maxWidth: 520, textAlign: 'center' }}>
              <div>
                <div className="pay-amount tnum">{m(Math.abs(done.total))}</div>
                <div className="muted">
                  {done.total < 0 ? 'Given back' : part ? 'Paid now' : prior > 0 ? 'Paid now (balance)' : 'Total paid'}
                </div>
              </div>
              {part && (
                <div>
                  <div className="pay-amount tnum" style={{ color: 'var(--brand-600)' }}>
                    {m(receipt?.balanceAfter ?? part.balanceAfter)}
                  </div>
                  <div className="muted">Balance left on the ticket</div>
                </div>
              )}
              {done.total >= 0 && (
                <div>
                  <div className="pay-amount tnum" style={{ color: 'var(--brand-600)' }}>
                    {m(done.change)}
                  </div>
                  <div className="muted">Change</div>
                </div>
              )}
            </div>
            <div
              className="pay-card"
              onPointerDownCapture={() => {
                touched.current = true
              }}
              onFocusCapture={() => {
                touched.current = true
              }}
            >
              <label htmlFor="rc-phone" className="small muted" style={{ fontWeight: 600 }}>
                WhatsApp receipt
              </label>
              <div className="row">
                <input
                  id="rc-phone"
                  className="input grow"
                  type="tel"
                  inputMode="tel"
                  placeholder="Customer's phone for WhatsApp receipt"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
                <button
                  className="btn"
                  disabled={!phone.replace(/\D/g, '') || !receipt}
                  onClick={() => openExternal(waLink(phone, receiptText(receipt, db)))}
                >
                  <MessageCircle size={16} />
                  WhatsApp
                </button>
              </div>
              <label
                htmlFor="rc-email"
                className="small muted"
                style={{ fontWeight: 600, display: 'block', marginTop: 10 }}
              >
                Email receipt
              </label>
              <div className="row">
                <input
                  id="rc-email"
                  className="input grow"
                  type="email"
                  placeholder="Email receipt to…"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <button
                  className="btn"
                  disabled={!email || !emailOk(email) || !receipt}
                  onClick={() =>
                    openExternal(
                      `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(s.storeName + ' receipt #' + receipt.no)}&body=${encodeURIComponent(receiptText(receipt, db, true))}`,
                    )
                  }
                >
                  <Mail size={16} />
                  Send
                </button>
              </div>
              <button
                className="btn block"
                style={{ marginTop: 12 }}
                disabled={!receipt}
                onClick={() => printReceiptDirect(receipt, db)}
              >
                <Printer size={18} />
                PRINT RECEIPT
              </button>
            </div>
            <button
              className="btn primary"
              style={{ marginTop: 22, width: '100%', maxWidth: 560, padding: 18, fontSize: 17 }}
              onClick={onNewSale}
            >
              <Check size={20} />
              NEW SALE
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (giveBack || remaining === 0) {
    return (
      <div className="payscreen">
        <header className="topbar">
          <button className="iconbtn" aria-label="Back" onClick={onBack}>
            <ArrowLeft size={24} />
          </button>
          <h1 className="title">{ticket.name || (pureReturn ? 'Return' : giveBack ? 'Exchange' : 'Payment')}</h1>
        </header>
        <div className="pay-body">
          <div className="pay-main">
            {training && (
              <div className="training-bar" style={{ borderRadius: 8, marginBottom: 12 }}>
                TRAINING — nothing is saved
              </div>
            )}
            <div className="pay-amount tnum">{m(giveBack ? Math.abs(calc.total) : 0)}</div>
            <div className="muted">
              {giveBack ? (
                <>
                  Give back to the customer{pureReturn ? '' : ' (returned items are worth more)'}
                  {s.cashRounding && roundCash(calc.total, s.cashRounding) !== calc.total
                    ? ` · in cash ${m(Math.abs(roundCash(calc.total, s.cashRounding)))}`
                    : ''}
                </>
              ) : (
                'Nothing to pay'
              )}
            </div>
            <div className="pay-card">
              {noShift && (
                <div className="rv-warn" style={{ marginBottom: 8 }}>
                  No shift is open in this shop — cash can't be taken or given back until one is opened.
                </div>
              )}
              <div className="paytypes">
                {giveBack ? (
                  s.paymentTypes.map((t) => {
                    const Ic = iconFor(s, t)
                    return (
                      <button key={t} onClick={() => payBack(t)}>
                        <Undo2 size={22} />
                        <Ic size={22} />
                        {t.toUpperCase()}
                      </button>
                    )
                  })
                ) : (
                  <button onClick={() => finish([{ type: s.paymentTypes[0] || 'Cash', amount: 0, tendered: 0 }], 0, 0)}>
                    <Check size={26} />
                    COMPLETE
                  </button>
                )}
              </div>
            </div>
            <div className="muted small" style={{ marginTop: 14 }}>
              {(() => {
                const u = (l) => (Number.isInteger(l.qty) ? Math.abs(l.qty) : 1)
                const back = calc.lines.filter((l) => l.qty < 0).reduce((x, l) => x + u(l), 0),
                  now = calc.lines.filter((l) => l.qty > 0).reduce((x, l) => x + u(l), 0)
                return `${back} returned${pureReturn ? '' : ` · ${now} new item${now === 1 ? '' : 's'}`}`
              })()}
            </div>
          </div>
        </div>
      </div>
    )
  }

  const quick = split
    ? [...new Set([remaining, cashDue, r2(remaining / 2)].filter((v) => v > 0))].sort((a, b) => a - b)
    : cashOptions(cashDue)
  // cash has no tile of its own: tap an amount (pays at once), or type it and press the orange button
  const cashType = s.paymentTypes.find((t) => !RESERVED_PAY.test(t) && isCashPay(s, t))
  const otherTypes = payTypes.filter((t) => !isCashPay(s, t))

  return (
    <div className="payscreen">
      <header className="topbar">
        <button
          className="iconbtn"
          aria-label="Back"
          onClick={() => (payments.length ? toast('Remove split payments first') : onBack())}
        >
          <ArrowLeft size={24} />
        </button>
        <h1 className="title">{ticket.name || 'Payment'}</h1>
        <button
          className="btn sm"
          style={{
            background: split ? '#fff' : 'transparent',
            color: split ? 'var(--brand-deep)' : '#fff',
            borderColor: 'rgba(255,255,255,.6)',
          }}
          onClick={() => !payments.length && setSplit(!split)}
        >
          <SplitSquareHorizontal size={16} />
          SPLIT
        </button>
      </header>
      <div className="pay-body">
        <div className="pay-main">
          {training && (
            <div className="training-bar" style={{ borderRadius: 8, marginBottom: 12 }}>
              TRAINING — not a real sale
            </div>
          )}
          <div className="pay-amount tnum">{m(remaining)}</div>
          <div className="muted">
            {payments.length ? 'Remaining' : 'Total amount due'}
            {s.cashRounding && cashDue !== remaining ? ` · cash ${m(cashDue)}` : ''}
          </div>
          {payments.length > 0 && (
            <div className="pay-card">
              <h4 style={{ margin: '0 0 6px' }}>Payments</h4>
              {payments.map((p, i) => (
                <div className="split-row" key={i}>
                  <span style={{ flex: 1 }}>
                    {p.type}
                    {p.voucherCode ? ' ' + p.voucherCode : ''}
                  </span>
                  <b className="tnum">{m(p.amount)}</b>
                  <button
                    className="iconbtn"
                    aria-label={'Remove payment ' + p.type}
                    onClick={() => setPayments(payments.filter((_, j) => j !== i))}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {vcode != null && (
            <div className="pay-card">
              <label className="small muted" style={{ fontWeight: 600 }}>
                SCAN OR TYPE THE VOUCHER CODE
              </label>
              <div className="row" style={{ marginTop: 6 }}>
                <input
                  className="input grow caps"
                  style={{ fontSize: 20, padding: 12 }}
                  autoFocus
                  value={vcode}
                  onChange={(e) => setVcode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === 'Enter' && vcode.trim() && applyVoucher(vcode)}
                  placeholder="GV…"
                />
                <button className="btn primary" disabled={!vcode.trim()} onClick={() => applyVoucher(vcode)}>
                  USE
                </button>
                <button className="btn ghost" onClick={() => setVcode(null)}>
                  Cancel
                </button>
              </div>
              {vcode.trim().length >= 6 &&
                (() => {
                  const v = findVoucher(db, vcode)
                  return v ? (
                    <div className="small" style={{ marginTop: 6 }}>
                      {voucherState(db, v)} · balance {m(voucherBalance(db, v))}
                      {v.expiry ? ' · valid until ' + fmtIso(v.expiry) : ''}
                    </div>
                  ) : null
                })()}
            </div>
          )}
          <div className="pay-card">
            <label htmlFor="pay-cash" className="small muted" style={{ fontWeight: 600 }}>
              {split ? 'AMOUNT FOR THIS PAYMENT' : 'CASH RECEIVED'}
            </label>
            <input
              id="pay-cash"
              className="input"
              style={{ fontSize: 24, padding: 14, marginTop: 6 }}
              type="number"
              inputMode="decimal"
              step="0.01"
              placeholder={(split ? remaining : cashDue).toFixed(2)}
              value={cash}
              onChange={(e) => setCash(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && cashType && pay(cashType)}
              autoFocus={vcode == null}
            />
            <div className="quick">
              {quick.map((v) => (
                <button key={v} onClick={() => (split || !cashType ? setCash(String(v)) : pay(cashType, true, v))}>
                  {m(v)}
                </button>
              ))}
            </div>
            {noShift && (
              <div className="rv-warn" style={{ margin: '8px 0' }}>
                No shift is open in this shop — take card, QR or e-wallet, or open a shift for cash.
              </div>
            )}
            <div className="paytypes">
              {otherTypes.map((t) => {
                const Ic = iconFor(s, t)
                const dim = t === CREDIT && !(customer && creditRoom > 0)
                return (
                  <button key={t} style={dim ? { borderStyle: 'dashed' } : undefined} onClick={() => pay(t)}>
                    <Ic size={26} />
                    {label(t)}
                  </button>
                )
              })}
            </div>
            {(qrText || qrImg) && (
              <button className="btn block" style={{ marginTop: 10 }} onClick={() => setShowQr(true)}>
                <QrCode size={18} />
                SHOW DUITNOW QR{qrText ? ' · ' + m(remaining) : ''}
              </button>
            )}
            {cashType && (
              <button
                className="btn primary block"
                style={{ marginTop: 10, padding: 16, fontSize: 18 }}
                onClick={() => pay(cashType)}
              >
                <Banknote size={22} />
                <span>PAY CASH</span>
                <span> · {m(Number(cash) > 0 ? r2(Number(cash)) : split ? remaining : cashDue)}</span>
              </button>
            )}
          </div>
          {showQr && (
            <Modal
              title={qrText ? `Scan to pay ${m(remaining)}` : 'Scan to pay with DuitNow QR'}
              onClose={() => setShowQr(false)}
              footer={
                <button
                  className="btn primary"
                  onClick={() => {
                    setShowQr(false)
                    const t = s.paymentTypes.find((x) => payKind(s, x) === 'qr')
                    if (t) pay(t, true)
                  }}
                >
                  CUSTOMER HAS PAID
                </button>
              }
            >
              <div style={{ textAlign: 'center' }}>
                <img
                  src={qrText ? qrDataUrl(qrText, 320) : qrImg}
                  alt="DuitNow QR"
                  style={{ width: 300, height: 300, objectFit: 'contain' }}
                />
                <div className="muted small">
                  {qrText ? 'The amount is already filled in.' : 'The customer types the amount: ' + m(remaining)} Check
                  the payment notification before you press "Customer has paid".
                </div>
              </div>
            </Modal>
          )}
          <div
            className="muted small"
            style={{ marginTop: 14 }}
          >{`${calc.qty} item${calc.qty === 1 ? '' : 's'} · subtotal ${m(calc.subtotal)}${calc.discountTotal ? ` · discounts -${m(calc.discountTotal)}` : ''}${calc.taxAdded ? ` · tax +${m(calc.taxAdded)}` : ''}${calc.taxIncluded ? ` · incl. tax ${m(calc.taxIncluded)}` : ''}`}</div>
        </div>
      </div>
    </div>
  )
}

// Plain-text receipt (WhatsApp / email), in the receipt language
// plain: no WhatsApp *bold* marks (for email)
export function receiptText(r, db, plain = false) {
  const s = db.settings,
    L0 = s.receiptLang || getLang(),
    t = (k) => tr(k, L0)
  const b = (x) => (plain ? x : `*${x}*`)
  const shop = db.stores?.find((x) => x.id === r.storeId)
  const emp = db.employees.find((e) => e.id === r.employeeId)
  const cust = db.customers.find((c) => c.id === r.customerId)
  const L = [
    b(s.storeName),
    shop && shop.name !== s.storeName ? shop.name : null,
    shop?.address || s.address,
    '',
    `${t('Receipt')} #${r.no}  ${fmtDT(r.date)}`,
    `${t('Cashier')}: ${clip(emp?.name || '-', 30)}`,
  ].filter((x) => x !== null)
  if (r.training) L.unshift('*** TRAINING — NOT A RECEIPT ***')
  if (r.type === 'refund')
    L.push('*** ' + t('REFUND') + ' ***' + (r.refundOfNo ? ` (${t('Refund of receipt')} #${r.refundOfNo})` : ''))
  if (r.type === 'ticket_payment')
    L.push('*** ' + t('PAYMENT ON TICKET') + ' ***' + (r.ticketName ? ' ' + r.ticketName : ''))
  L.push('')
  for (const l of r.lines)
    L.push(
      `${l.qty < 0 ? t('RETURN') + ': ' : ''}${l.name}\n  ${Math.abs(l.qty)} x ${Number(l.price).toFixed(2)} = ${Number(l.gross).toFixed(2)}`,
    )
  if (r.type === 'ticket_payment') L.push(b(`${t('Paid')}: ${money(r.paid, s)}`))
  else {
    L.push('', `${t('Subtotal')}: ${money(r.subtotal, s)}`)
    if (r.discountTotal) L.push(`${t('Discounts')}: -${money(r.discountTotal, s)}`)
    for (const x of r.taxBreak || []) L.push(`${x.name}: ${money(x.amount, s)}`)
    if (r.rounding) L.push(`${t('Rounding')}: ${money(r.rounding, s)}`)
    L.push(b(`${t('TOTAL')}: ${money(r.total, s)}`))
  }
  for (const p of r.payments)
    L.push(
      `${p.type}${p.voucherCode ? ' ' + p.voucherCode : ''}: ${money(p.tendered > p.amount && r.change > 0 ? p.tendered : p.amount, s)}`,
    )
  for (const [k, v] of paymentNotes(r, t, (n) => money(n, s))) L.push(`${k}: ${v}`)
  if (r.change) L.push(`${t('Change')}: ${money(r.change, s)}`)
  if (r.creditBalance != null)
    L.push(
      `${r.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed')}: ${money(Math.abs(r.creditBalance), s)}`,
    )
  if (cust) {
    if (r.pointsRedeemed > 0) L.push(`${t('Points redeemed')}: ${r.pointsRedeemed}`)
    if (r.pointsEarned > 0) L.push(`${t('Points earned')}: ${r.pointsEarned}`)
    if (r.pointsReversed > 0) L.push(`${t('Points taken back')}: -${r.pointsReversed}`)
    if (r.pointsEarned > 0 || r.pointsRedeemed > 0 || r.pointsReversed > 0)
      L.push(`${t('Points balance')}: ${cust.points}`)
  }
  if (r.type !== 'refund' && !(r.total < 0)) L.push('', s.receiptFooter || '')
  return L.join('\n')
}
