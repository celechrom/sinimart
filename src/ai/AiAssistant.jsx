// AI assistant screens: the AI home page (what's where + setup), Ask AI, Morning report,
// Item check-up, plus small AI helpers used on other screens (shift cash, new item from photo).
import { useMemo, useRef, useState } from 'react'
import {
  Sparkles,
  MessageCircle,
  Sunrise,
  ListChecks,
  ScanLine,
  Wallet,
  Scale,
  Package,
  CalendarClock,
  Clock,
  Send,
  Camera,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Bell,
  Copy,
  ShoppingBasket,
  TrendingUp,
  MapPin,
} from 'lucide-react'
import { money, r2, fmtDT } from '../core/format'
import { Modal, Field, SwitchRow, toast, askConfirm } from '../core/ui'
import { storeName, stockOf, addStock } from '../core/model'
import { roundPrice } from '../items/priceHistory'
import { summarizeShift } from '../money/shiftSummary'
import { nameScore } from '../stock/ocr/match'
import { aiCall, aiReady, photoForAi, myDayStart, ymd } from './ai'
import { UsageMeter } from './AiTools'
import { readJson, writeJson } from '../core/device'
import { findBarcode } from '../items/catalog'
import { isCashPay } from '../money/payKinds'

const DAY = 86400000
const FN_URL = 'https://github.com/celechrom/sinimart/blob/main/supabase/functions/ai/index.ts'
const SQL_URL = 'https://github.com/celechrom/sinimart/blob/main/supabase/setup.sql'

function AiText({ text }) {
  return text ? <div className="ai-text">{text}</div> : null
}
function Status({ cloud }) {
  const [st, setSt] = useState(null)
  const check = async () => {
    setSt({ busy: true })
    try {
      const r = await aiCall(cloud, 'ping')
      setSt(
        r.key
          ? { ok: true, msg: 'AI is connected and ready.' }
          : { ok: false, msg: 'The function is there, but the Claude key is missing (step 4).' },
      )
    } catch (e) {
      setSt({ ok: false, msg: e.message })
    }
  }
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <button className="btn" disabled={st?.busy || !aiReady(cloud)} onClick={check}>
        <CheckCircle2 size={16} />
        Check connection
      </button>
      {!aiReady(cloud) && (
        <span className="small" style={{ color: 'var(--warn)' }}>
          This device is not signed in to the cloud (Settings → Cloud sync).
        </span>
      )}
      {st && !st.busy && (
        <span className="small" style={{ color: st.ok ? 'var(--ok)' : 'var(--danger)' }}>
          {st.ok ? <CheckCircle2 size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />}{' '}
          {st.msg}
        </span>
      )}
    </div>
  )
}

// AI home: what it does and where to find it
export function AiHome({ db, setDb, cloud, go }) {
  const [setup, setSetup] = useState(false)
  const tiles = [
    [
      'ask',
      MessageCircle,
      'Ask AI',
      'Ask about sales, stock, staff or expenses in plain words — English or Malay.',
      'AI assistant → Ask AI',
    ],
    [
      'morning',
      Sunrise,
      'Morning report',
      "Every day at 7 am on Telegram and WhatsApp: yesterday's sales, problems to look at, what to order.",
      'AI assistant → Morning report',
    ],
    [
      'checkup',
      ListChecks,
      'Item check-up',
      'Same item entered twice, missing categories, selling below cost, cost rises, items bought together.',
      'AI assistant → Item check-up',
    ],
    [
      'receive',
      ScanLine,
      'Read supplier invoices',
      'Photo of an invoice or DO → item lines filled in for you to check.',
      'Inventory → Receive stock → SCAN INVOICE (POS: menu → Receive stock)',
    ],
    [
      'expenses',
      Wallet,
      'Bills & expenses',
      'Photo of a bill (TNB, rent, repairs…) → expense filled in.',
      'Reports → Expenses → PHOTO OF BILL',
    ],
    [
      'pl',
      Scale,
      'Profit & loss',
      "Each shop's profit after expenses, with AI comments. Month-end files for your accountant.",
      'Reports → Profit & loss / Accounting export',
    ],
    [
      'items',
      Package,
      'New item from photo',
      'Photo of the product and barcode → name, size, category filled in, prices of similar items shown.',
      'Items → Item list → FROM PHOTO',
    ],
    [
      'expiry',
      CalendarClock,
      'Clearance prices',
      'For items close to expiry: a discount that clears them in time.',
      'Inventory → Expiry → SUGGEST CLEARANCE',
    ],
    [
      'reorder',
      ShoppingBasket,
      'AI reorder',
      'From real sales and what is on order: what to buy from each supplier, as a draft purchase order or a WhatsApp message.',
      'Inventory → AI reorder',
    ],
    [
      'statement',
      ListChecks,
      'Statement check',
      'Photo of a supplier statement → every invoice checked against what you received.',
      'Inventory → Statement check (AI)',
    ],
    [
      'shelf',
      Camera,
      'Shelf check',
      'Photo of a shelf → gaps, what to refill, stock counts that look wrong.',
      'Inventory → Shelf check (AI)',
    ],
    [
      'expiryphoto',
      CalendarClock,
      'Expiry from photo',
      'Photograph the dates on packs → added to the expiry list.',
      'Inventory → Expiry from photo (AI)',
    ],
    [
      'promoai',
      Sparkles,
      'Promotion ideas',
      'Slow or near-expiry stock → bundles, discounts and ready WhatsApp messages (English + Malay).',
      'Items → Promotion ideas (AI)',
    ],
    [
      'monthend',
      Scale,
      'Month-end pack',
      'The month for each shop with a plain write-up and a CSV for your accountant.',
      'Reports → Month-end pack (AI)',
    ],
    [
      'photomatch',
      Camera,
      'Item pictures',
      'Drop many product photos → each is matched to its item and added as the item picture.',
      'Items → Item pictures (AI)',
    ],
    [
      'help',
      MessageCircle,
      'Help box',
      'Staff ask “how do I…?” in English, Malay or Chinese. Also in the POS menu.',
      'AI assistant → Help box / POS menu → Help',
    ],
    [
      'shift',
      Clock,
      'Why is the cash off?',
      'On a shift that is short or over: what in that shift could explain it.',
      'Reports → Shifts → open a shift',
    ],
  ]
  return (
    <div style={{ maxWidth: 980 }}>
      <div className="card card-pad" style={{ background: 'var(--brand-50)' }}>
        <div className="row" style={{ gap: 12, alignItems: 'center' }}>
          <Sparkles size={30} color="var(--brand-600)" />
          <div className="grow">
            <b style={{ fontSize: 17 }}>AI assistant (Claude)</b>
            <div className="muted small">
              Uses your Claude Max monthly API credit. Needs internet; selling never depends on it.
            </div>
          </div>
        </div>
        <div style={{ marginTop: 10 }}>
          <Status cloud={cloud} />
        </div>
      </div>
      {db && <UsageMeter cloud={cloud} db={db} setDb={setDb} />}
      <div className="ai-tiles">
        {tiles.map(([k, Ic, t, d, where]) => (
          <button key={k} className="card ai-tile" onClick={() => go(k)}>
            <Ic size={22} color="var(--brand-600)" />
            <b>{t}</b>
            <span className="small">{d}</span>
            <span className="small muted">
              <MapPin size={12} aria-hidden="true" /> {where}
            </span>
          </button>
        ))}
      </div>
      <div className="card card-pad">
        <button className="btn ghost" onClick={() => setSetup(!setup)}>
          {setup ? '▾' : '▸'} One-time setup (owner, about 10 minutes)
        </button>
        {setup && (
          <ol className="small" style={{ lineHeight: 1.8, paddingLeft: 20 }}>
            <li>
              <b>Claim the credit.</b> On claude.ai in a web browser: Settings → Billing → API credits → Link, and
              create a Claude Console organisation.
            </li>
            <li>
              <b>Make a key.</b> At platform.claude.com: API keys → Create key. Copy it (starts with{' '}
              <code>sk-ant-</code>).
            </li>
            <li>
              <b>Add the function.</b> Supabase dashboard → your project → Edge Functions → Deploy a new function → Via
              Editor. Name it <code>ai</code>. Replace the sample code with{' '}
              <a href={FN_URL} target="_blank" rel="noreferrer">
                this file <ExternalLink size={12} />
              </a>{' '}
              (Copy raw file), then Deploy. In the function's Details/Settings, turn <b>off</b> "Verify JWT" (the
              function checks sign-in itself; the 7 am schedule needs this).
            </li>
            <li>
              <b>Add the key.</b> Edge Functions → Secrets → Add: name <code>ANTHROPIC_API_KEY</code>, value = your key.
            </li>
            <li>
              <b>Update the database.</b> SQL Editor → paste all of{' '}
              <a href={SQL_URL} target="_blank" rel="noreferrer">
                setup.sql <ExternalLink size={12} />
              </a>{' '}
              → Run. This adds the 7 am schedule.
            </li>
            <li>
              Come back here and press <b>Check connection</b>. Then turn on the Morning report and set up WhatsApp in
              Settings → Owner alerts.
            </li>
          </ol>
        )}
      </div>
    </div>
  )
}

// Ask AI
const ASKQ = 'sinimart-ask'
const EXAMPLES = [
  'How much did each shop sell yesterday?',
  'Which items will run out this week?',
  'Compare this month with last month',
  'Who gave the most discounts and refunds this week?',
  'Berapa jualan Milo bulan ini?',
  'What were my biggest expenses last month?',
]
export function AskAi({ cloud }) {
  const [msgs, setMsgs] = useState(() => readJson(ASKQ, []))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef()
  const keep = (list) => {
    setMsgs(list)
    writeJson(ASKQ, list.slice(-30))
    setTimeout(() => end.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }
  const send = async (text) => {
    const question = (text ?? q).trim()
    if (!question || busy) return
    const before = msgs,
      list = [...msgs, { role: 'user', text: question }]
    keep(list)
    setQ('')
    setBusy(true)
    try {
      const r = await aiCall(cloud, 'ask', { question, history: before.slice(-8) })
      keep([...list, { role: 'assistant', text: r.text }])
    } catch (e) {
      keep([...list, { role: 'assistant', text: e.message, err: true }])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ask" style={{ maxWidth: 820 }}>
      {!aiReady(cloud) && (
        <div className="rv-warn">
          <AlertTriangle size={16} />
          Sign this device in to the cloud first (Settings → Cloud sync).
        </div>
      )}
      <div className="ask-list">
        {!msgs.length && (
          <div className="card card-pad">
            <b>Ask anything about your shops</b>
            <div className="muted small" style={{ margin: '4px 0 10px' }}>
              The AI looks up the real numbers (all shops, full history in the cloud) before answering.
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {EXAMPLES.map((x) => (
                <button key={x} className="chip" onClick={() => send(x)}>
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((x, i) => (
          <div key={i} className={'ask-msg ' + x.role}>
            <div className="ai-text">{x.text}</div>
            {x.role === 'assistant' && !x.err && (
              <button
                className="iconbtn"
                aria-label="Copy"
                onClick={() => {
                  navigator.clipboard?.writeText(x.text)
                  toast('Copied')
                }}
              >
                <Copy size={14} />
              </button>
            )}
          </div>
        ))}
        {busy && (
          <div className="ask-msg assistant">
            <div className="ai-text muted">Looking it up…</div>
          </div>
        )}
        <div ref={end} />
      </div>
      <form
        className="ask-bar"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <input
          className="input grow"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask about sales, stock, staff, expenses…"
          aria-label="Question"
        />
        <button className="btn primary" disabled={busy || !q.trim()} aria-label="Send">
          <Send size={18} />
        </button>
        {msgs.length > 0 && (
          <button type="button" className="btn ghost" onClick={() => keep([])} aria-label="Clear chat">
            <Trash2 size={16} />
          </button>
        )}
      </form>
    </div>
  )
}

// Morning report
export function MorningReport({ db, setDb, cloud, go }) {
  const ai = db.settings.ai || {}
  const tg = db.settings.telegram,
    wa = db.settings.whatsapp
  const channels = [tg?.token && tg?.chatId && 'Telegram', wa?.phone && wa?.apikey && 'WhatsApp'].filter(Boolean)
  const set = (patch) =>
    setDb((d) => {
      d.settings.ai = { ...(d.settings.ai || {}), ...patch }
      return d
    })
  const [out, setOut] = useState(null),
    [busy, setBusy] = useState(false)
  const run = async (which, send) => {
    const today = myDayStart()
    const [from, to, label] =
      which === 'today'
        ? [today, Date.now(), `today so far (${ymd(today)})`]
        : [today - DAY, today, `yesterday (${ymd(today - DAY)})`]
    setBusy(true)
    setOut(null)
    try {
      const r = await aiCall(cloud, 'report', { from, to, label, send, lang: ai.lang || 'en' })
      setOut(r)
      if (send)
        toast(
          r.sent?.length
            ? 'Sent to ' + r.sent.join(' and ')
            : 'Not sent — ' + (r.failed?.[0] || 'set up Telegram or WhatsApp first'),
        )
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ maxWidth: 820 }}>
      <div className="card card-pad">
        <h4>
          <Sunrise size={16} /> Morning report
        </h4>
        <SwitchRow
          label="Send every morning at 7:00"
          hint="Yesterday's sales for each shop, things to look at (refunds, voids, discounts by staff, below-cost prices), what to order, slow stock, expenses"
          checked={!!ai.morning}
          onChange={(v) => set({ morning: v })}
        />
        <Field label="Language">
          <select className="input" value={ai.lang || 'en'} onChange={(e) => set({ lang: e.target.value })}>
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
        </Field>
        <div className="small" style={{ margin: '6px 0 12px' }}>
          <Bell size={14} /> Goes to:{' '}
          {channels.length ? (
            <b>{channels.join(' and ')}</b>
          ) : (
            <span style={{ color: 'var(--danger)' }}>nowhere yet</span>
          )}{' '}
          ·{' '}
          <button
            className="linkbtn"
            onClick={() => {
              try {
                sessionStorage.setItem('sinimart-set-tab', 'alerts')
              } catch {
                /* */
              }
              go('settings')
            }}
          >
            Set up in Settings → Owner alerts
          </button>
        </div>
        <SwitchRow
          label="Loss watch at 7:15"
          hint="Looks for refunds, voids, discounts and cash differences that are unusual for the shop or staff, and messages you only when it finds something"
          checked={!!ai.watch}
          onChange={(v) => set({ watch: v })}
        />
        <SwitchRow
          label="Also message when all is clear"
          hint="Send a short 'nothing unusual' note every morning"
          checked={!!ai.watchAll}
          onChange={(v) => set({ watchAll: v })}
        />
        <SwitchRow
          label="Weekly order list, Monday 7:30"
          hint="What to reorder this week, from sales and stock, sent to you"
          checked={!!ai.reorder}
          onChange={(v) => set({ reorder: v })}
        />
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button className="btn" disabled={busy || !aiReady(cloud)} onClick={() => run('yesterday', false)}>
            <Sparkles size={16} />
            Preview yesterday
          </button>
          <button className="btn" disabled={busy || !aiReady(cloud)} onClick={() => run('today', false)}>
            Today so far
          </button>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || !channels.length}
            onClick={() => run('yesterday', true)}
          >
            <Send size={16} />
            Send yesterday's now
          </button>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 10 }}>
            Writing the report… (about 20 seconds)
          </div>
        )}
      </div>
      {out && (
        <div className="card card-pad">
          <AiText text={out.text} />
          {out.failed?.length > 0 && (
            <div className="small" style={{ color: 'var(--danger)', marginTop: 8 }}>
              {out.failed.join(' · ')}
            </div>
          )}
        </div>
      )}
      <div className="muted small">
        The 7:00 report is sent by Supabase even when every device is off. It needs the one-time setup on the AI
        assistant page.
      </div>
    </div>
  )
}

// Item check-up
const isSellable = (i) => !i.hasVariants
function chunk(list, n) {
  const out = []
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n))
  return out
}

export function soldTogether(db, days = 60) {
  const since = Date.now() - days * DAY
  const one = {},
    two = {}
  let n = 0
  for (const r of db.receipts) {
    if (r.type !== 'sale' || r.date < since) continue
    const ids = [...new Set(r.lines.filter((l) => l.qty > 0 && l.itemId).map((l) => l.itemId))]
    if (ids.length < 1 || ids.length > 25) continue
    n++
    for (const a of ids) one[a] = (one[a] || 0) + 1
    ids.sort()
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = ids[i] + '|' + ids[j]
        two[k] = (two[k] || 0) + 1
      }
  }
  const name = (id) => db.items.find((i) => i.id === id)?.name
  return Object.entries(two)
    .filter(([, c]) => c >= 3)
    .map(([k, c]) => {
      const [a, b] = k.split('|')
      return { a, b, an: name(a), bn: name(b), count: c, lift: r2((c * n) / (one[a] * one[b])) }
    })
    .filter((x) => x.an && x.bn && x.lift >= 1.5)
    .sort((x, y) => y.count * Math.log(y.lift + 1) - x.count * Math.log(x.lift + 1))
    .slice(0, 30)
}

// merge items that are the same product typed twice
export function mergeItems(d, keepId, otherIds, newName) {
  const keep = d.items.find((i) => i.id === keepId)
  if (!keep) return 0
  let n = 0
  for (const oid of otherIds) {
    const o = d.items.find((i) => i.id === oid)
    if (!o || o === keep) continue
    const codes = new Set([keep.barcode, ...(keep.barcodes || [])].filter(Boolean))
    if (!keep.barcode && o.barcode) keep.barcode = o.barcode
    for (const c of [o.barcode, ...(o.barcodes || [])].filter(Boolean))
      if (!codes.has(c) && c !== keep.barcode) {
        keep.barcodes = [...(keep.barcodes || []), c]
        codes.add(c)
      }
    for (const [sid, q] of Object.entries(o.stockBy || {})) if (Number(q)) addStock(keep, sid, Number(q))
    for (const b of d.batches || []) if (b.itemId === o.id) b.itemId = keep.id
    for (const k of ['categoryId', 'sku', 'image']) if (!keep[k] && o[k]) keep[k] = o[k]
    if (!Number(keep.cost) && Number(o.cost)) keep.cost = o.cost
    if (!(Number(keep.price) > 0) && Number(o.price) > 0) keep.price = o.price
    const used =
      (d.receipts || []).some((r) => r.lines.some((l) => l.itemId === o.id)) ||
      (d.purchaseOrders || []).some((p) => (p.lines || []).some((l) => l.itemId === o.id)) ||
      (d.receivings || []).some((r) => (r.rows || []).some((l) => l.itemId === o.id))
    if (used) {
      o.stockBy = {}
      o.available = false
      o.barcode = ''
      o.barcodes = []
      o.name = o.name + ' (merged)'
    } else d.items = d.items.filter((i) => i.id !== o.id)
    n++
  }
  if (newName) keep.name = newName
  return n
}
function DupeGroup({ g, db, setDb, done }) {
  const items = g.ids.map((id) => db.items.find((i) => i.id === id)).filter(Boolean)
  const best = [...items].sort((a, b) => stockOf(b) - stockOf(a) || (b.barcode ? 1 : 0) - (a.barcode ? 1 : 0))[0]
  const [keepId, setKeepId] = useState(best?.id),
    [name, setName] = useState(best?.name || '')
  if (items.length < 2) return null
  const keep = items.find((i) => i.id === keepId) || best
  const merge = async () => {
    const others = items.filter((i) => i.id !== keep.id)
    if (
      !(await askConfirm(
        `Keep "${name || keep.name}" and merge ${others.map((o) => `"${o.name}"`).join(', ')} into it? Stock and barcodes are added to the kept item.`,
      ))
    )
      return
    setDb((d) => {
      mergeItems(
        d,
        keep.id,
        others.map((o) => o.id),
        name.trim() && name.trim() !== keep.name ? name.trim() : '',
      )
      return d
    })
    toast('Merged')
    done()
  }
  return (
    <div className="dupe-group">
      {items.map((it) => (
        <label key={it.id} className="row small" style={{ gap: 8, alignItems: 'center', cursor: 'pointer' }}>
          <input
            type="radio"
            name={g.ids.join('|')}
            checked={it.id === keep.id}
            onChange={() => {
              setKeepId(it.id)
              setName(it.name)
            }}
            aria-label={'Keep ' + it.name}
          />
          <b className="grow">{it.name}</b>
          <span>{money(it.price, db.settings)}</span>
          <span className="muted">stock {stockOf(it)}</span>
          <span className="muted hide-sm">{it.barcode}</span>
        </label>
      ))}
      {g.reason && <div className="small muted">{g.reason}</div>}
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="input grow"
          style={{ minWidth: 180 }}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name to keep"
        />
        <button className="btn primary" onClick={merge}>
          Merge into the kept item
        </button>
        <button className="btn ghost" onClick={done}>
          Not the same
        </button>
      </div>
    </div>
  )
}

export function ItemCheckup({ db, setDb, cloud, go }) {
  const s = db.settings,
    m = (n) => money(n, s)
  const [tab, setTab] = useState('dupes')
  const [prog, setProg] = useState(null)
  const [dupes, setDupes] = useState(null)
  const [cats, setCats] = useState(null)
  const [pick, setPick] = useState({})
  const [ideas, setIdeas] = useState(null)
  const items = db.items.filter(isSellable)
  const byId = useMemo(() => Object.fromEntries(db.items.map((i) => [i.id, i])), [db.items])
  const catName = (id) => db.categories.find((c) => c.id === id)?.name || '—'
  const noCat = items.filter((i) => !i.categoryId || !db.categories.some((c) => c.id === i.categoryId))
  const below = items.filter((i) => Number(i.price) > 0 && Number(i.cost) > Number(i.price))
  const together = useMemo(() => (tab === 'together' ? soldTogether(db) : []), [tab, db.receipts]) // eslint-disable-line
  const target = Number(s.targetMargin) || 20
  const fairPrice = (i) => roundPrice(Number(i.cost) / (1 - target / 100), s.priceRounding || '0.10')

  const findDupes = async () => {
    const groups = {}
    for (const i of items) (groups[i.categoryId || '-'] ||= []).push(i)
    const jobs = Object.values(groups)
      .flatMap((g) =>
        chunk(
          g.sort((a, b) => a.name.localeCompare(b.name)),
          300,
        ),
      )
      .filter((g) => g.length > 1)
    const found = []
    try {
      for (let k = 0; k < jobs.length; k++) {
        setProg({ done: k, of: jobs.length })
        const r = await aiCall(cloud, 'cleanup', {
          kind: 'dupes',
          items: jobs[k].map((i) => ({ id: i.id, name: i.name, price: i.price })),
        })
        for (const g of r.groups || []) {
          const ids = (g.ids || []).filter((id) => byId[id])
          if (ids.length > 1) found.push({ ids, reason: g.reason })
        }
        setDupes([...found])
      }
      setDupes([...found])
      toast(`${found.length} possible duplicates found`)
    } catch (e) {
      toast(e.message)
    } finally {
      setProg(null)
    }
  }
  const sortCats = async () => {
    const names = db.categories.map((c) => c.name)
    if (!names.length) return toast('Add some categories first (Items → Categories)')
    const out = []
    try {
      const jobs = chunk(noCat, 300)
      for (let k = 0; k < jobs.length; k++) {
        setProg({ done: k, of: jobs.length })
        const r = await aiCall(cloud, 'cleanup', {
          kind: 'categories',
          categories: names,
          items: jobs[k].map((i) => ({ id: i.id, name: i.name })),
        })
        for (const x of r.items || []) {
          const c = db.categories.find((y) => y.name === x.category)
          if (c && byId[x.id]) out.push({ id: x.id, categoryId: c.id })
        }
        setCats([...out])
      }
      setPick(Object.fromEntries(out.map((x) => [x.id, true])))
    } catch (e) {
      toast(e.message)
    } finally {
      setProg(null)
    }
  }
  const applyCats = () => {
    const chosen = (cats || []).filter((x) => pick[x.id])
    setDb((d) => {
      for (const x of chosen) {
        const it = d.items.find((i) => i.id === x.id)
        if (it) it.categoryId = x.categoryId
      }
      return d
    })
    setCats((cats || []).filter((x) => !pick[x.id]))
    setPick({})
    toast(`${chosen.length} item${chosen.length === 1 ? '' : 's'} sorted`)
  }
  const bundleIdeas = async () => {
    setIdeas('…')
    try {
      const r = await aiCall(cloud, 'explain', {
        title:
          'Items often bought together in the same receipt (last 60 days; count = receipts, lift = how much more often than chance). Suggest bundle deals and where to place items on shelves.',
        data: together.slice(0, 20).map((x) => ({ a: x.an, b: x.bn, count: x.count, lift: x.lift })),
        lang: s.ai?.lang,
      })
      setIdeas(r.text)
    } catch (e) {
      setIdeas(null)
      toast(e.message)
    }
  }
  const TABS = [
    ['dupes', 'Same item twice'],
    ['cats', `No category (${noCat.length})`],
    ['below', `Below cost (${below.length})`],
    ['cost', `Cost went up (${(db.priceAlerts || []).length})`],
    ['together', 'Bought together'],
  ]
  return (
    <div style={{ maxWidth: 980 }}>
      <div className="toolbar">
        <div className="seg" style={{ flexWrap: 'wrap' }}>
          {TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {prog && (
        <div className="card card-pad">
          <div className="small">
            Checking… {prog.done} of {prog.of}
          </div>
          <div className="progress">
            <div style={{ width: `${Math.round((prog.done / prog.of) * 100)}%` }} />
          </div>
        </div>
      )}

      {tab === 'dupes' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              The AI reads every item name, category by category, and lists ones that look like the same product typed
              twice. You can merge them right here.
            </div>
            <button className="btn primary" disabled={!!prog || !aiReady(cloud)} onClick={findDupes}>
              <Sparkles size={16} />
              Check {items.length} item{items.length === 1 ? '' : 's'}
            </button>
          </div>
          {dupes && !dupes.length && !prog && <div className="empty">No duplicates found</div>}
          {dupes?.map((g) => (
            <DupeGroup
              key={g.ids.join('|')}
              g={g}
              db={db}
              setDb={setDb}
              done={() => setDupes((l) => l.filter((x) => x !== g))}
            />
          ))}
          {dupes?.length > 0 && (
            <div className="small muted" style={{ marginTop: 8 }}>
              Choose the one to keep, then press Merge: the others' barcodes, stock and expiry dates move into it and
              the extra items are removed (or hidden if they already have sales).
            </div>
          )}
        </div>
      )}

      {tab === 'cats' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              {noCat.length} item{noCat.length === 1 ? '' : 's'} have no category. The AI suggests one from your
              existing categories; you choose which to apply.
            </div>
            <button className="btn primary" disabled={!!prog || !noCat.length || !aiReady(cloud)} onClick={sortCats}>
              <Sparkles size={16} />
              Suggest categories
            </button>
          </div>
          {cats?.length > 0 && (
            <>
              <table className="tbl">
                <tbody>
                  {cats.map((x) => (
                    <tr key={x.id}>
                      <td style={{ width: 36 }}>
                        <label className="tick">
                          <input
                            type="checkbox"
                            checked={!!pick[x.id]}
                            onChange={(e) => setPick({ ...pick, [x.id]: e.target.checked })}
                            aria-label="Apply"
                          />
                        </label>
                      </td>
                      <td>{byId[x.id]?.name}</td>
                      <td>
                        <select
                          className="input"
                          value={x.categoryId}
                          onChange={(e) =>
                            setCats(cats.map((y) => (y.id === x.id ? { ...y, categoryId: e.target.value } : y)))
                          }
                        >
                          {db.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="btn primary" onClick={applyCats}>
                Apply {Object.values(pick).filter(Boolean).length} selected
              </button>
            </>
          )}
        </div>
      )}

      {tab === 'below' && (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="hide-sm">Category</th>
                <th className="num">Cost</th>
                <th className="num">Price</th>
                <th className="num">Suggested ({target}% margin)</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {below.map((i) => (
                <tr key={i.id}>
                  <td>{i.name}</td>
                  <td className="hide-sm">{catName(i.categoryId)}</td>
                  <td className="num">{m(i.cost)}</td>
                  <td className="num" style={{ color: 'var(--danger)' }}>
                    {m(i.price)}
                  </td>
                  <td className="num">{m(fairPrice(i))}</td>
                  <td className="right">
                    <button
                      className="btn sm"
                      onClick={() => {
                        setDb((d) => {
                          const it = d.items.find((x) => x.id === i.id)
                          it.price = fairPrice(i)
                          d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== i.id)
                          d.tagQueue.push({ id: i.id, at: Date.now() })
                          return d
                        })
                        toast('Price updated — new shelf tag queued')
                      }}
                    >
                      Use
                    </button>
                  </td>
                </tr>
              ))}
              {!below.length && (
                <tr>
                  <td colSpan={6} className="empty">
                    No item sells below its cost
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div className="small muted" style={{ padding: 10 }}>
            Often the cost is wrong (e.g. a carton cost on a single item) rather than the price — open the item to
            check.
          </div>
        </div>
      )}

      {tab === 'cost' && (
        <div className="card card-pad">
          <TrendingUp size={18} /> <b>{(db.priceAlerts || []).length} items</b> got a higher cost on a recent supplier
          invoice. New selling prices that keep your margin are ready in{' '}
          <button className="linkbtn" onClick={() => go('pricing')}>
            Items → Bulk pricing
          </button>
          .
        </div>
      )}

      {tab === 'together' && (
        <div className="card card-pad">
          <div className="row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div className="grow small muted">
              <ShoppingBasket size={14} /> Pairs that land in the same receipt more often than chance (last 60 days on
              this device). Ideas for bundle deals and shelf placement.
            </div>
            <button
              className="btn"
              disabled={!together.length || !aiReady(cloud) || ideas === '…'}
              onClick={bundleIdeas}
            >
              <Sparkles size={16} />
              {ideas === '…' ? 'Thinking…' : 'Ideas from AI'}
            </button>
          </div>
          {ideas && ideas !== '…' && (
            <div className="card card-pad">
              <AiText text={ideas} />
            </div>
          )}
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Bought with</th>
                <th className="num">Receipts</th>
                <th className="num">× chance</th>
              </tr>
            </thead>
            <tbody>
              {together.map((x) => (
                <tr key={x.a + x.b}>
                  <td>{x.an}</td>
                  <td>{x.bn}</td>
                  <td className="num">{x.count}</td>
                  <td className="num">{x.lift}</td>
                </tr>
              ))}
              {!together.length && (
                <tr>
                  <td colSpan={4} className="empty">
                    Not enough sales yet on this device
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// Shift: why is the cash off?
export function ShiftCashAi({ db, cloud, sh }) {
  const [text, setText] = useState(null),
    [busy, setBusy] = useState(false)
  if (!sh?.closedAt) return null
  const x = summarizeShift(db, sh)
  const diff = r2(sh.actualCash - x.expected)
  if (Math.abs(diff) < 0.01) return null
  const run = async () => {
    setBusy(true)
    const emp = (id) => db.employees.find((e) => e.id === id)?.name || id
    const rec = db.receipts.filter((r) => r.shiftId === sh.id)
    const data = {
      shop: storeName(db, sh.storeId),
      opened: fmtDT(sh.openedAt),
      closed: fmtDT(sh.closedAt),
      openedBy: emp(sh.openedBy),
      closedBy: emp(sh.closedBy),
      startingCash: sh.startCash,
      expectedCash: x.expected,
      countedCash: sh.actualCash,
      difference: diff,
      cashCounts: sh.counts,
      summary: {
        net: x.net,
        receipts: x.count,
        byPayment: x.byPay,
        cashSales: x.cashSales,
        cashRefunds: x.cashRefunds,
        payIn: x.payIn,
        payOut: x.payOut,
      },
      payInOut: (sh.moves || []).map((m) => ({
        at: fmtDT(m.at),
        type: m.kind === 'in' ? 'pay in' : 'pay out',
        amount: m.amount,
        note: m.note,
        by: emp(m.by),
      })),
      refunds: rec
        .filter((r) => r.type === 'refund')
        .map((r) => ({ no: r.no, at: fmtDT(r.date), total: r.total, pay: r.payments, by: emp(r.employeeId) })),
      changeGiven: rec.filter((r) => r.change > 0).length,
      bigCashSales: rec
        .filter((r) => r.type === 'sale' && r.payments.some((p) => isCashPay(db.settings, p.type) && p.amount >= 100))
        .map((r) => ({ no: r.no, total: r.total, paid: r.payments, change: r.change })),
      events: (db.auditLog || [])
        .filter((a) => a.storeId === sh.storeId && a.at >= sh.openedAt && a.at <= sh.closedAt)
        .map((a) => ({ at: fmtDT(a.at), type: a.type, by: emp(a.employeeId), detail: a.detail, amount: a.amount })),
    }
    try {
      const r = await aiCall(cloud, 'explain', {
        title: `A cash drawer shift closed ${diff > 0 ? 'OVER' : 'SHORT'} by RM ${Math.abs(diff).toFixed(2)}. List what in this shift could explain it (e.g. change given wrongly, a refund paid in cash, a pay-out not recorded, a sale paid by QR but marked cash, a counting mistake) and what to check. Do not accuse anyone.`,
        data,
        lang: db.settings.ai?.lang,
      })
      setText(r.text)
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn" disabled={busy || !aiReady(cloud)} onClick={run}>
        <Sparkles size={16} />
        {busy ? 'Looking…' : 'Why is the cash off?'}
      </button>
      {text && (
        <div className="card card-pad" style={{ marginTop: 8 }}>
          <AiText text={text} />
        </div>
      )}
    </div>
  )
}

// New item from photo
export function NewItemFromPhoto({ db, cloud, onClose, onUse }) {
  const [shots, setShots] = useState([])
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState(null)
  const camRef = useRef()
  const add = async (files) => {
    const out = []
    for (const f of files) {
      try {
        out.push(await photoForAi(f, 1400))
      } catch {
        toast('Could not read that photo')
      }
    }
    setShots((x) => [...x, ...out].slice(0, 3))
  }
  const read = async () => {
    setBusy(true)
    try {
      const r = await aiCall(cloud, 'newitem', { images: shots, categories: db.categories.map((c) => c.name) })
      setRes(r)
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  const similar = useMemo(() => {
    if (!res?.name) return []
    return db.items
      .filter((i) => !i.hasVariants)
      .map((i) => ({ i, s: nameScore(res.name, i.name) }))
      .filter((x) => x.s >= 0.45)
      .sort((a, b) => b.s - a.s)
      .slice(0, 6)
      .map((x) => x.i)
  }, [res]) // eslint-disable-line
  const dupe = res?.barcode && findBarcode(db.items, res.barcode)?.item
  const use = () => {
    const cat = db.categories.find((c) => c.name === res.category)
    const prices = similar
      .map((i) => Number(i.price))
      .filter((p) => p > 0)
      .sort((a, b) => a - b)
    onUse({
      name: res.name,
      barcode: dupe ? '' : (res.barcode || '').replace(/\D/g, ''),
      categoryId: cat?.id || db.categories[0]?.id || null,
      price: prices.length ? prices[Math.floor(prices.length / 2)] : '',
      image: null,
      description: [res.size, res.note].filter(Boolean).join(' · '),
    })
  }
  return (
    <Modal
      title="New item from photo"
      onClose={onClose}
      footer={
        <>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {res ? (
            <button className="btn primary" onClick={use}>
              USE THIS — CHECK & SAVE
            </button>
          ) : (
            <button className="btn primary" disabled={!shots.length || busy} onClick={read}>
              <Sparkles size={16} />
              {busy ? 'Reading…' : 'READ WITH AI'}
            </button>
          )}
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 8 }}>
        Take 1–3 photos: the front of the pack, and the barcode.
      </div>
      <input
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        hidden
        onChange={(e) => {
          add([...e.target.files])
          e.target.value = ''
        }}
      />
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {shots.map((p, i) => (
          <img
            key={i}
            src={p.thumb}
            alt={'Photo ' + (i + 1)}
            style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 8 }}
          />
        ))}
        {shots.length < 3 && (
          <button
            className="btn"
            style={{ width: 96, height: 96, flexDirection: 'column' }}
            onClick={() => camRef.current.click()}
          >
            <Camera size={22} />
            Photo
          </button>
        )}
      </div>
      {res && (
        <div style={{ marginTop: 12 }}>
          <div className="grid2">
            <Field label="Name">
              <input
                className="input"
                value={res.name || ''}
                onChange={(e) => setRes({ ...res, name: e.target.value })}
              />
            </Field>
            <Field label="Barcode">
              <input
                className="input"
                value={res.barcode || ''}
                onChange={(e) => setRes({ ...res, barcode: e.target.value })}
              />
            </Field>
            <Field label="Category">
              <select
                className="input"
                value={res.category || ''}
                onChange={(e) => setRes({ ...res, category: e.target.value })}
              >
                <option value="">—</option>
                {db.categories.map((c) => (
                  <option key={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Size">
              <input
                className="input"
                value={res.size || ''}
                onChange={(e) => setRes({ ...res, size: e.target.value })}
              />
            </Field>
          </div>
          {dupe && (
            <div className="rv-warn">
              <AlertTriangle size={16} />
              This barcode is already on <b>{dupe.name}</b>.
            </div>
          )}
          {res.note && <div className="small muted">{res.note}</div>}
          {similar.length > 0 && (
            <>
              <div className="small" style={{ marginTop: 8 }}>
                <b>Similar items you sell</b> (the middle price is suggested)
              </div>
              <table className="tbl">
                <tbody>
                  {similar.map((i) => (
                    <tr key={i.id}>
                      <td>{i.name}</td>
                      <td className="num">{money(i.price, db.settings)}</td>
                      <td className="num muted">cost {money(i.cost, db.settings)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}

// Expiry: clearance discounts
export async function suggestClearance(db, cloud, rows) {
  const since = Date.now() - 28 * DAY
  const sold = {}
  for (const r of db.receipts)
    if (r.date >= since && r.type === 'sale')
      for (const l of r.lines) {
        const k = l.itemId + '|' + r.storeId
        sold[k] = (sold[k] || 0) + l.qty * (l.unitQty || 1)
      }
  const payload = rows.map((r) => ({
    key: r.b.id + r.st.id,
    item: r.it.name,
    shop: r.st.name,
    daysToExpiry: r.d,
    unitsLeft: r.b.left,
    soldPerDay: r2((sold[r.it.id + '|' + r.st.id] || 0) / 28),
    price: r.price,
    cost: Number(r.it.cost) || 0,
  }))
  const res = await aiCall(cloud, 'clearance', { rows: payload })
  return Object.fromEntries((res.rows || []).map((x) => [x.key, x]))
}
