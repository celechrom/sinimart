// The saved (open) tickets of this shop: open one, merge, hand over, delete, and the way to Past tickets.
import { money, r2 } from '../core/format'
import { useState } from 'react'
import { calcTicket } from './ticket'
import { toast, askConfirm, Modal, rowButton, Field } from '../core/ui'
import { archiveTicket } from './ticketArchive'
import { unionPayments, paidOf } from './ticketPayments'
import { logAudit } from '../core/audit'
import { Trash2, History, MessageSquare } from 'lucide-react'
import { PastTickets } from './PastTickets'
import { TICKET_NAME_MAX } from '../core/valid'
import { can, roleOf } from '../core/perms'
import { finder } from '../core/search'

const OLD_MS = 14 * 86400000 // a ticket older than this is marked

// Open tickets: search, sort, comment, assign to staff, merge, delete
export function OpenTicketsModal({ db, setDb, user, storeId, tickets, currentId, onOpen, onClose }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [q, setQ] = useState('')
  const [opened] = useState(() => Date.now())
  const [sort, setSort] = useState('time')
  const [sel, setSel] = useState(null) // null = not selecting, [] = selecting
  const [act, setAct] = useState(null) // 'assign' | 'merge'
  const [mergeName, setMergeName] = useState('')
  const name = (id) => db.employees.find((e) => e.id === id)?.name || '—'
  const canVoid = can(db, user, 'pos.voidSaved')
  const find = finder(q)
  const rows = tickets
    .map((t) => ({ t, c: calcTicket(t, db, { storeId }), cust: db.customers.find((x) => x.id === t.customerId) }))
    .filter(({ t, cust }) => find(t.name, t.comment, cust?.name, name(t.employeeId)))
    .sort((a, b) =>
      sort === 'name'
        ? a.t.name.localeCompare(b.t.name)
        : sort === 'amount'
          ? b.c.total - a.c.total
          : sort === 'employee'
            ? name(a.t.employeeId).localeCompare(name(b.t.employeeId))
            : (b.t.updatedAt || b.t.createdAt) - (a.t.updatedAt || a.t.createdAt),
    )
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])
  const ev = (e) => ({ at: Date.now(), by: user.id, ...e })
  const assign = (empId) => {
    setDb((d) => {
      for (const t of d.openTickets)
        if (sel.includes(t.id)) {
          t.log = [...(t.log || []), ev({ type: 'assign', name: name(empId) })]
          t.employeeId = empId
          t.updatedAt = Date.now()
          t.updatedBy = user.id
        }
      return d
    })
    toast(`${sel.length} ticket${sel.length > 1 ? 's' : ''} given to ${name(empId)}`)
    setSel(null)
    setAct(null)
  }
  const merge = () => {
    const ids = [...sel]
    setDb((d) => {
      const list = ids
        .map((id) => d.openTickets.find((t) => t.id === id))
        .filter(Boolean)
        .sort((a, b) => a.createdAt - b.createdAt)
      const [keep, ...rest] = list
      const into = mergeName.trim() || keep.name
      archiveTicket(d, keep, 'replaced', { by: user.id, storeId })
      for (const t of rest) archiveTicket(d, t, 'merged', { by: user.id, storeId, into })
      for (const t of rest) {
        keep.lines = [...keep.lines, ...t.lines]
        keep.log = [...(keep.log || []), ...(t.log || [])]
        keep.payments = unionPayments(keep.payments, t.payments)
        if (!keep.customerId && t.customerId) keep.customerId = t.customerId
        keep.discountIds = [...new Set([...(keep.discountIds || []), ...(t.discountIds || [])])]
        keep.discountVals = { ...(t.discountVals || {}), ...(keep.discountVals || {}) }
        if (t.comment) keep.comment = [keep.comment, t.comment].filter(Boolean).join(' · ')
      }
      keep.log = [
        ...keep.log.sort((a, b) => a.at - b.at),
        ev({ type: 'merge', name: list.map((t) => t.name).join(' + ') }),
      ]
      keep.name = mergeName.trim() || keep.name
      keep.updatedAt = Date.now()
      keep.updatedBy = user.id
      archiveTicket(d, keep, 'merge', { by: user.id, storeId })
      d.openTickets = d.openTickets.filter((t) => !rest.some((r) => r.id === t.id))
      logAudit(d, {
        type: 'merge_tickets',
        storeId,
        employeeId: user.id,
        detail: list.map((t) => t.name).join(' + ') + ' → ' + keep.name,
        amount: 0,
      })
      return d
    })
    toast('Tickets merged')
    setSel(null)
    setAct(null)
  }
  const del = async () => {
    if (!roleOf(db, user).fixed && db.openTickets.some((t) => sel.includes(t.id) && paidOf(t) > 0)) {
      toast('A ticket with part payments can only be deleted by the owner')
      return
    }
    if (
      !(await askConfirm(
        `Delete ${sel.length} open ticket${sel.length > 1 ? 's' : ''}? Their items are removed.${db.openTickets.some((t) => sel.includes(t.id) && paidOf(t) > 0) ? ' Money already paid on them is not given back.' : ''}`,
      ))
    )
      return
    setDb((d) => {
      for (const t of d.openTickets.filter((x) => sel.includes(x.id)))
        archiveTicket(d, t, 'delete', { by: user.id, storeId })
      for (const t of d.openTickets.filter((x) => sel.includes(x.id)))
        logAudit(d, {
          type: 'delete_ticket',
          storeId,
          employeeId: user.id,
          detail:
            `${t.name}: ${t.lines.length} item${t.lines.length === 1 ? '' : 's'}` +
            (paidOf(t) > 0 ? ` — ${m(paidOf(t))} already paid on it (pay it back with Pay out)` : ''),
          amount: calcTicket(t, d).total,
          ticket: t.name,
        })
      d.openTickets = d.openTickets.filter((t) => !sel.includes(t.id))
      return d
    })
    setSel(null)
  }
  const staff = db.employees.filter((e) => !e.storeIds?.length || e.storeIds.includes(storeId))
  return (
    <Modal
      full
      title="Open tickets"
      onClose={onClose}
      footer={
        sel && (
          <>
            <span className="small muted grow">{sel.length} selected</span>
            <button className="btn" disabled={!sel.length} onClick={() => setAct('assign')}>
              Give to staff
            </button>
            <button
              className="btn"
              disabled={sel.length < 2}
              onClick={() => {
                setMergeName(tickets.find((t) => t.id === sel[0])?.name || '')
                setAct('merge')
              }}
            >
              Merge
            </button>
            {canVoid && (
              <button className="btn danger" disabled={!sel.length} onClick={del}>
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <button className="btn ghost" onClick={() => setSel(null)}>
              Cancel
            </button>
          </>
        )
      }
    >
      <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
        <input
          autoFocus
          className="input"
          style={{ flex: '1 1 240px', minWidth: 0 }}
          aria-label="Search tickets"
          placeholder="Search name, comment, customer, staff"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="input"
          aria-label="Sort tickets"
          style={{ width: 'auto' }}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="time">Latest change</option>
          <option value="name">Name</option>
          <option value="amount">Amount</option>
          <option value="employee">Staff</option>
        </select>
        {!sel && tickets.length > 0 && (
          <button className="btn" onClick={() => setSel([])}>
            Select
          </button>
        )}
        {!sel && (
          <button className="btn" onClick={() => setAct('past')}>
            <History size={16} />
            Past tickets
          </button>
        )}
      </div>
      <div className="tk-grid">
        {rows.map(({ t, c, cust }) => (
          <div
            key={t.id}
            className="list-item"
            {...rowButton(() => (sel ? t.id !== currentId && toggle(t.id) : onOpen(t)))}
          >
            {sel && (
              <input
                type="checkbox"
                aria-label={'Select ' + t.name}
                disabled={t.id === currentId}
                checked={sel.includes(t.id)}
                readOnly
              />
            )}
            <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
              <b>{t.name}</b>
              {t.id === currentId && (
                <span className="badge" style={{ marginLeft: 6 }}>
                  on screen
                </span>
              )}
              {opened - t.createdAt > OLD_MS && (
                <span className="badge amber" style={{ marginLeft: 6 }}>
                  over 2 weeks
                </span>
              )}
              {cust && (
                <span className="badge gray" style={{ marginLeft: 6 }}>
                  {cust.name}
                </span>
              )}
              {t.comment && (
                <div className="small">
                  <MessageSquare size={11} /> {t.comment}
                </div>
              )}
              <div className="small muted">
                {name(t.employeeId)} · {c.qty} item{c.qty === 1 ? '' : 's'} ·{' '}
                {new Date(t.updatedAt || t.createdAt).toLocaleString('en-GB', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {t.updatedBy && t.updatedBy !== t.employeeId ? ` · last change ${name(t.updatedBy)}` : ''}
              </div>
            </div>
            <div style={{ flex: 'none', textAlign: 'right' }}>
              <b className="tnum">{m(c.total)}</b>
              {paidOf(t) > 0 && (
                <div className="small muted tnum">
                  Paid {m(paidOf(t))} · Balance {m(r2(c.total - paidOf(t)))}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      {rows.length > 1 && (
        <div className="row tk-total">
          <span className="grow muted">Still to be paid</span>
          <b className="tnum">{m(r2(rows.reduce((a, { t, c }) => a + c.total - paidOf(t), 0)))}</b>
        </div>
      )}
      {!rows.length && (
        <div className="empty">
          {tickets.length ? 'No tickets match' : 'No open tickets. Press SAVE on a sale to keep it here.'}
        </div>
      )}
      {act === 'past' && (
        <Modal wide title="Past tickets" onClose={() => setAct(null)}>
          <PastTickets
            db={db}
            setDb={setDb}
            user={user}
            storeId={storeId}
            onRestored={() => {
              setAct(null)
              onClose()
            }}
          />
        </Modal>
      )}
      {act === 'assign' && (
        <Modal title="Give the tickets to" onClose={() => setAct(null)}>
          {staff.map((e) => (
            <div key={e.id} className="list-item" {...rowButton(() => assign(e.id))}>
              <span className="grow">{e.name}</span>
              <span className="muted small">{roleOf(db, e).name}</span>
            </div>
          ))}
        </Modal>
      )}
      {act === 'merge' && (
        <Modal
          title={`Merge ${sel.length} tickets`}
          onClose={() => setAct(null)}
          footer={
            <button className="btn primary" onClick={merge}>
              MERGE
            </button>
          }
        >
          <Field label="Name of the merged ticket">
            <input
              autoFocus
              className="input"
              maxLength={TICKET_NAME_MAX}
              value={mergeName}
              onChange={(e) => setMergeName(e.target.value)}
            />
          </Field>
          <div className="muted small">All items go onto one ticket; the ticket history of each is kept.</div>
        </Modal>
      )}
    </Modal>
  )
}
