import { useEffect, useState } from 'react'
import { Delete } from 'lucide-react'
import { toast } from './ui'
import { needsSetup } from './lib'
import { hashPin, findByPin, WEAK_PINS } from './pins'
import { CHANNEL, versionText } from './channel'

const ChannelBadge = () => (CHANNEL === 'shops' ? null : <span className="badge beta">{CHANNEL === 'beta' ? 'Beta' : 'Preview'}</span>)
const Version = () => <div className="muted small version">{versionText()}</div>
import mascot from './assets/mascot.png'

// First start on a brand-new install: no staff have a PIN yet.
// The owner picks their own PIN here — or connects to the cloud to download an existing shop.
function FirstRun({ db, setDb, onLogin, appName, footer }) {
  const [f, setF] = useState({ name: '', biz: db.settings.storeName || 'Sini Mart', pin: '', pin2: '' })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const start = async () => {
    if (busy) return
    if (!f.name.trim()) return setErr('Type your name')
    if (!/^\d{4}$/.test(f.pin)) return setErr('The PIN must be 4 digits')
    if (WEAK_PINS.includes(f.pin)) return setErr('Choose a PIN that is harder to guess')
    if (f.pin !== f.pin2) return setErr("The two PINs don't match")
    const cur = db.employees.find((e) => e.roleId === 'r_owner') || db.employees[0]
    setBusy(true)
    let pinHash
    const id = cur?.id || 'e_owner'
    try { pinHash = await hashPin(f.pin, id) } catch (e) { setBusy(false); return setErr(e.message) }
    const me = { ...(cur || { id, roleId: 'r_owner', storeIds: [] }), name: f.name.trim(), pinHash }
    delete me.pin
    setDb((d) => {
      const i = d.employees.findIndex((e) => e.id === me.id)
      if (i >= 0) { Object.assign(d.employees[i], { name: me.name, pinHash }); delete d.employees[i].pin } else d.employees.push(me)
      d.settings.storeName = f.biz.trim() || 'Sini Mart'
      d.settings.setupAt = Date.now()
      return d
    })
    onLogin(me); toast('Welcome, ' + me.name)
  }
  const set = (p) => { setErr(''); setF({ ...f, ...p }) }
  const digits = (v) => v.replace(/\D/g, '').slice(0, 4)
  return (
    <div className="login">
      <div className="login-card first-run">
        <img src={mascot} alt="" style={{ width: 64, background: 'var(--brand)', borderRadius: 16, padding: 8 }} />
        <h2 style={{ margin: '10px 0 0' }}>Welcome to Sini Mart</h2>
        <div className="row" style={{ justifyContent: 'center', gap: 6, margin: '6px 0 12px' }}><span className="badge">{appName}</span><ChannelBadge /></div>
        <div className="muted small" style={{ marginBottom: 12 }}>First device? Set up the owner login. You add items, staff and customers next.</div>
        <input className="input" placeholder="Your name" value={f.name} onChange={(e) => set({ name: e.target.value })} autoFocus />
        <input className="input" placeholder="Business name" value={f.biz} onChange={(e) => set({ biz: e.target.value })} />
        <div className="grid2" style={{ gap: 8 }}>
          <input className="input" type="password" inputMode="numeric" autoComplete="new-password" placeholder="4-digit PIN" value={f.pin} onChange={(e) => set({ pin: digits(e.target.value) })} />
          <input className="input" type="password" inputMode="numeric" autoComplete="new-password" placeholder="PIN again" value={f.pin2} onChange={(e) => set({ pin2: digits(e.target.value) })} onKeyDown={(e) => e.key === 'Enter' && start()} />
        </div>
        {err && <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>{err}</div>}
        <button className="btn primary block" style={{ marginTop: 12 }} disabled={busy} onClick={start}>START</button>
        <div className="muted small" style={{ marginTop: 14 }}>Already set up on another device? Connect to the cloud below — your shops, staff and items download here.</div>
        {footer}
        <Version />
      </div>
    </div>
  )
}

export default function Login(props) {
  if (props.setDb && needsSetup(props.db)) return <FirstRun {...props} />
  return <PinLogin {...props} />
}

function PinLogin({ db, onLogin, appName, allow = () => true, denyMsg = 'No access', footer }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const press = (k) => {
    setErr('')
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const np = (pin + k).slice(0, 4)
    setPin(np)
    if (np.length === 4) {
      const wait = new Promise((r) => setTimeout(r, 120))
      findByPin(db.employees, np).then(async (u) => {
        await wait
        if (!u) { setErr('Incorrect PIN'); setPin('') }
        else if (!allow(u)) { setErr(denyMsg); setPin('') }
        else { onLogin(u); toast('Welcome, ' + u.name) }
      }).catch((e) => { setErr(e.message || String(e)); setPin('') })
    }
  }
  useEffect(() => {
    const k = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del') }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  })
  return (
    <div className="login">
      <div className={'login-card' + (err ? ' shake' : '')}>
        <img src={mascot} alt="" style={{ width: 64, background: 'var(--brand)', borderRadius: 16, padding: 8 }} />
        <h2 style={{ margin: '10px 0 0' }}>{db.settings.storeName}</h2>
        <div className="row" style={{ justifyContent: 'center', gap: 6, margin: '6px 0' }}><span className="badge">{appName}</span><ChannelBadge /></div>
        <div className="muted">{err ? <span style={{ color: 'var(--danger)' }}>{err}</span> : 'Enter your PIN'}</div>
        <div className="pin-dots">{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'f' : ''} />)}</div>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
          <span />
          <button onClick={() => press('0')}>0</button>
          <button onClick={() => press('del')} aria-label="Delete"><Delete size={22} /></button>
        </div>
        {footer}
        <Version />
      </div>
    </div>
  )
}
