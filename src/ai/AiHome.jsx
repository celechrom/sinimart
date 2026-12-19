// AI assistant → What AI can do: where each AI feature is, the set-up steps and the connection check.
import { useState } from 'react'
import { aiCall, aiReady } from './ai'
import {
  CheckCircle2,
  AlertTriangle,
  MessageCircle,
  Sunrise,
  ListChecks,
  ScanLine,
  Wallet,
  Scale,
  Package,
  CalendarClock,
  ShoppingBasket,
  Camera,
  Sparkles,
  Clock,
  MapPin,
  ExternalLink,
} from 'lucide-react'
import { UsageMeter } from './UsageMeter'

const FN_URL = 'https://github.com/celechrom/sinimart/blob/main/supabase/functions/ai/index.ts'

const SQL_URL = 'https://github.com/celechrom/sinimart/blob/main/supabase/setup.sql'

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
