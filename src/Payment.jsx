import { useEffect, useState } from 'react'
import { ArrowLeft, Banknote, CreditCard, QrCode, Wallet, Check, Printer, Mail, Trash2, SplitSquareHorizontal, BookUser } from 'lucide-react'
import { money, r2, roundCash } from './lib'
import { toast } from './ui'
import { isCash, balanceOf } from './retail'
import { printReceiptDirect, openDrawer, printerCfg } from './printer'
import { cdsSend } from './cds'

export const CREDIT = 'Credit (hutang)'
const iconFor = (t) => (isCash(t) ? Banknote : /card|kad/i.test(t) ? CreditCard : /qr/i.test(t) ? QrCode : t === CREDIT ? BookUser : Wallet)

export default function Payment({ db, calc, ticket, customer, onBack, onComplete, onNewSale, canCredit }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [payments, setPayments] = useState([])
  const [split, setSplit] = useState(false)
  const [rounding, setRounding] = useState(0)
  const paid = r2(payments.reduce((a, p) => a + p.amount, 0))
  const remaining = r2(calc.total + rounding - paid)
  const cashDue = roundCash(remaining, s.cashRounding)
  const [cash, setCash] = useState('')
  const [done, setDone] = useState(null)
  const [email, setEmail] = useState(customer?.email || '')
  useEffect(() => { cdsSend({ type: 'pay', total: remaining, currency: s.currency, qr: s.duitnowQr || null }) }, [remaining]) // eslint-disable-line

  const finish = (pays, round, change) => {
    const pointsEarned = customer && s.loyaltyEnabled ? Math.floor((calc.total * s.loyaltyPercent / 100) / (s.pointValue || 0.01)) : 0
    const receipt = onComplete({ payments: pays, rounding: round, change, pointsEarned })
    setDone({ change, receipt: receipt || null, total: r2(calc.total + round) })
    cdsSend({ type: 'done', total: r2(calc.total + round), change, saved: (calc.promos || []).reduce((a, x) => a + x.amount, 0), currency: s.currency })
    const pc = printerCfg()
    if (pc.drawerOnCash && pays.some((p) => isCash(p.type))) openDrawer()
    if (pc.autoPrint && receipt) printReceiptDirect(receipt, db)
  }

  const creditRoom = customer && canCredit && s.creditEnabled !== false && customer.creditLimit > 0 ? Math.max(0, r2(customer.creditLimit - balanceOf(db, customer.id))) : 0
  const payTypes = [...s.paymentTypes, ...(creditRoom > 0 ? [CREDIT] : [])]
  const pay = (type) => {
    const isC = isCash(type)
    if (type === CREDIT) {
      const want = split && Number(cash) > 0 ? r2(Number(cash)) : remaining
      if (want > creditRoom) { toast(`Credit limit reached — ${customer.name} can owe ${m(creditRoom)} more`); return }
    }
    let amount
    if (split) {
      amount = Number(cash) > 0 ? r2(Number(cash)) : remaining
      if (!isC && amount > remaining) amount = remaining
    } else amount = isC ? (Number(cash) > 0 ? r2(Number(cash)) : cashDue) : remaining
    if (amount <= 0) return
    let round = rounding
    let due = remaining
    if (isC && amount >= remaining - 0.0001) {
      // cash closes the sale: apply cash rounding
      const extra = r2(cashDue - remaining)
      round = r2(rounding + extra); due = cashDue
      if (amount < due) { toast('Cash received is less than amount due'); return }
    }
    const change = isC ? r2(Math.max(0, amount - due)) : 0
    const applied = r2(Math.min(amount, due))
    const pays = [...payments, { type, amount: applied, tendered: isC ? amount : applied }]
    if (r2(due - applied) <= 0) { setRounding(round); finish(pays, round, change) }
    else { setPayments(pays); setCash('') }
  }

  if (done) {
    const receipt = done.receipt
    return (
      <div className="payscreen">
        <div className="topbar"><div className="title">Sale complete</div></div>
        <div className="pay-body"><div className="pay-main">
          <div className="done-check"><Check size={48} /></div>
          <div className="grid2" style={{ marginTop: 22, width: '100%', maxWidth: 520, textAlign: 'center' }}>
            <div><div className="pay-amount tnum">{m(done.total)}</div><div className="muted">Total paid</div></div>
            <div><div className="pay-amount tnum" style={{ color: 'var(--brand-600)' }}>{m(done.change)}</div><div className="muted">Change</div></div>
          </div>
          <div className="pay-card">
            <div className="row">
              <input className="input grow" type="email" placeholder="Email receipt to…" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn" disabled={!email || !receipt} onClick={() => {
                const body = receiptText(receipt, db)
                window.open(`mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(s.storeName + ' receipt #' + receipt.no)}&body=${encodeURIComponent(body)}`)
              }}><Mail size={16} />Send</button>
            </div>
            <button className="btn block" style={{ marginTop: 12 }} disabled={!receipt} onClick={() => printReceiptDirect(receipt, db)}><Printer size={18} />PRINT RECEIPT</button>
          </div>
          <button className="btn primary" style={{ marginTop: 22, width: '100%', maxWidth: 560, padding: 18, fontSize: 17 }} onClick={onNewSale}><Check size={20} />NEW SALE</button>
        </div></div>
      </div>
    )
  }

  const quick = (() => {
    const base = split ? remaining : cashDue
    const set = new Set([base])
    for (const n of [1, 5, 10, 20, 50, 100]) { const v = Math.ceil(base / n) * n; if (v > base) set.add(v) }
    return [...set].sort((a, b) => a - b).slice(0, 4)
  })()

  return (
    <div className="payscreen">
      <div className="topbar">
        <button className="iconbtn" onClick={() => (payments.length ? toast('Remove split payments first') : onBack())}><ArrowLeft size={24} /></button>
        <div className="title">{ticket.name || 'Payment'}</div>
        <button className="btn sm" style={{ background: split ? '#fff' : 'transparent', color: split ? 'var(--brand-700)' : '#fff', borderColor: 'rgba(255,255,255,.6)' }} onClick={() => !payments.length && setSplit(!split)}>
          <SplitSquareHorizontal size={16} />SPLIT
        </button>
      </div>
      <div className="pay-body"><div className="pay-main">
        <div className="pay-amount tnum">{m(remaining)}</div>
        <div className="muted">{payments.length ? 'Remaining' : 'Total amount due'}{s.cashRounding && cashDue !== remaining ? ` · cash ${m(cashDue)}` : ''}</div>
        {payments.length > 0 && (
          <div className="pay-card">
            <h4 style={{ margin: '0 0 6px' }}>Payments</h4>
            {payments.map((p, i) => (
              <div className="split-row" key={i}>
                <span style={{ flex: 1 }}>{p.type}</span><b className="tnum">{m(p.amount)}</b>
                <button className="iconbtn" onClick={() => setPayments(payments.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="pay-card">
          <label className="small muted" style={{ fontWeight: 600 }}>{split ? 'AMOUNT FOR THIS PAYMENT' : 'CASH RECEIVED'}</label>
          <input className="input" style={{ fontSize: 24, padding: 14, marginTop: 6 }} type="number" inputMode="decimal" step="0.01" placeholder={(split ? remaining : cashDue).toFixed(2)} value={cash} onChange={(e) => setCash(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pay('Cash')} autoFocus />
          <div className="quick">{quick.map((v) => <button key={v} onClick={() => setCash(String(v))}>{m(v)}</button>)}</div>
          <div className="paytypes">
            {payTypes.map((t) => { const Ic = iconFor(t); return <button key={t} onClick={() => pay(t)}><Ic size={26} />{t.toUpperCase()}</button> })}
          </div>
        </div>
        <div className="muted small" style={{ marginTop: 14 }}>{calc.qty} items · subtotal {m(calc.subtotal)}{calc.discountTotal ? ` · discounts -${m(calc.discountTotal)}` : ''}</div>
      </div></div>
    </div>
  )
}

export function receiptText(r, db) {
  const s = db.settings
  const L = [s.storeName, s.address, '', `Receipt #${r.no}  ${new Date(r.date).toLocaleString('en-GB')}`, '']
  for (const l of r.lines) L.push(`${l.name}\n  ${l.qty} x ${Number(l.price).toFixed(2)} = ${Number(l.gross).toFixed(2)}`)
  L.push('', `Subtotal: ${money(r.subtotal, s)}`)
  if (r.discountTotal) L.push(`Discounts: -${money(r.discountTotal, s)}`)
  for (const t of r.taxBreak || []) L.push(`${t.name}: ${money(t.amount, s)}`)
  if (r.rounding) L.push(`Rounding: ${money(r.rounding, s)}`)
  L.push(`TOTAL: ${money(r.total, s)}`)
  for (const p of r.payments) L.push(`${p.type}: ${money(p.amount, s)}`)
  if (r.change) L.push(`Change: ${money(r.change, s)}`)
  L.push('', s.receiptFooter || '')
  return L.join('\n')
}
