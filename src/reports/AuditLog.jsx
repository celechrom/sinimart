// The void log screen (Back Office and till).
import { useState } from 'react'
import { Download, AlertTriangle } from 'lucide-react'
import { money, addDays, downloadFile, toCsv, fmtDT, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { Toolbar } from '../core/ui'
import { ALL, storeName } from '../core/shops'

// Void & audit log
export const AUDIT = {
  ticket_overpaid: 'Paid more than asked on a saved ticket',
  ticket_payment: 'Part payment on a saved ticket',
  float_differs: 'Shift opened with a different float',
  shift_off: 'Shift closed with cash off',
  no_shift_sale: 'Sale with no shift open',
  void_item: 'Item removed',
  void_undo: 'Removed item put back',
  void_qty: 'Quantity reduced',
  clear_ticket: 'Ticket cleared',
  delete_ticket: 'Saved ticket deleted',
  restore_ticket: 'Saved ticket brought back',
  price_override: 'Price changed in sale',
  no_sale: 'Drawer opened (no sale)',
  refund: 'Refund',
  return_no_receipt: 'Return without receipt',
  reprint: 'Receipt reprinted',
  credit_adjust: 'Credit adjusted',
  training_on: 'Training mode on',
  training_off: 'Training mode off',
  change_shop: 'Till moved to another shop',
  clear_sales: 'Sales data cleared',
  topup: 'Top up / payment received',
  topup_reverse: 'Top up reversed',
  bulk_price: 'Bulk price change',
  bulk_price_undo: 'Bulk price change undone',
  points_edit: 'Points changed by hand',
  limit_edit: 'Credit limit changed',
  below_zero: 'Sold below zero stock',
  big_discount: 'Big discount',
  payout: 'Cash paid out',
  voucher_sold: 'Gift vouchers sold',
  voucher_issued: 'Free vouchers created',
  voucher_void: 'Voucher cancelled',
  transfer_short: 'Transfer arrived short',
  transfer_extra: 'Transfer arrived with extra',
}
export function AuditLog({ db }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [type, setType] = useState('all'),
    [emp, setEmp] = useState('all'),
    [days, setDays] = useState(7)
  const since = addDays(new Date(rightNow()), -days).getTime()
  const list = (db.auditLog || [])
    .filter(
      (e) =>
        e.type !== 'voucher_sold' &&
        e.at >= since &&
        (storeId === ALL || !e.storeId || e.storeId === storeId) &&
        (type === 'all' || e.type === type) &&
        (emp === 'all' || e.employeeId === emp),
    )
    .sort((a, b) => b.at - a.at)
  const byEmp = {}
  // money lost or given back: price rises and removed return lines are not losses
  const lossOf = (e) =>
    ['refund', 'return_no_receipt', 'big_discount'].includes(e.type)
      ? Math.abs(e.amount || 0)
      : ['void_item', 'void_qty', 'clear_ticket', 'delete_ticket', 'price_override'].includes(e.type)
        ? Math.max(0, e.amount || 0)
        : e.type === 'void_undo'
          ? -Math.max(0, e.amount || 0)
          : 0
  for (const e of list) {
    byEmp[e.employeeId] ??= { n: 0, amt: 0 }
    byEmp[e.employeeId].n++
    byEmp[e.employeeId].amt += lossOf(e)
  }
  const name = (id) => db.employees.find((x) => x.id === id)?.name || '—'
  return (
    <>
      <Toolbar>
        <select aria-label="Period" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map((d) => (
            <option key={d} value={d}>
              Last {d} day{d > 1 ? 's' : ''}
            </option>
          ))}
        </select>
        <select aria-label="Event type" className="input" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="all">All events</option>
          {Object.entries(AUDIT).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
        <select aria-label="Employee" className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>
          <option value="all">All employees</option>
          {db.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              'void-log.csv',
              toCsv([
                ['Time', 'Shop', 'Employee', 'Event', 'Detail', 'Amount'],
                ...list.map((e) => [
                  fmtDT(e.at),
                  storeName(db, e.storeId),
                  name(e.employeeId),
                  AUDIT[e.type] || e.type,
                  e.detail,
                  e.amount,
                ]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </Toolbar>
      {Object.keys(byEmp).length > 0 && (
        <div className="card kpis">
          {Object.entries(byEmp)
            .sort((a, b) => b[1].amt - a[1].amt)
            .slice(0, 5)
            .map(([id, x]) => (
              <div key={id} className="kpi">
                <div className="l">{name(id)}</div>
                <div className="v">{x.n}</div>
                <div className="small muted">{m(x.amt)} lost or given back</div>
              </div>
            ))}
        </div>
      )}
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Time</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th>Employee</th>
              <th>Event</th>
              <th>Detail</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 500).map((e) => (
              <tr key={e.id}>
                <td className="small">{fmtDT(e.at)}</td>
                {storeId === ALL && <td className="hide-sm small">{storeName(db, e.storeId)}</td>}
                <td>{name(e.employeeId)}</td>
                <td>
                  <span
                    className={
                      'badge ' +
                      (['void_item', 'clear_ticket', 'delete_ticket', 'no_sale', 'return_no_receipt'].includes(e.type)
                        ? 'amber'
                        : 'gray')
                    }
                  >
                    {AUDIT[e.type] || e.type}
                  </span>
                </td>
                <td className="small">
                  {e.detail}
                  {e.ticket ? <span className="muted"> · {e.ticket}</span> : ''}
                </td>
                <td className="num">{e.amount ? m(Math.abs(e.amount)) : ''}</td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  <AlertTriangle size={13} /> Nothing logged in this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
