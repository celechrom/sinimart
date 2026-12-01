// Wrong-PIN lockout (per device) and "ask a manager's PIN" for risky actions
// (change shop, training mode, big returns, drawer without a sale…).
import { useEffect, useState } from 'react'
import { Delete, ShieldCheck } from 'lucide-react'
import { Modal } from './ui'
import { findByPin } from './pins'
import { roleOf, can } from './model'
import { notify } from './extras'

// ---------- lockout: 5 wrong PINs → 30 s, 10 → 5 min (and the owner hears about it) ----------
const GK = 'sinimart-pin-guard'
const load = () => { try { return JSON.parse(localStorage.getItem(GK)) || { fails: 0, until: 0 } } catch { return { fails: 0, until: 0 } } }
const save = (g) => { try { localStorage.setItem(GK, JSON.stringify(g)) } catch { /* */ } }
export const lockLeft = () => Math.max(0, Math.ceil((load().until - Date.now()) / 1000))
export function pinOk() { save({ fails: 0, until: 0 }) }
export function pinWrong(db, where = 'POS') {
  const g = load(); g.fails = (g.fails || 0) + 1
  if (g.fails % 5 === 0) {
    const secs = g.fails >= 10 ? 300 : 30
    g.until = Date.now() + secs * 1000
    try { notify(db, 'pinFail', `🔐 ${g.fails} wrong PINs in a row on a ${where} device — locked for ${secs >= 60 ? secs / 60 + ' minutes' : secs + ' seconds'}`) } catch { /* */ }
  }
  save(g)
  return { fails: g.fails, left: lockLeft() }
}
export function useLockCountdown() {
  const [left, setLeft] = useState(lockLeft())
  useEffect(() => { const t = setInterval(() => setLeft(lockLeft()), 500); return () => clearInterval(t) }, [])
  return [left, () => setLeft(lockLeft())]
}

// who counts as a manager: owner, or a role that may approve stock (managers)
export const isManagerUser = (db, u) => !!u && (roleOf(db, u).fixed || can(db, u, 'bo.approveStock'))

// ---------- askManagerPin({ db, title, why, need }) → employee or null ----------
const Bus = { set: null }
export function askManagerPin(opts) { return new Promise((resolve) => { if (!Bus.set) return resolve(null); Bus.set({ ...opts, resolve }) }) }

export function ManagerPinHost() {
  const [req, setReq] = useState(null)
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const [left, refresh] = useLockCountdown()
  useEffect(() => { Bus.set = (r) => { setPin(''); setErr(''); setReq(r) }; return () => { Bus.set = null } }, [])
  const done = (v) => { req?.resolve(v); setReq(null) }
  const press = async (k) => {
    if (left > 0) return
    setErr('')
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const np = (pin + k).slice(0, 4); setPin(np)
    if (np.length < 4) return
    const u = await findByPin(req.db.employees, np)
    const need = req.need || ((e) => isManagerUser(req.db, e))
    if (!u) { const r = pinWrong(req.db); refresh(); setErr(r.left ? '' : 'Incorrect PIN'); setPin(''); return }
    if (!need(u)) { setErr(`${u.name} can't approve this — a manager or the owner must`); setPin(''); return }
    pinOk(); done(u)
  }
  useEffect(() => {
    if (!req) return
    const k = (e) => { if (/^\d$/.test(e.key)) { e.preventDefault(); press(e.key) } else if (e.key === 'Backspace') press('del') }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  if (!req) return null
  return (
    <Modal title={req.title || 'Manager PIN'} onClose={() => done(null)} footer={<button className="btn" onClick={() => done(null)}>Cancel</button>}>
      <div className="mgr-pin">
        <ShieldCheck size={28} color="var(--brand-600)" />
        {req.why && <div className="small" style={{ margin: '6px 0' }}>{req.why}</div>}
        <div className="muted">{left > 0 ? <span className="why">Too many wrong PINs — try again in {left} s</span> : err ? <span className="why">{err}</span> : 'Manager or owner: enter your PIN'}</div>
        <div className="pin-dots">{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'f' : ''} />)}</div>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} disabled={left > 0} onClick={() => press(k)}>{k}</button>)}
          <span />
          <button disabled={left > 0} onClick={() => press('0')}>0</button>
          <button disabled={left > 0} onClick={() => press('del')} aria-label="Delete"><Delete size={22} /></button>
        </div>
      </div>
    </Modal>
  )
}

// ---------- big money: above the shop's limit a manager or the owner must approve ----------
export const bigLimit = (db) => Number(db.settings.bigMoneyLimit) > 0 ? Number(db.settings.bigMoneyLimit) : 500
// → the person who approves (the user themselves when they are a manager), or null when cancelled
export async function bigMoneyOk(db, user, amount, what) {
  if (Math.abs(amount) <= bigLimit(db) || isManagerUser(db, user)) return user
  return askManagerPin({ db, title: 'Manager approval', why: `${what} is more than the RM ${bigLimit(db)} limit — a manager or the owner approves it.` })
}

// ---------- askReason({ title, why, options }) → text or null ----------
const RBus = { set: null }
export function askReason(opts) { return new Promise((resolve) => { if (!RBus.set) return resolve(null); RBus.set({ ...opts, resolve }) }) }
export function ReasonHost() {
  const [req, setReq] = useState(null)
  const [pick, setPick] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => { RBus.set = (r) => { setPick(''); setNote(''); setReq(r) }; return () => { RBus.set = null } }, [])
  if (!req) return null
  const other = pick === 'Other'
  const text = other ? note.trim() : pick + (note.trim() ? ' — ' + note.trim() : '')
  const ok = !!pick && (!other || note.trim().length >= 3)
  const done = (v) => { req.resolve(v); setReq(null) }
  return (
    <Modal title={req.title || 'Reason'} onClose={() => done(null)} footer={<><button className="btn" onClick={() => done(null)}>Cancel</button><button className="btn primary" disabled={!ok} onClick={() => done(text)}>{req.ok || 'CONTINUE'}</button></>}>
      {req.why && <div className="small" style={{ marginBottom: 10 }}>{req.why}</div>}
      <div className="reason-pick" role="radiogroup" aria-label="Reason">{[...(req.options || []), 'Other'].map((o) => <button key={o} type="button" role="radio" aria-checked={pick === o} className={'chip' + (pick === o ? ' on' : '')} onClick={() => setPick(o)}>{o}</button>)}</div>
      <div className="field" style={{ marginTop: 10 }}><label htmlFor="reason-note">{other ? 'Say what happened' : 'Note (optional)'}</label><input id="reason-note" className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ok) done(text) }} /></div>
      {!ok && <div className="why" style={{ marginTop: 6 }}>{!pick ? 'Choose a reason' : 'Type at least a few words'}</div>}
    </Modal>
  )
}
