import { money } from './core/format'
// Customer display: shown on the second screen (iMin Swan 2 Pro via the Sini Mart
// Android app, or a second monitor on a PC). Read-only; follows the POS.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { rightNow } from './core/format'
import { Check, Tag, Undo2 } from 'lucide-react'
import { cdsListen } from './sales/cds'
import { newestLine, isLine, countItems, itemsText, linesToHide, fitEm } from './sales/cdsTicket'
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
function Welcome({ list = HELLO, dots }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setI((n) => (n + 1) % list.length), 3000)
    return () => clearInterval(t)
  }, [list])
  const at = i % list.length
  const h = list[at]
  return (
    <div className="cds-center">
      <div key={i} className="cds-greet" lang={h.lang} dir={h.dir || 'ltr'}>
        <div className="cds-hello">{h.hello}</div>
        <div className="cds-sub">{h.sub}</div>
      </div>
      {dots && (
        <div className="cds-dots" aria-hidden="true">
          {list.map((x, k) => (
            <span key={x.lang} className={k === at ? 'on' : ''} />
          ))}
        </div>
      )}
    </div>
  )
}
const Promo = ({ text }) => text && <div className="cds-card cds-festpromo">{text}</div>
// an amount of money, as big as its place allows
const Big = ({ text, max, width }) => (
  <div className="cds-big" style={{ fontSize: fitEm(text, max, width) + 'em' }}>
    {text}
  </div>
)
const Qty = ({ l }) => (
  <span className="cds-q">
    {'× ' + Math.abs(l.qty)}
    {l.qty < 0 && <Undo2 size="0.9em" aria-label="returned" />}
  </span>
)
const Deal = ({ l, cur }) =>
  l.promo ? (
    <div className="cds-promo">
      <Tag size="0.9em" aria-hidden="true" /> {l.promo} −{fmt(l.promoDiscount, cur)}
    </div>
  ) : null

// the lines before the newest one; when they do not all fit, the first ones go and a note says how many
function Lines({ lines, cur }) {
  const box = useRef(null)
  const [above, setAbove] = useState(0)
  useLayoutEffect(() => {
    const fit = () => {
      const rows = [...box.current.querySelectorAll('.cds-line')]
      rows.forEach((r) => (r.hidden = false))
      const em = parseFloat(getComputedStyle(box.current).fontSize)
      const n = linesToHide(
        rows.map((r) => r.getBoundingClientRect().height),
        box.current.clientHeight,
        em * 2,
      )
      rows.forEach((r, i) => (r.hidden = i < n))
      setAbove(countItems(lines.slice(0, n)))
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(box.current)
    return () => o.disconnect()
  }, [lines])
  return (
    <div className="cds-lines" ref={box}>
      {above > 0 && <div className="cds-above">{`${above} more item${above === 1 ? '' : 's'} above`}</div>}
      {lines.map((l, i) => (
        <div key={l.key ?? i} className="cds-line">
          <Qty l={l} />
          <div className="grow">
            {l.name}
            <Deal l={l} cur={cur} />
          </div>
          <span className="cds-a">{fmt(l.gross, cur)}</span>
        </div>
      ))}
    </div>
  )
}
// with nothing happening on the till for this long, the screen goes full orange with the mascot and the welcome
const SLEEP_MS = 5 * 60000
const fmt = (n, currency = 'RM') => money(n, { currency })
export default function CdsApp() {
  const [msg, setMsg] = useState({ type: 'idle' })
  const [now, setNow] = useState(new Date(rightNow()))
  const [sleeping, setSleeping] = useState(false)
  const ticket = useRef({ lines: [], newest: null }) // the last ticket shown, to know what was just added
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
        if (m.type === 'ticket' && (m.lines || []).length)
          ticket.current = { lines: m.lines, newest: newestLine(ticket.current, m.lines) }
        const more = { newest: ticket.current.newest, items: countItems(ticket.current.lines) }
        // a payment does not name the shop again: keep the name that is up
        setMsg((cur) =>
          cur.type === 'done' && m.type === 'ticket' && !(m.lines || []).length
            ? cur
            : { ...m, ...more, store: m.store || cur.store },
        )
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
    const t = setTimeout(
      () => setMsg((m) => (m.type === 'done' ? { type: 'idle', store: m.store, look: m.look, dark: m.dark } : m)),
      12000,
    )
    return () => clearTimeout(t)
  }, [msg])
  // festive look chosen on the till (travels with every message); today's date decides when set to Auto
  const look = msg.look || getCdsCfg()
  const th = resolveTheme(look, now)
  const promo = (look.promo || '').trim()
  // Sini Mart orange stays (var(--brand)); the festival only adds its own accent colours around it
  const style = th ? { '--cds-main': th.main, '--cds-dark': th.dark, '--cds-accent': th.accent } : undefined
  // light or dark follows the till (its Dark mode setting travels with every message)
  const cls = 'cds' + (th ? ' festive' : '') + (msg.dark ? ' night' : '')
  const cur = msg.currency || 'RM'
  const lines = useMemo(() => msg.lines || [], [msg.lines])
  const newest = lines.find((l) => isLine(l, msg.newest)) || lines.at(-1)
  const rest = useMemo(() => lines.filter((l) => l !== newest), [lines, newest])
  const empty = msg.type === 'ticket' && !lines.length
  // a ticket with items, a payment or a thank-you is never covered; only the welcome goes to sleep
  if (sleeping && (msg.type === 'idle' || empty))
    return (
      <div className="cds cds-sleep" data-theme={th?.key || 'none'} onClick={wake}>
        <Mascot3D className="cds-mascot" dress={th?.mascot} />
        <div className="cds-sleep-words">
          <h1>Sini Mart</h1>
          <Welcome list={th ? th.hello : HELLO} />
          <Promo text={promo} />
        </div>
      </div>
    )
  return (
    <div className={cls} data-theme={th?.key || 'none'} style={style}>
      <aside className="cds-side">
        <Mascot3D className="cds-mascot" dress={th?.mascot} />
        <h1>Sini Mart</h1>
        {msg.store && <div className="cds-store">{msg.store.replace(/^Sini Mart\s+(?=\S)/i, '')}</div>}
        {th && (
          <div className="cds-badge" lang="ms">
            {th.badge}
          </div>
        )}
        <div className="cds-when">
          <div className="cds-clock">{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</div>
          <div className="cds-date">
            {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </div>
        </div>
      </aside>
      <main className="cds-main">
        {(msg.type === 'idle' || empty) && (
          <>
            <Welcome list={th ? th.hello : HELLO} dots />
            <Promo text={promo} />
          </>
        )}
        {msg.type === 'ticket' && !empty && (
          <>
            {msg.customer && <div className="cds-cust">Hi, {msg.customer}!</div>}
            <Lines lines={rest} cur={cur} />
            <div className="cds-card cds-new">
              <div className="cds-small">{newest.qty < 0 ? 'Returned' : 'Just added'}</div>
              <div className="cds-new-row">
                <div className="grow">
                  <b>{newest.name}</b>
                  <Deal l={newest} cur={cur} />
                </div>
                <Qty l={newest} />
                <b className="cds-a">{fmt(newest.gross, cur)}</b>
              </div>
            </div>
            <div className="cds-totals">
              <div className="grow">
                <div>{itemsText(msg.items)}</div>
                {msg.discount > 0 && <div className="cds-save">You save {fmt(msg.discount, cur)}</div>}
              </div>
              <div className="cds-total">
                <span className="cds-small">TOTAL</span>
                <Big text={fmt(msg.total, cur)} max={3.27} width={19} />
              </div>
            </div>
          </>
        )}
        {msg.type === 'pay' &&
          (msg.qrText || msg.qr ? (
            <div className="cds-payqr">
              <div className="grow">
                <div className="cds-sub">Amount to pay</div>
                <Big text={fmt(msg.total, cur)} max={3.1} width={14.2} />
                <div className="cds-scan">Scan to pay with DuitNow QR</div>
                <div className="cds-sub">
                  {msg.qrText ? 'The amount is already filled in' : 'Type in the amount shown'}
                </div>
              </div>
              <div className="cds-qrbox">
                <img className="cds-qr" src={msg.qrText ? qrDataUrl(msg.qrText, 640) : msg.qr} alt="DuitNow QR" />
              </div>
            </div>
          ) : (
            <div className="cds-center">
              <div className="cds-sub">Amount to pay</div>
              <Big text={fmt(msg.total, cur)} max={5.6} width={25.5} />
              {msg.items > 0 && <div className="cds-sub">{itemsText(msg.items)}</div>}
            </div>
          ))}
        {msg.type === 'done' && (
          <>
            <div className="cds-center">
              <span className="cds-tick" aria-hidden="true">
                <Check size="2em" strokeWidth={3} />
              </span>
              <div className="cds-hello">{th ? th.thanks : 'Terima kasih!'}</div>
              <div className="cds-sub">
                {th ? 'Terima kasih · Thank you for shopping with us' : 'Thank you for shopping with us'}
              </div>
              {!(msg.change > 0) && msg.saved > 0 && (
                <div className="cds-save">{`You saved ${fmt(msg.saved, cur)} today`}</div>
              )}
            </div>
            <Promo text={promo} />
            {msg.change > 0 && (
              <div className="cds-card cds-change">
                <div className="grow">
                  <div className="cds-scan">Your change</div>
                  {msg.saved > 0 && <div className="cds-save">{`You saved ${fmt(msg.saved, cur)} today`}</div>}
                </div>
                <Big text={fmt(msg.change, cur)} max={3.64} width={17.5} />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  )
}
