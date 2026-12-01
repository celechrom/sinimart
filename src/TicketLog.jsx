// Ticket history: who started a ticket, who added or changed each item, and when.
// For staff only (cashier, manager, owner) — never printed on receipts or customer statements.
import { useState } from 'react'
import { History, ReceiptText, ChevronRight, ChevronDown } from 'lucide-react'
import { money, fmtDT, fmtTime, fmtDate } from './lib'
import { ReceiptPaper } from './ui'

export const withLog = (t, user, e) => ({ ...t, log: [...(t.log || []), { at: Date.now(), by: user?.id || null, ...e }] })
export const withLogs = (t, user, list) => list.reduce((x, e) => withLog(x, user, e), t)

export function describeEvent(e, m) {
  switch (e.type) {
    case 'create': return 'Started the ticket'
    case 'add': return `Added ${e.name} × ${e.qty}${e.price != null ? ` @ ${m(e.price)}` : ''}`
    case 'return': return `Took back ${e.name} × ${Math.abs(e.qty)}${e.fromNo ? ` (from receipt #${e.fromNo})` : ''}`
    case 'qty': return `Changed quantity of ${e.name}: ${Math.abs(e.from)} → ${Math.abs(e.to)}`
    case 'price': return `Changed price of ${e.name}: ${m(e.from)} → ${m(e.to)}`
    case 'line_discount': return `${e.on ? 'Gave' : 'Removed'} discount ${e.discount} on ${e.name}`
    case 'comment': return `Note on ${e.name}: ${e.text || '(removed)'}`
    case 'remove': return `Removed ${e.name} × ${Math.abs(e.qty)}`
    case 'discount': return `${e.on ? 'Gave' : 'Removed'} ticket discount ${e.name}`
    case 'customer': return `Customer: ${e.name}`
    case 'customer_removed': return `Removed customer ${e.name}`
    case 'level': return e.name ? `Price level: ${e.name}` : 'Back to normal prices'
    case 'points': return `Redeemed ${e.pts} points`
    case 'save': return `Saved the ticket as "${e.name}"`
    case 'open': return `Opened the saved ticket "${e.name}"`
    case 'age': return `Checked age (18+) for ${e.name}`
    case 'edit': return `Changed the ticket name to "${e.name}"${e.comment ? ` · comment: ${e.comment}` : ''}`
    case 'assign': return `Gave the ticket to ${e.name}`
    case 'merge': return `Merged tickets: ${e.name}`
    case 'pay': return `Took payment ${m(e.total)} — ${(e.payments || []).map((p) => `${p.type} ${m(p.amount)}`).join(', ')}`
    default: return e.type
  }
}

export function TicketHistory({ db, log, receipt }) {
  const m = (n) => money(n, db.settings)
  const name = (id) => db.employees.find((x) => x.id === id)?.name || (id ? 'Former staff' : '—')
  const list = log || receipt?.log || []
  if (!list.length) return (
    <div className="muted small" style={{ padding: '8px 0' }}>
      {receipt ? <>Charged by <b>{name(receipt.employeeId)}</b> on {fmtDT(receipt.date)}. Step-by-step ticket history is kept for sales made after this feature was added.</> : 'Nothing on this ticket yet.'}
    </div>
  )
  const start = list.find((e) => e.type === 'create') || list[0]
  const adders = {}
  for (const e of list) if (e.type === 'add') adders[e.by] = (adders[e.by] || 0) + Math.abs(Number(e.qty) || 0)
  const pay = [...list].reverse().find((e) => e.type === 'pay')
  const sameDay = list.every((e) => fmtDate(e.at) === fmtDate(start.at))
  return (
    <div>
      <div className="card card-pad" style={{ background: 'var(--surface-2)', marginBottom: 10 }}>
        <div className="small">Started by <b>{name(start.by)}</b> on {fmtDT(start.at)}</div>
        {Object.keys(adders).length > 0 && <div className="small">Items added by {Object.entries(adders).map(([id, n], i) => <span key={id}>{i ? ', ' : ''}<b>{name(id)}</b> ({n})</span>)}</div>}
        {pay && <div className="small">Paid / charged by <b>{name(pay.by)}</b> on {fmtDT(pay.at)}</div>}
      </div>
      <table className="tbl">
        <thead><tr><th>{sameDay ? 'Time' : 'Date & time'}</th><th>Staff</th><th>What happened</th></tr></thead>
        <tbody>{list.map((e, i) => <tr key={i}><td className="small" style={{ whiteSpace: 'nowrap' }}>{sameDay ? fmtTime(e.at) : fmtDT(e.at)}</td><td className="small"><b>{name(e.by)}</b></td>
          <td className="small" style={{ color: e.type === 'remove' || e.type === 'customer_removed' ? 'var(--danger)' : e.type === 'pay' ? 'var(--ok)' : undefined }}>{describeEvent(e, m)}</td></tr>)}</tbody>
      </table>
      <div className="muted small" style={{ marginTop: 6 }}>For staff only — not shown on receipts or customer statements.</div>
    </div>
  )
}

// Receipt with a switch to its ticket history (staff screens)
export function ReceiptView({ db, receipt }) {
  const [tab, setTab] = useState('receipt')
  return (
    <>
      <div className="seg" style={{ marginBottom: 10 }}>
        <button className={tab === 'receipt' ? 'on' : ''} onClick={() => setTab('receipt')}><ReceiptText size={14} /> Receipt</button>
        <button className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}><History size={14} /> Ticket history</button>
      </div>
      {tab === 'receipt' ? <div style={{ background: 'var(--bg)', padding: 12, borderRadius: 8 }}><ReceiptPaper receipt={receipt} db={db} /></div> : <TicketHistory db={db} receipt={receipt} />}
    </>
  )
}

// A customer's hutang / prepaid account, each purchase with its ticket history
export function CreditHistory({ db, customerId, limit = 60 }) {
  const m = (n) => money(n, db.settings)
  const [open, setOpen] = useState(null)
  const name = (id) => db.employees.find((x) => x.id === id)?.name || '—'
  const all = (db.creditTx || []).filter((t) => t.customerId === customerId).sort((a, b) => a.at - b.at)
  // balance after each entry: plus = the customer owes, minus = prepaid money left
  const after = {}; let run = 0
  for (const t of all) { run = Math.round((run + (t.type === 'payment' ? -t.amount : t.amount)) * 100) / 100; after[t.id] = run }
  const balText = (b) => (b > 0 ? `owes ${m(b)}` : b < 0 ? `prepaid ${m(-b)}` : 'settled')
  const tx = [...all].reverse().slice(0, limit)
  if (!tx.length) return <div className="muted small">No credit or prepaid history yet</div>
  return (
    <table className="tbl"><thead><tr><th>Date</th><th>What</th><th className="hide-sm">Staff</th><th className="num">Amount</th><th className="num">Balance after</th></tr></thead>
      <tbody>{tx.map((t) => {
        const r = t.receiptId ? db.receipts.find((x) => x.id === t.receiptId) : null
        const isOpen = open === t.id
        return [
          <tr key={t.id} className={r ? 'click' : ''} onClick={() => r && setOpen(isOpen ? null : t.id)}>
            <td className="small">{fmtDT(t.at)}</td>
            <td className="small">{r && (isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />)} {t.type === 'payment' ? (t.amount < 0 ? 'Reversed' : t.note === 'Top up' ? 'Top up' : 'Payment') + (t.method ? ` (${t.method})` : '') + (t.reversed ? ' — reversed' : '') : t.type === 'adjust' ? 'Adjustment' : t.amount < 0 ? `Refund #${t.receiptNo || ''}` : `Purchase #${t.receiptNo || ''}`}{r && <span className="muted"> · {r.lines.length} item{r.lines.length === 1 ? '' : 's'}</span>}</td>
            <td className="hide-sm small">{name(t.employeeId)}</td>
            <td className="num" style={{ color: (t.type === 'payment') === (t.amount > 0) ? 'var(--ok)' : undefined }}>{m(Math.abs(t.amount))}<div className="small muted">{t.type === 'payment' ? (t.amount > 0 ? 'paid in' : 'taken back') : t.amount < 0 ? 'off the bill' : t.type === 'adjust' ? 'added' : 'on account'}</div></td>
            <td className="num small">{balText(after[t.id])}</td>
          </tr>,
          isOpen && <tr key={t.id + 'h'}><td colSpan={5} style={{ background: 'var(--surface-2)' }}>
            <div className="small" style={{ marginBottom: 6 }}>{r.lines.map((l) => `${l.name} × ${l.qty}`).join(' · ')}</div>
            <TicketHistory db={db} receipt={r} />
          </td></tr>,
        ]
      })}</tbody>
    </table>
  )
}
