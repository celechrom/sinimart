// Back Office → Credit & prepaid accounts.
import { useState } from 'react'
import { Download, Copy, Send } from 'lucide-react'
import { logAudit } from '../core/audit'
import { money, r2, fmtDT, fmtDate, downloadFile, toCsv, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { Toolbar, Modal, toast, askConfirm, rowButton } from '../core/ui'
import { balanceOf, addCredit } from './credit'
import { receiveCreditPayment } from '../money/money'
import { CreditHistory } from '../sales/TicketLog'
import { bigMoneyOk, askReason } from '../staff/ManagerPin'

// Customer credit (hutang)
export function CreditAccounts({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [sel, setSel] = useState(null)
  const [pay, setPay] = useState('')
  const [method, setMethod] = useState(s.paymentTypes[0])
  const rows = db.customers
    .map((c) => {
      const bal = balanceOf(db, c.id)
      const tx = (db.creditTx || []).filter((t) => t.customerId === c.id)
      // age of the oldest unpaid charge (first-in-first-out)
      let paid = tx.filter((t) => t.type === 'payment').reduce((a, t) => a + t.amount, 0),
        oldest = null
      for (const t of tx.filter((x) => x.type === 'charge').sort((a, b) => a.at - b.at)) {
        if (paid >= t.amount) {
          paid -= t.amount
          continue
        }
        oldest = t.at
        break
      }
      return {
        c,
        bal,
        last: Math.max(0, ...tx.map((t) => t.at)),
        days: oldest ? Math.floor((rightNow() - oldest) / 86400000) : 0,
      }
    })
    .filter((r) => r.bal !== 0 || r.c.creditLimit > 0)
    .sort((a, b) => b.bal - a.bal)
  const total = r2(rows.reduce((a, r) => a + Math.max(0, r.bal), 0))
  const cust = sel && db.customers.find((c) => c.id === sel)
  const statement = (c) => {
    const L = [`*${s.storeName} — credit statement*`, c.name, `As of ${fmtDT(Date.now())}`, '']
    for (const t of (db.creditTx || [])
      .filter((x) => x.customerId === c.id)
      .sort((a, b) => a.at - b.at)
      .slice(-25))
      L.push(
        `${fmtDate(t.at)}  ${t.type === 'payment' ? 'Payment' : t.amount < 0 ? 'Refund' : 'Purchase'}${t.receiptNo ? ' #' + t.receiptNo : ''}  ${t.type === 'payment' ? '-' : ''}${m(Math.abs(t.amount))}`,
      )
    L.push('', `*Balance owed: ${m(balanceOf(db, c.id))}*`, 'Thank you!')
    return L.join('\n')
  }
  return (
    <>
      <div className="card kpis">
        <div className="kpi">
          <div className="l">Total owed to you</div>
          <div className="v">{m(total)}</div>
        </div>
        <div className="kpi">
          <div className="l">Customers owing</div>
          <div className="v">{rows.filter((r) => r.bal > 0).length}</div>
        </div>
        <div className="kpi">
          <div className="l">Owing more than 30 days</div>
          <div className="v" style={{ color: 'var(--danger)' }}>
            {rows.filter((r) => r.bal > 0 && r.days > 30).length}
          </div>
        </div>
      </div>
      <Toolbar>
        <div className="muted small grow">
          Set a credit limit on a customer (Customers → edit) to allow "Credit (hutang)" at the POS.
        </div>
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              'credit-balances.csv',
              toCsv([
                ['Customer', 'Phone', 'Limit', 'Owed', 'Oldest unpaid (days)'],
                ...rows.map((r) => [r.c.name, r.c.phone, r.c.creditLimit, r.bal, r.days]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Customer</th>
              <th className="hide-sm">Phone</th>
              <th className="num">Limit</th>
              <th className="num">Owes / prepaid</th>
              <th className="num">Oldest unpaid</th>
              <th className="hide-sm">Last activity</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.c.id}
                className="click"
                {...rowButton(() => {
                  setSel(r.c.id)
                  setPay(String(Math.max(0, r.bal)))
                })}
              >
                <td>{r.c.name}</td>
                <td className="hide-sm">{r.c.phone || '—'}</td>
                <td className="num">{m(r.c.creditLimit)}</td>
                <td className="num">
                  <b style={{ color: r.bal > 0 ? 'var(--danger)' : r.bal < 0 ? 'var(--ok)' : undefined }}>
                    {m(Math.abs(r.bal))}
                  </b>
                  <div className="small muted">{r.bal > 0 ? 'owes' : r.bal < 0 ? 'prepaid' : 'settled'}</div>
                </td>
                <td className="num" style={{ color: r.days > 30 ? 'var(--danger)' : undefined }}>
                  {r.bal > 0 ? `${r.days} days` : '—'}
                </td>
                <td className="hide-sm small">{r.last ? fmtDT(r.last) : '—'}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No credit accounts yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {cust && (
        <Modal wide title={`${cust.name} — credit`} onClose={() => setSel(null)}>
          <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            <div className="grow">
              {(() => {
                const b = balanceOf(db, cust.id)
                return (
                  <>
                    <div className="small muted">{b < 0 ? 'Prepaid balance' : 'Owes'}</div>
                    <b style={{ fontSize: 24, color: b < 0 ? 'var(--ok)' : undefined }}>{m(Math.abs(b))}</b>
                  </>
                )
              })()}
              <div className="small muted">Limit {m(cust.creditLimit)}</div>
            </div>
            <button
              className="btn"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(statement(cust))
                  toast('Statement copied')
                } catch {
                  toast('Copy blocked')
                }
              }}
            >
              <Copy size={16} />
              Copy statement
            </button>
            {cust.phone && (
              <a
                className="btn"
                href={
                  'https://wa.me/' +
                  cust.phone.replace(/\D/g, '').replace(/^0/, '60') +
                  '?text=' +
                  encodeURIComponent(statement(cust))
                }
                target="_blank"
                rel="noopener"
              >
                <Send size={16} />
                WhatsApp
              </a>
            )}
          </div>
          <div className="row" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
            <input
              className="input"
              style={{ width: 130 }}
              type="number"
              step="0.01"
              aria-label="Amount"
              value={pay}
              onChange={(e) => setPay(e.target.value)}
            />
            <select
              aria-label="Payment method"
              className="input"
              style={{ width: 'auto' }}
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {s.paymentTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <button
              className="btn primary"
              disabled={!(Number(pay) > 0) || Number(pay) > 10000}
              onClick={async () => {
                const v = r2(Number(pay)),
                  bal = balanceOf(db, cust.id)
                if (
                  !(await askConfirm(
                    <>
                      <b>
                        Record {m(v)} paid by {cust.name}?
                      </b>
                      <p>
                        By {method}.{' '}
                        {bal - v < 0 ? `Prepaid after this: ${m(v - bal)}.` : `Still owed after this: ${m(bal - v)}.`}
                      </p>
                    </>,
                    { ok: 'YES, PAID' },
                  ))
                )
                  return
                const by = await bigMoneyOk(db, user, v, 'This payment of ' + m(v), { customerId: cust.id })
                if (!by) return
                setDb((d) => {
                  receiveCreditPayment(d, {
                    customer: cust,
                    amount: v,
                    method,
                    storeId,
                    user,
                    approvedBy: by,
                    drawer: false,
                  })
                  return d
                })
                toast('Payment recorded')
                setPay('')
              }}
            >
              RECORD PAYMENT
            </button>
            <button
              className="btn ghost"
              disabled={!Number(pay)}
              onClick={async () => {
                // an adjustment always says why, and big ones need a manager
                const v = r2(Number(pay))
                if (!v) return
                const why = await askReason({
                  title: `Adjust ${cust.name}'s balance by ${m(v)}`,
                  why:
                    v < 0 ? 'A minus amount writes off money owed. Why?' : 'This adds to what the customer owes. Why?',
                  options: ['Write-off (bad debt)', 'Wrong entry corrected', 'Goodwill / discount', 'Opening balance'],
                })
                if (!why) return
                const by = await bigMoneyOk(db, user, v, 'This adjustment of ' + m(v))
                if (!by) return
                setDb((d) => {
                  addCredit(d, {
                    customerId: cust.id,
                    type: 'adjust',
                    amount: v,
                    storeId: null,
                    employeeId: user.id,
                    note: 'Adjustment: ' + why,
                  })
                  logAudit(d, {
                    type: 'credit_adjust',
                    employeeId: user.id,
                    detail: `${cust.name} ${m(v)} — ${why}${by.id !== user.id ? ' (approved by ' + by.name + ')' : ''}`,
                    amount: v,
                  })
                  return d
                })
                toast('Balance adjusted')
                setPay('')
              }}
            >
              Adjust
            </button>
            <span className="small muted">Adjust: use a minus amount to write off.</span>
          </div>
          <div className="muted small" style={{ marginBottom: 6 }}>
            Tap a purchase to see who put each item on the ticket and when (staff only — not in the customer's
            statement).
          </div>
          <CreditHistory db={db} customerId={cust.id} limit={200} />
        </Modal>
      )}
    </>
  )
}
