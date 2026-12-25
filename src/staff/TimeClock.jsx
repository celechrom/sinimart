import { useEffect, useState } from 'react'
import { Delete, Plus, Download, Trash2 } from 'lucide-react'
import {
  uid,
  fmtDT,
  fmtDate,
  fmtTime,
  toCsv,
  downloadFile,
  startOfDay,
  addDays,
  isoDay,
  rightNow,
} from '../core/format'
import { Modal, Field, toast, rowButton, askConfirm } from '../core/ui'
import { useStore } from '../core/store'
import { findByPin } from '../core/pins'
import { storeName, ALL } from '../core/shops'

const hours = (t) => ((t.out || Date.now()) - t.in) / 3600000
const fmtH = (h) => `${Math.floor(h)}h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}m`

// PIN pad on the POS: clock in if not clocked in, else clock out
export function ClockInOut({ db, setDb, storeId, onDone }) {
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState(null)
  const press = (k) => {
    if (msg) return
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const np = (pin + k).slice(0, 4)
    setPin(np)
    if (np.length < 4) return
    findByPin(db.employees, np)
      .then((e) => clock(e))
      .catch(() => clock(null))
  }
  const clock = (e) => {
    if (!e) {
      setMsg({ bad: true, text: 'Incorrect PIN' })
      setTimeout(() => {
        setMsg(null)
        setPin('')
      }, 1200)
      return
    }
    const open = db.timecards.find((t) => t.employeeId === e.id && !t.out)
    const now = Date.now()
    setDb((d) => {
      if (open) d.timecards.find((t) => t.id === open.id).out = now
      else d.timecards.push({ id: uid('tc_'), employeeId: e.id, storeId, in: now, out: null })
      return d
    })
    setMsg({
      text: open
        ? `${e.name} clocked OUT at ${fmtTime(now)} · worked ${fmtH(hours({ ...open, out: now }))}`
        : `${e.name} clocked IN at ${fmtTime(now)}`,
    })
    setTimeout(onDone, 2200)
  }
  useEffect(() => {
    const k = (e) => {
      if (/^\d$/.test(e.key)) press(e.key)
      else if (e.key === 'Backspace') press('del')
      else if (e.key === 'Escape') onDone()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  return (
    <div className="login">
      <div className="login-card">
        <h2 style={{ margin: '0 0 4px' }}>Clock in / out</h2>
        <div className="muted small">
          {storeName(db, storeId)} · {fmtDT(rightNow())}
        </div>
        {msg ? (
          <div style={{ margin: '28px 0', fontWeight: 600, color: msg.bad ? 'var(--danger)' : 'var(--ok)' }}>
            {msg.text}
          </div>
        ) : (
          <>
            <div className="muted" style={{ marginTop: 14 }}>
              Enter your PIN
            </div>
            <div className="pin-dots">
              {[0, 1, 2, 3].map((i) => (
                <i key={i} className={i < pin.length ? 'f' : ''} />
              ))}
            </div>
            <div className="keypad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
                <button key={k} onClick={() => press(k)}>
                  {k}
                </button>
              ))}
              <span />
              <button onClick={() => press('0')}>0</button>
              <button onClick={() => press('del')} aria-label="Delete">
                <Delete size={22} />
              </button>
            </div>
          </>
        )}
        <button className="btn ghost block" style={{ marginTop: 12 }} onClick={onDone}>
          Back
        </button>
      </div>
    </div>
  )
}

// Back Office: timecards + total hours
export function Timecards({ db, setDb }) {
  const { storeId } = useStore()
  const [from, setFrom] = useState(isoDay(addDays(new Date(rightNow()), -13)))
  const [to, setTo] = useState(isoDay(new Date(rightNow())))
  const [emp, setEmp] = useState('all')
  const [tab, setTab] = useState('cards')
  const [edit, setEdit] = useState(null)
  const a = startOfDay(new Date(from)).getTime(),
    b = addDays(startOfDay(new Date(to)), 1).getTime()
  const list = db.timecards
    .filter(
      (t) =>
        t.in >= a && t.in < b && (emp === 'all' || t.employeeId === emp) && (storeId === ALL || t.storeId === storeId),
    )
    .sort((x, y) => y.in - x.in)
  const totals = db.employees
    .map((e) => {
      const c = list.filter((t) => t.employeeId === e.id)
      return { e, n: c.length, h: c.reduce((s, t) => s + hours(t), 0) }
    })
    .filter((x) => x.n)
  const name = (id) => db.employees.find((e) => e.id === id)?.name || '—'
  const toLocal = (ms) => {
    const d = new Date(ms - new Date().getTimezoneOffset() * 60000)
    return d.toISOString().slice(0, 16)
  }
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          <button className={tab === 'cards' ? 'on' : ''} onClick={() => setTab('cards')}>
            Timecards
          </button>
          <button className={tab === 'hours' ? 'on' : ''} onClick={() => setTab('hours')}>
            Total hours worked
          </button>
        </div>
        <input
          aria-label="From date"
          className="input"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <span className="muted">to</span>
        <input aria-label="To date" className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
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
              `timecards-${from}_${to}.csv`,
              toCsv([
                ['Employee', 'Shop', 'Clock in', 'Clock out', 'Hours'],
                ...list.map((t) => [
                  name(t.employeeId),
                  storeName(db, t.storeId),
                  fmtDT(t.in),
                  t.out ? fmtDT(t.out) : '',
                  hours(t).toFixed(2),
                ]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
        <button
          className="btn primary"
          onClick={() =>
            setEdit({
              id: null,
              employeeId: db.employees[0]?.id,
              storeId: storeId === ALL ? db.stores[0].id : storeId,
              in: Date.now() - 8 * 3600000,
              out: Date.now(),
            })
          }
        >
          <Plus size={16} />
          ADD TIMECARD
        </button>
      </div>
      {tab === 'cards' ? (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Employee</th>
                <th className="hide-sm">Shop</th>
                <th>In</th>
                <th>Out</th>
                <th className="num">Hours</th>
              </tr>
            </thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id} className="click" {...rowButton(() => setEdit(t))}>
                  <td>{fmtDate(t.in)}</td>
                  <td>{name(t.employeeId)}</td>
                  <td className="hide-sm">{storeName(db, t.storeId)}</td>
                  <td>{fmtTime(t.in)}</td>
                  <td>{t.out ? fmtTime(t.out) : <span className="badge green">working</span>}</td>
                  <td className="num">{fmtH(hours(t))}</td>
                </tr>
              ))}
              {!list.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No timecards in this period. Staff clock in from the POS PIN screen (turn on Time clock in
                    Settings).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Employee</th>
                <th className="num">Shifts</th>
                <th className="num">Total hours</th>
              </tr>
            </thead>
            <tbody>
              {totals.map(({ e, n, h }) => (
                <tr key={e.id}>
                  <td>{e.name}</td>
                  <td className="num">{n}</td>
                  <td className="num">{fmtH(h)}</td>
                </tr>
              ))}
              {!totals.length && (
                <tr>
                  <td colSpan={3} className="muted">
                    No hours in this period
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {edit && (
        <Modal
          guard
          title={edit.id ? 'Edit timecard' : 'Add timecard'}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (!(await askConfirm('Delete this timecard?', { ok: 'Delete' }))) return
                    setDb((d) => {
                      d.timecards = d.timecards.filter((t) => t.id !== edit.id)
                      return d
                    })
                    setEdit(null)
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
              <div style={{ flex: 1 }} />
              <button
                className="btn primary"
                disabled={edit.out && edit.out <= edit.in}
                onClick={() => {
                  setDb((d) => {
                    if (edit.id)
                      Object.assign(
                        d.timecards.find((t) => t.id === edit.id),
                        edit,
                      )
                    else d.timecards.push({ ...edit, id: uid('tc_') })
                    return d
                  })
                  setEdit(null)
                  toast('Timecard saved')
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Employee">
            <select
              className="input"
              value={edit.employeeId}
              onChange={(e) => setEdit({ ...edit, employeeId: e.target.value })}
            >
              {db.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Shop">
            <select
              className="input"
              value={edit.storeId || ''}
              onChange={(e) => setEdit({ ...edit, storeId: e.target.value })}
            >
              {db.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid2">
            <Field label="Clock in">
              <input
                className="input"
                type="datetime-local"
                value={toLocal(edit.in)}
                onChange={(e) => setEdit({ ...edit, in: new Date(e.target.value).getTime() })}
              />
            </Field>
            <Field label="Clock out">
              <input
                className="input"
                type="datetime-local"
                value={edit.out ? toLocal(edit.out) : ''}
                onChange={(e) => setEdit({ ...edit, out: e.target.value ? new Date(e.target.value).getTime() : null })}
              />
            </Field>
          </div>
        </Modal>
      )}
    </>
  )
}
