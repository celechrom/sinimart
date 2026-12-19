// Back Office → Reports → Activity log: who did what, when and where.
import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { money, addDays, startOfDay, downloadFile, toCsv, fmtDT, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { Toolbar } from '../core/ui'
import { activityFeed, GROUPS } from './activityFeed'
import { AUDIT } from './AuditLog'
import { ALL, storeName } from '../core/shops'
import { can } from '../core/perms'

export function ActivityLog({ db, user }) {
  const { storeId } = useStore()
  const [days, setDays] = useState(1),
    [group, setGroup] = useState('all'),
    [emp, setEmp] = useState('all'),
    [q, setQ] = useState(''),
    [shown, setShown] = useState(200)
  const m = (n) => money(n, db.settings)
  const canCost = can(db, user, 'bo.viewCost')
  // 1 = today only
  const all = useMemo(
    () =>
      activityFeed(db, {
        since: startOfDay(addDays(new Date(rightNow()), 1 - days)).getTime(),
        canCost,
        auditNames: AUDIT,
      }),
    [db, days, canCost],
  )
  const name = (id) => db.employees.find((x) => x.id === id)?.name || '—'
  const need = q.trim().toLowerCase()
  const list = all.filter(
    (e) =>
      (storeId === ALL || !e.storeId || e.storeId === storeId) &&
      (group === 'all' || e.group === group) &&
      (emp === 'all' || e.by === emp) &&
      (!need || `${e.what} ${e.detail} ${name(e.by)}`.toLowerCase().includes(need)),
  )
  const shop = (id) => (id ? storeName(db, id) : '')
  return (
    <>
      <Toolbar>
        <select
          aria-label="Period"
          className="input"
          value={days}
          onChange={(e) => {
            setDays(Number(e.target.value))
            setShown(200)
          }}
        >
          {[
            [1, 'Today'],
            [2, 'Since yesterday'],
            [7, 'Last 7 days'],
            [30, 'Last 30 days'],
            [90, 'Last 90 days'],
          ].map(([d, l]) => (
            <option key={d} value={d}>
              {l}
            </option>
          ))}
        </select>
        <select
          aria-label="Kind of activity"
          className="input"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="all">Everything</option>
          {Object.entries(GROUPS).map(([k, l]) => (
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
        <input
          aria-label="Search the log"
          className="input"
          style={{ flex: 1, minWidth: 180 }}
          placeholder="Search item, receipt, staff…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              'activity-log.csv',
              toCsv([
                ['Time', 'Shop', 'Employee', 'What', 'Detail', 'Amount'],
                ...list.map((e) => [fmtDT(e.at), shop(e.storeId), name(e.by), e.what, e.detail, e.amount ?? '']),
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
              <th>Time</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th>Employee</th>
              <th>What</th>
              <th>Detail</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, shown).map((e, i) => (
              <tr key={e.at + '-' + i}>
                <td className="small">{fmtDT(e.at)}</td>
                {storeId === ALL && <td className="hide-sm small">{shop(e.storeId)}</td>}
                <td>{name(e.by)}</td>
                <td>
                  <span className="badge gray">{e.what}</span>
                </td>
                <td className="small" style={{ overflowWrap: 'anywhere' }}>
                  {e.detail}
                </td>
                <td className="num">{e.amount != null ? m(e.amount) : ''}</td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  Nothing in this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {list.length > shown && (
        <button className="btn block" style={{ marginTop: 10 }} onClick={() => setShown(shown + 200)}>
          Show more ({list.length - shown})
        </button>
      )}
      <div className="muted small" style={{ marginTop: 10 }}>
        Changes to items, settings and staff, and sign-ins, are recorded from the day this screen arrived. Sales,
        shifts, voids and stock go further back.
      </div>
    </>
  )
}
