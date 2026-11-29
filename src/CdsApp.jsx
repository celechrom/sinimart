// Customer display: shown on the second screen (iMin Swan 2 Pro via the Sini Mart
// Android app, or a second monitor on a PC). Read-only; follows the POS.
import { useEffect, useState } from 'react'
import { cdsListen } from './cds'
import mascot from './assets/mascot.png'
import { qrDataUrl } from './duitnow'

const fmt = (n, cur = 'RM') => `${cur} ${Number(n || 0).toFixed(2)}`
export default function CdsApp() {
  const [msg, setMsg] = useState({ type: 'idle' })
  const [now, setNow] = useState(new Date())
  useEffect(() => cdsListen((m) => setMsg(m)), [])
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15000); return () => clearInterval(t) }, [])
  // after a sale, go back to the welcome screen
  useEffect(() => { if (msg.type !== 'done') return; const t = setTimeout(() => setMsg((m) => (m.type === 'done' ? { type: 'idle', store: m.store } : m)), 12000); return () => clearTimeout(t) }, [msg])
  const cur = msg.currency || 'RM'
  const lines = msg.lines || []
  const empty = msg.type === 'ticket' && !lines.length
  return (
    <div className="cds">
      <aside className="cds-side">
        <img src={mascot} alt="" />
        <h1>Sini Mart</h1>
        {msg.store && <div className="cds-store">{msg.store}</div>}
        <div className="cds-clock">{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        <div className="cds-date">{now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      </aside>
      <main className="cds-main">
        {(msg.type === 'idle' || empty) && <div className="cds-center"><div className="cds-hello">Selamat datang!</div><div className="cds-sub">Welcome to Sini Mart</div></div>}
        {msg.type === 'ticket' && !empty && <>
          {msg.customer && <div className="cds-cust">Hi, {msg.customer}!</div>}
          <div className="cds-lines">{lines.map((l, i) => (
            <div key={i} className="cds-line"><div className="grow"><b>{l.name}</b>{l.promo && <div className="cds-promo">🏷 {l.promo} −{fmt(l.promoDiscount, cur)}</div>}</div><span className="cds-q">× {Math.abs(l.qty)}{l.qty < 0 ? ' ↩' : ''}</span><span className="cds-a">{fmt(l.gross, cur)}</span></div>
          ))}</div>
          <div className="cds-totals">
            {msg.discount > 0 && <div className="cds-save">You save {fmt(msg.discount, cur)}</div>}
            <div className="cds-total"><span>TOTAL</span><b>{fmt(msg.total, cur)}</b></div>
          </div>
        </>}
        {msg.type === 'pay' && <div className="cds-center">
          <div className="cds-sub">Amount to pay</div><div className="cds-big">{fmt(msg.total, cur)}</div>
          {msg.qrText ? <><img className="cds-qr" src={qrDataUrl(msg.qrText, 320)} alt="DuitNow QR" /><div className="cds-sub">Scan to pay with DuitNow QR — amount already filled in</div></>
            : msg.qr && <><img className="cds-qr" src={msg.qr} alt="DuitNow QR" /><div className="cds-sub">Scan to pay with DuitNow QR</div></>}
        </div>}
        {msg.type === 'done' && <div className="cds-center">
          <div className="cds-hello">Terima kasih!</div><div className="cds-sub">Thank you for shopping with us</div>
          {msg.change > 0 && <div className="cds-change">Change: <b>{fmt(msg.change, cur)}</b></div>}
          {msg.saved > 0 && <div className="cds-save">You saved {fmt(msg.saved, cur)} today 🎉</div>}
        </div>}
      </main>
    </div>
  )
}
