// Pay screen: the screen after a sale is done, the screen that says how much change to give back, the receipt text.
import {
  Banknote,
  CreditCard,
  QrCode,
  BookUser,
  Gift,
  Wallet,
  Check,
  MessageCircle,
  Mail,
  Printer,
  ArrowLeft,
  Undo2,
} from 'lucide-react'
import { payKind } from '../money/payKinds'
import { openExternal, waLink, emailOk, roundCash, fmtDT, money } from '../core/format'
import { printReceiptDirect } from '../devices/printer'
import { getLang, tr } from '../core/i18n'
import { clip } from '../core/valid'
import { paymentNotes } from './paymentNotes'

const ICON = { cash: Banknote, card: CreditCard, qr: QrCode, credit: BookUser, voucher: Gift }

export const iconFor = (s, t) => ICON[payKind(s, t)] || Wallet

// (part of Payment)
export function SaleDoneScreen({
  training,
  part,
  done,
  calc,
  m,
  prior,
  receipt,
  touched: touchedRef,
  phone,
  s,
  setPhone,
  db,
  email,
  setEmail,
  onNewSale,
}) {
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
              touchedRef.current = true
            }}
            onFocusCapture={() => {
              touchedRef.current = true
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

// (part of Payment)
export function GiveChangeScreen({
  onBack,
  ticket,
  pureReturn,
  giveBack,
  training,
  m,
  calc,
  s,
  noShift,
  payBack,
  finish,
}) {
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
