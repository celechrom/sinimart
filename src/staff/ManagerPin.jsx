// Wrong-PIN lockout (per device) and "ask a manager's PIN" for risky actions
// (change shop, training mode, big returns, drawer without a sale…).
import { useEffect, useState } from 'react'
import { Delete, ShieldCheck } from 'lucide-react'
import { Modal } from '../core/ui'
import { findByPin } from '../core/pins'
import { notify } from '../core/alerts'
import { money } from '../core/format'
import { readJson, writeJson } from '../core/device'
import { openShiftOf } from '../core/shifts'
import { roleOf, can } from '../core/perms'

// Lockout: 5 wrong PINs → 30 s, 10 → 5 min (and the owner hears about it)
const GK = 'sinimart-pin-guard'
const load = () => readJson(GK, { fails: 0, until: 0 })
const save = (g) => writeJson(GK, g)
export const lockLeft = () => Math.max(0, Math.ceil((load().until - Date.now()) / 1000))
export function pinOk() {
  save({ fails: 0, until: 0 })
}
export function pinWrong(db, where = 'POS') {
  const g = load()
  g.fails = (g.fails || 0) + 1
  if (g.fails % 5 === 0) {
    const secs = g.fails >= 10 ? 300 : 30
    g.until = Date.now() + secs * 1000
    try {
      notify(
        db,
        'pinFail',
        `🔐 ${g.fails} wrong PINs in a row on a ${where} device — locked for ${secs >= 60 ? secs / 60 + ' minutes' : secs + ' seconds'}`,
      )
    } catch {
      /* */
    }
  }
  save(g)
  return { fails: g.fails, left: lockLeft() }
}
export function useLockCountdown() {
  const [left, setLeft] = useState(lockLeft())
  useEffect(() => {
    const t = setInterval(() => setLeft(lockLeft()), 500)
    return () => clearInterval(t)
  }, [])
  return [left, () => setLeft(lockLeft())]
}

// who counts as a manager: owner, or a role that may approve stock (managers)
export const isManagerUser = (db, u) => !!u && (roleOf(db, u).fixed || can(db, u, 'bo.approveStock'))

// AskManagerPin({ db, title, why, need }) → employee or null
const Bus = { set: null }
export function askManagerPin(opts) {
  return new Promise((resolve) => {
    if (!Bus.set) return resolve(null)
    Bus.set({ ...opts, resolve })
  })
}

export function ManagerPinHost() {
  const [req, setReq] = useState(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [left, refresh] = useLockCountdown()
  useEffect(() => {
    Bus.set = (r) => {
      setPin('')
      setErr('')
      setReq(r)
    }
    return () => {
      Bus.set = null
    }
  }, [])
  const done = (v) => {
    req?.resolve(v)
    setReq(null)
  }
  const press = async (k) => {
    if (left > 0) return
    setErr('')
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const np = (pin + k).slice(0, 4)
    setPin(np)
    if (np.length < 4) return
    const u = await findByPin(req.db.employees, np)
    const need = req.need || ((e) => isManagerUser(req.db, e))
    if (!u) {
      const r = pinWrong(req.db)
      refresh()
      setErr(r.left ? '' : 'Incorrect PIN')
      setPin('')
      return
    }
    if (!need(u)) {
      setErr(`${u.name} can't approve this — a manager or the owner must`)
      setPin('')
      return
    }
    pinOk()
    done(u)
  }
  useEffect(() => {
    if (!req) return
    const k = (e) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault()
        press(e.key)
      } else if (e.key === 'Backspace') press('del')
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  if (!req) return null
  return (
    <Modal
      title={req.title || 'Manager PIN'}
      onClose={() => done(null)}
      footer={
        <button className="btn" onClick={() => done(null)}>
          Cancel
        </button>
      }
    >
      <div className="mgr-pin">
        <ShieldCheck size={28} color="var(--brand-600)" />
        {req.why && (
          <div className="small" style={{ margin: '6px 0' }}>
            {req.why}
          </div>
        )}
        <div className="muted">
          {left > 0 ? (
            <span className="why">Too many wrong PINs — try again in {left} s</span>
          ) : err ? (
            <span className="why">{err}</span>
          ) : req.need ? (
            'Owner: enter your PIN'
          ) : (
            'Manager or owner: enter your PIN'
          )}
        </div>
        <div className="pin-dots">
          {[0, 1, 2, 3].map((i) => (
            <i key={i} className={i < pin.length ? 'f' : ''} />
          ))}
        </div>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => (
            <button key={k} disabled={left > 0} onClick={() => press(k)}>
              {k}
            </button>
          ))}
          <span />
          <button disabled={left > 0} onClick={() => press('0')}>
            0
          </button>
          <button disabled={left > 0} onClick={() => press('del')} aria-label="Delete">
            <Delete size={22} />
          </button>
        </div>
      </div>
    </Modal>
  )
}

// Big money: one approval rule for everything worth money (round 4)
// Top ups, payments, vouchers, returns without a receipt and pay outs are added up per person for the
// open shift (or today when no shift is open) — two RM 499.95 top ups count as RM 999.90.
export const bigLimit = (db) => (Number(db.settings.bigMoneyLimit) > 0 ? Number(db.settings.bigMoneyLimit) : 500)
// ONE running total per person per shift across everything worth money — a voucher, a top up and a pay out
// all count against the same limit (no more using the limit up once per kind)
export const MONEY_TYPES = ['topup', 'voucher_sold', 'voucher_issued', 'payout', 'return_no_receipt', 'credit_adjust']
export function runningTotal(db, userId, storeId) {
  const sh = openShiftOf(db, storeId),
    today = new Date().setHours(0, 0, 0, 0)
  return (
    Math.round(
      (db.auditLog || [])
        .filter(
          (e) =>
            e.employeeId === userId &&
            MONEY_TYPES.includes(e.type) &&
            (sh ? e.shiftId === sh.id : e.at >= today && !e.shiftId),
        )
        .reduce((a, e) => a + Math.abs(Number(e.amount) || 0), 0) * 100,
    ) / 100
  )
}
// money one customer has paid in today (top ups and payments, any member of staff)
// counted from the open shift (or today when none is open), reversed top ups left out
export function customerToday(db, customerId, storeId) {
  const sh = openShiftOf(db, storeId),
    since = sh ? sh.openedAt : new Date().setHours(0, 0, 0, 0)
  return (
    Math.round(
      (db.creditTx || [])
        .filter(
          (t) =>
            t.customerId === customerId &&
            t.type === 'payment' &&
            !t.reversed &&
            !t.reversalOf &&
            t.at >= since &&
            (!sh || !t.storeId || t.storeId === storeId),
        )
        .reduce((a, t) => a + Math.max(0, t.amount), 0) * 100,
    ) / 100
  )
}
// → the person who approves (the user themselves when allowed), or null when cancelled.
// opts: { storeId, customerId } count earlier amounts ({ out: true } for money going out);
// { owner: true } above the limit only the owner approves
export async function bigMoneyOk(db, user, amount, what, opts = {}) {
  const limit = bigLimit(db)
  const isOwner = roleOf(db, user).fixed
  if (isOwner) return user
  if (!opts.owner && isManagerUser(db, user)) return user
  const before = Math.max(
    opts.storeId !== undefined ? runningTotal(db, user.id, opts.storeId) : 0,
    opts.customerId ? customerToday(db, opts.customerId, opts.storeId) : 0,
  )
  const total = Math.round((before + Math.abs(amount)) * 100) / 100
  if (total <= limit) return user
  const why = `${what}${before > 0 ? `, with ${money(before, db.settings)} already ${opts.customerId && !opts.storeId ? 'today' : 'this shift'}` : ''}, is more than the ${money(limit, db.settings)} limit — ${opts.owner ? 'the owner' : 'a manager or the owner'} approves it.`
  return askManagerPin({
    db,
    title: opts.owner ? 'Owner approval' : 'Manager approval',
    why,
    ...(opts.owner ? { need: (e) => roleOf(db, e).fixed } : {}),
  })
}

// AskReason({ title, why, options }) → text or null
const RBus = { set: null }
export function askReason(opts) {
  return new Promise((resolve) => {
    if (!RBus.set) return resolve(null)
    RBus.set({ ...opts, resolve })
  })
}
export function ReasonHost() {
  const [req, setReq] = useState(null)
  const [pick, setPick] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => {
    RBus.set = (r) => {
      setPick('')
      setNote('')
      setReq(r)
    }
    return () => {
      RBus.set = null
    }
  }, [])
  if (!req) return null
  const other = pick === 'Other'
  const text = other ? note.trim() : pick + (note.trim() ? ' — ' + note.trim() : '')
  const ok = !!pick && (!other || note.trim().length >= 3)
  const done = (v) => {
    req.resolve(v)
    setReq(null)
  }
  return (
    <Modal
      title={req.title || 'Reason'}
      onClose={() => done(null)}
      footer={
        <>
          <button className="btn" onClick={() => done(null)}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok} onClick={() => done(text)}>
            {req.ok || 'CONTINUE'}
          </button>
        </>
      }
    >
      {req.why && (
        <div className="small" style={{ marginBottom: 10 }}>
          {req.why}
        </div>
      )}
      <div className="reason-pick" role="radiogroup" aria-label="Reason">
        {[...(req.options || []), 'Other'].map((o) => (
          <button
            key={o}
            type="button"
            role="radio"
            aria-checked={pick === o}
            className={'chip' + (pick === o ? ' on' : '')}
            onClick={() => setPick(o)}
          >
            {o}
          </button>
        ))}
      </div>
      <div className="field" style={{ marginTop: 10 }}>
        <label htmlFor="reason-note">{other ? 'Say what happened' : 'Note (optional)'}</label>
        <input
          id="reason-note"
          className="input"
          maxLength={120}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) done(text)
          }}
        />
      </div>
      {!ok && (
        <div className="why" style={{ marginTop: 6 }}>
          {!pick ? 'Choose a reason' : 'Type at least a few words'}
        </div>
      )}
    </Modal>
  )
}
