// Customer display: shown on the second screen (iMin Swan 2 Pro via the Sini Mart
// Android app, or a second monitor on a PC). Read-only; follows the POS.
import { useEffect, useRef, useState } from 'react'
import { rightNow } from './core/format'
import { Tag, Undo2 } from 'lucide-react'
import { cdsListen } from './sales/cds'
import Mascot3D from './core/Mascot3D'
import { qrDataUrl } from './money/duitnow'
import { resolveTheme, getCdsCfg } from './sales/cdsThemes'

// the welcome screen changes language every 3 seconds, to catch people's eye
const HELLO = [
  { lang: 'ms', hello: 'Selamat datang!', sub: 'Selamat datang ke Sini Mart' },
  { lang: 'en', hello: 'Welcome!', sub: 'Welcome to Sini Mart' },
  { lang: 'ar', dir: 'rtl', hello: 'أهلاً وسهلاً!', sub: 'مرحباً بكم في سيني مارت' },
  { lang: 'zh', hello: '欢迎光临！', sub: '欢迎来到 Sini Mart' },
]
function Welcome({ list = HELLO, promo }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % list.length), 3000)
    return () => clearInterval(t)
  }, [list])
  const h = list[i % list.length]
  return (
    <div className="cds-center" key={i} lang={h.lang} dir={h.dir || 'ltr'} style={{ animation: 'cdsFade .6s ease' }}>
      <div className="cds-hello">{h.hello}</div>
      <div className="cds-sub">{h.sub}</div>
      {promo && <div className="cds-festpromo">{promo}</div>}
    </div>
  )
}
// a few symbols drifting down behind the welcome / thank-you screens (positions fixed, so nothing re-renders)
const SPOTS = [6, 14, 22, 31, 40, 48, 57, 65, 73, 81, 89, 95]
function Drift({ glyphs }) {
  return (
    <div className="cds-drift" aria-hidden="true">
      {SPOTS.map((x, i) => (
        <span
          key={i}
          style={{
            left: x + '%',
            animationDelay: -(i * 1.7) + 's',
            animationDuration: 11 + (i % 4) * 2 + 's',
            fontSize: 22 + (i % 3) * 8,
          }}
        >
          {glyphs[i % glyphs.length]}
        </span>
      ))}
    </div>
  )
}
// with nothing happening on the till for this long, the screen goes full orange with the mascot and the welcome
const SLEEP_MS = 5 * 60000
const fmt = (n, cur = 'RM') => `${cur} ${Number(n || 0).toFixed(2)}`
export default function CdsApp() {
  const [msg, setMsg] = useState({ type: 'idle' })
  const [now, setNow] = useState(new Date(rightNow()))
  const [sleeping, setSleeping] = useState(false)
  const last = useRef(rightNow()) // when something last happened on the till (an item, a payment, a touch)
  const wake = () => {
    last.current = Date.now()
    setSleeping(false)
  }
  // keep "Terima kasih" + change up when the till clears the ticket for the next sale; a new item replaces it
  useEffect(
    () =>
      cdsListen((m) => {
        if (m.type === 'pay' || m.type === 'done' || (m.type === 'ticket' && (m.lines || []).length)) wake()
        setMsg((cur) => (cur.type === 'done' && m.type === 'ticket' && !(m.lines || []).length ? cur : m))
      }),
    [],
  )
  useEffect(() => {
    const ms = window.__cdsSleepMs || SLEEP_MS
    const t = setInterval(() => setSleeping((on) => on || Date.now() - last.current >= ms), Math.min(10000, ms / 2))
    window.addEventListener('pointerdown', wake)
    return () => {
      clearInterval(t)
      window.removeEventListener('pointerdown', wake)
    }
  }, [])
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(t)
  }, [])
  // after a sale, go back to the welcome screen
  useEffect(() => {
    if (msg.type !== 'done') return
    const t = setTimeout(() => setMsg((m) => (m.type === 'done' ? { type: 'idle', store: m.store } : m)), 12000)
    return () => clearTimeout(t)
  }, [msg])
  // festive look chosen on the till (travels with every message); today's date decides when set to Auto
  const look = msg.look || getCdsCfg()
  const th = resolveTheme(look, now)
  const promo = (look.promo || '').trim()
  // Sini Mart orange stays (var(--brand)); the festival only adds its own accent colours around it
  const style = th
    ? { '--cds-main': th.main, '--cds-dark': th.dark, '--cds-soft': th.soft, '--cds-accent': th.accent }
    : undefined
  const cur = msg.currency || 'RM'
  const lines = msg.lines || []
  const empty = msg.type === 'ticket' && !lines.length
  // a ticket with items, a payment or a thank-you is never covered; only the welcome goes to sleep
  if (sleeping && (msg.type === 'idle' || empty))
    return (
      <div className="cds cds-sleep" data-theme={th?.key || 'none'} onClick={wake}>
        <h1 className="cds-sleep-name">Sini Mart</h1>
        <Mascot3D className="cds-mascot" dress={th?.mascot} />
        <Welcome list={th ? th.hello : HELLO} promo={promo} />
      </div>
    )
  return (
    <div className={'cds' + (th ? ' festive' : '')} data-theme={th?.key || 'none'} style={style}>
      <aside className="cds-side">
        <Mascot3D className="cds-mascot" dress={th?.mascot} />
        <h1>Sini Mart</h1>
        {th && (
          <div className="cds-badge" lang="ms">
            {th.badge}
          </div>
        )}
        {msg.store && <div className="cds-store">{msg.store}</div>}
        <div className="cds-clock">{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
        <div className="cds-date">
          {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
      </aside>
      <main className="cds-main">
        {th && (msg.type === 'idle' || empty || msg.type === 'done') && <Drift glyphs={th.glyphs} />}
        {(msg.type === 'idle' || empty) && <Welcome list={th ? th.hello : HELLO} promo={promo} />}
        {msg.type === 'ticket' && !empty && (
          <>
            {msg.customer && <div className="cds-cust">Hi, {msg.customer}!</div>}
            <div className="cds-lines">
              {lines.map((l, i) => (
                <div key={i} className="cds-line">
                  <div className="grow">
                    <b>{l.name}</b>
                    {l.promo && (
                      <div className="cds-promo">
                        <Tag size="0.9em" aria-hidden="true" /> {l.promo} −{fmt(l.promoDiscount, cur)}
                      </div>
                    )}
                  </div>
                  <span className="cds-q">
                    × {Math.abs(l.qty)}
                    {l.qty < 0 && (
                      <>
                        {' '}
                        <Undo2 size="0.9em" aria-label="returned" />
                      </>
                    )}
                  </span>
                  <span className="cds-a">{fmt(l.gross, cur)}</span>
                </div>
              ))}
            </div>
            <div className="cds-totals">
              {msg.discount > 0 && <div className="cds-save">You save {fmt(msg.discount, cur)}</div>}
              <div className="cds-total">
                <span>TOTAL</span>
                <b>{fmt(msg.total, cur)}</b>
              </div>
            </div>
          </>
        )}
        {msg.type === 'pay' && (
          <div className="cds-center">
            <div className="cds-sub">Amount to pay</div>
            <div className="cds-big">{fmt(msg.total, cur)}</div>
            {msg.qrText ? (
              <>
                <img className="cds-qr" src={qrDataUrl(msg.qrText, 320)} alt="DuitNow QR" />
                <div className="cds-sub">Scan to pay with DuitNow QR — amount already filled in</div>
              </>
            ) : (
              msg.qr && (
                <>
                  <img className="cds-qr" src={msg.qr} alt="DuitNow QR" />
                  <div className="cds-sub">Scan to pay with DuitNow QR</div>
                </>
              )
            )}
          </div>
        )}
        {msg.type === 'done' && (
          <div className="cds-center">
            <div className="cds-hello">{th ? th.thanks : 'Terima kasih!'}</div>
            <div className="cds-sub">
              {th ? 'Terima kasih · Thank you for shopping with us' : 'Thank you for shopping with us'}
            </div>
            {msg.change > 0 && (
              <div className="cds-change">
                Change: <b>{fmt(msg.change, cur)}</b>
              </div>
            )}
            {msg.saved > 0 && <div className="cds-save">You saved {fmt(msg.saved, cur)} today</div>}
            {promo && <div className="cds-festpromo">{promo}</div>}
          </div>
        )}
      </main>
    </div>
  )
}
