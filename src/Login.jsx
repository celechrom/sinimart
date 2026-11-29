import { useEffect, useState } from 'react'
import { Delete } from 'lucide-react'
import { toast } from './ui'
import mascot from './assets/mascot.png'

export default function Login({ db, onLogin, appName, allow = () => true, denyMsg = 'No access', footer }) {
  const [pin, setPin] = useState('')
  const [err, setErr] = useState('')
  const press = (k) => {
    setErr('')
    if (k === 'del') return setPin((p) => p.slice(0, -1))
    const np = (pin + k).slice(0, 4)
    setPin(np)
    if (np.length === 4) {
      const u = db.employees.find((e) => e.pin === np)
      setTimeout(() => {
        if (!u) { setErr('Incorrect PIN'); setPin('') }
        else if (!allow(u)) { setErr(denyMsg); setPin('') }
        else { onLogin(u); toast('Welcome, ' + u.name) }
      }, 120)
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
        <div className="badge" style={{ margin: '6px 0' }}>{appName}</div>
        <div className="muted">{err ? <span style={{ color: 'var(--danger)' }}>{err}</span> : 'Enter your PIN'}</div>
        <div className="pin-dots">{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'f' : ''} />)}</div>
        <div className="keypad">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
          <span />
          <button onClick={() => press('0')}>0</button>
          <button onClick={() => press('del')} aria-label="Delete"><Delete size={22} /></button>
        </div>
        {footer}
      </div>
    </div>
  )
}
