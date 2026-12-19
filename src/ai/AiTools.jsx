// More AI tools: spend meter, AI reorder, promotion ideas, month-end pack, supplier statement check,
// shelf photo check, expiry dates from photos, and the cashier help box.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Sparkles,
  Send,
  Trash2,
  Copy,
  Camera,
  Download,
  AlertTriangle,
  CheckCircle2,
  X,
  RefreshCw,
  AlertCircle,
} from 'lucide-react'
import { money, r2, uid, downloadFile, toCsv, isoDay } from '../core/format'
import { toast } from '../core/ui'
import { ALL, stockOf, roleOf } from '../core/model'
import { useStore } from '../core/store'
import { soldQty } from '../stock/salesSpeed'
import { addBatch, daysTo } from '../stock/batches'
import { lowLevel } from '../stock/stockRules'
import { normText } from '../stock/ocr/parse'
import { nameScore } from '../stock/ocr/match'
import { incomingOf } from '../stock/Purchasing'
import { aiCall, aiReady, photoForAi } from './ai'
import { putImage, photoToDataUrl } from '../core/images'
import { readJson, writeJson } from '../core/device'
import { findBarcode } from '../items/catalog'

const copy = (text) => {
  navigator.clipboard?.writeText(text)
  toast('Copied')
}
const pad4 = (n) => String(n).padStart(4, '0')
const ShopNeeded = ({ storeId }) =>
  storeId === ALL ? (
    <div className="rv-warn">
      <AlertTriangle size={16} />
      Choose one shop at the top first.
    </div>
  ) : null
const NotReady = ({ cloud }) =>
  !aiReady(cloud) ? (
    <div className="rv-warn">
      <AlertTriangle size={16} />
      Sign this device in to the cloud first (Settings → Cloud sync). AI needs internet.
    </div>
  ) : null
const Err = ({ text }) =>
  text ? (
    <div className="rv-warn red">
      <AlertTriangle size={16} />
      {text}
    </div>
  ) : null

// photos for the AI (camera or gallery)
function PhotoPick({ onChange, label = 'Take or choose photos', max = 4 }) {
  const [shots, setShots] = useState([])
  const ref = useRef()
  const add = async (files) => {
    const out = []
    for (const f of [...files].slice(0, Math.max(0, max - shots.length))) {
      try {
        out.push(await photoForAi(f))
      } catch {
        toast('Could not read that photo')
      }
    }
    const next = [...shots, ...out]
    setShots(next)
    onChange(next)
  }
  const drop = (i) => {
    const next = shots.filter((_, k) => k !== i)
    setShots(next)
    onChange(next)
  }
  return (
    <div className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          add(e.target.files)
          e.target.value = ''
        }}
      />
      <button className="btn" onClick={() => ref.current.click()} disabled={shots.length >= max}>
        <Camera size={16} />
        {label}
      </button>
      {shots.map((s, i) => (
        <span key={i} style={{ position: 'relative' }}>
          <img src={s.thumb} alt={'Photo ' + (i + 1)} style={{ height: 56, borderRadius: 8, display: 'block' }} />
          <button
            className="iconbtn"
            aria-label="Remove photo"
            style={{
              position: 'absolute',
              top: -8,
              right: -8,
              background: 'var(--surface)',
              borderRadius: 99,
              width: 22,
              height: 22,
              minHeight: 0,
            }}
            onClick={() => drop(i)}
          >
            <X size={12} />
          </button>
        </span>
      ))}
      <span className="muted small">
        {shots.length}/{max}
      </span>
    </div>
  )
}

// the item cards that look most like a piece of text
const cands = (db, text, n = 6) => {
  const q = String(text || '')
  return db.items
    .filter((i) => !i.hasVariants)
    .map((i) => ({ i, s: nameScore(q, i.name) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
}
function ItemSelect({ db, text, value, onChange }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- cands reads db.items only
  const list = useMemo(() => cands(db, text), [db.items, text])
  const extra = value && !list.some((c) => c.i.id === value) ? [{ i: db.items.find((x) => x.id === value) }] : []
  return (
    <select className="input" value={value || ''} onChange={(e) => onChange(e.target.value || null)} aria-label="Item">
      <option value="">— choose item —</option>
      {[...extra, ...list]
        .filter((c) => c.i)
        .map((c) => (
          <option key={c.i.id} value={c.i.id}>
            {c.i.name}
          </option>
        ))}
    </select>
  )
}
const bestMatch = (db, text, min = 0.55) => {
  const c = cands(db, text, 1)[0]
  return c && c.s >= min ? c.i.id : null
}

// Spend meter
export function UsageMeter({ cloud, db, setDb }) {
  const [u, setU] = useState(null),
    [busy, setBusy] = useState(false)
  const budget = Number(db.settings.ai?.budget) || 200
  const load = async () => {
    setBusy(true)
    try {
      {
        const r = await aiCall(cloud, 'usage')
        setU(typeof r?.cost === 'number' ? r : { err: r?.error || 'No usage data yet' })
      }
    } catch (e) {
      setU({ err: e.message })
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (aiReady(cloud)) load() // eslint-disable-line
  }, []) // eslint-disable-line
  const costOf = (x) => ((x.in || 0) * (u?.priceIn || 3) + (x.out || 0) * (u?.priceOut || 15)) / 1e6
  const pct = u?.cost != null ? Math.min(100, Math.round((u.cost / budget) * 100)) : 0
  return (
    <div className="card card-pad" style={{ marginBottom: 14 }}>
      <div className="row" style={{ alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <b>AI use this month</b>
        <span className="grow" />
        <label className="small muted">
          Monthly credit US${' '}
          <input
            className="input short"
            style={{ width: 80, display: 'inline-block', padding: '2px 8px' }}
            inputMode="decimal"
            value={db.settings.ai?.budget ?? 200}
            onChange={(e) =>
              setDb((d) => {
                d.settings.ai = { ...(d.settings.ai || {}), budget: e.target.value }
                return d
              })
            }
            aria-label="Monthly credit"
          />
        </label>
        <button className="iconbtn" aria-label="Refresh" disabled={busy || !aiReady(cloud)} onClick={load}>
          <RefreshCw size={16} />
        </button>
      </div>
      {u?.err && (
        <div className="small" style={{ color: 'var(--danger)', marginTop: 6 }}>
          {u.err}
        </div>
      )}
      {u && !u.err && (
        <>
          <div className="row" style={{ alignItems: 'baseline', gap: 8, marginTop: 8 }}>
            <span style={{ fontSize: 24, fontWeight: 700 }}>≈ US${u.cost.toFixed(2)}</span>
            <span className="muted small">
              of ${budget} · {pct}% · {u.calls} AI calls since {u.since}
            </span>
          </div>
          <div className="minibar" style={{ height: 8, marginTop: 6 }}>
            <i style={{ width: pct + '%', background: pct > 90 ? 'var(--danger)' : undefined }} />
          </div>
          {u.byJob?.length > 0 && (
            <div
              className="small"
              style={{
                marginTop: 8,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))',
                gap: '2px 16px',
              }}
            >
              {u.byJob.map((j) => (
                <div key={j.job}>
                  <span className="muted">{j.job}: </span>≈ ${costOf(j).toFixed(2)}{' '}
                  <span className="muted">({j.calls}×)</span>
                </div>
              ))}
            </div>
          )}
          <div className="muted small" style={{ marginTop: 6 }}>
            An estimate from the tokens used (at about ${u.priceIn} / ${u.priceOut} per million). The real amount is in
            the Claude Console.
          </div>
        </>
      )}
    </div>
  )
}

// AI reorder
export function AiReorder({ db, setDb, user, cloud, go }) {
  const { storeId } = useStore()
  const [cover, setCover] = useState(14),
    [busy, setBusy] = useState(false),
    [lines, setLines] = useState(null),
    [err, setErr] = useState('')
  const supName = (i) => db.suppliers.find((x) => x.id === i.supplierId)?.name || ''
  const rows = useMemo(
    () =>
      storeId === ALL
        ? []
        : db.items
            .filter((i) => i.trackStock && !i.hasVariants && !i.bundle?.length)
            .map((i) => {
              const st = stockOf(i, storeId),
                inc = incomingOf(db, i.id, storeId),
                s7 = soldQty(db, i.id, storeId, 7),
                s28 = soldQty(db, i.id, storeId, 28),
                low = lowLevel(i, storeId)
              return {
                k: i.id,
                item: i.name,
                supplier: supName(i),
                stock: r2(st),
                incoming: r2(inc),
                sold7: r2(s7),
                sold28: r2(s28),
                low,
                cost: i.cost || 0,
                packs: (i.units || []).map((u) => ({ name: u.name, qty: u.qty })),
              }
            })
            .filter(
              (r) =>
                (r.sold28 > 0 || r.stock <= r.low) &&
                r.stock + r.incoming < Math.max(r.low, (r.sold28 / 28) * cover * 1.5),
            )
            .sort((a, b) => b.sold28 * b.cost - a.sold28 * a.cost)
            .slice(0, 250),
    [db.items, db.receipts, db.purchaseOrders, db.stockMoves, storeId, cover], // eslint-disable-line
  )
  const ask = async () => {
    setBusy(true)
    setErr('')
    setLines(null)
    try {
      const r = await aiCall(cloud, 'reorder', { rows, cover })
      setLines(
        (r.lines || [])
          .map((l) => {
            const row = rows.find((x) => x.k === l.k)
            if (!row || !(l.pieces > 0)) return null
            const pk = l.packName && l.packs > 0 && row.packs.some((x) => x.name === l.packName) ? l.packName : ''
            return { ...l, packName: pk, row, on: true, qty: pk ? l.packs : l.pieces }
          })
          .filter(Boolean),
      )
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const groups = useMemo(() => {
    const g = new Map()
    for (const l of lines || []) {
      const k = l.row.supplier || 'No supplier set'
      if (!g.has(k)) g.set(k, [])
      g.get(k).push(l)
    }
    return [...g.entries()]
  }, [lines])
  const edit = (k, patch) => setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...patch } : l)))
  const unit = (l) => l.packName || 'pcs'
  const textOf = (sup, list) =>
    [`*ORDER — ${sup}*`, ...list.filter((l) => l.on).map((l) => `• ${l.row.item} — ${l.qty} ${unit(l)}`)].join('\n')
  const makePO = (sup, list) => {
    const pick = list.filter((l) => l.on && Number(l.qty) > 0)
    if (!pick.length) return toast('Tick at least one line')
    let no = ''
    setDb((d) => {
      no = 'PO-' + pad4(d.counters.po++)
      d.purchaseOrders.push({
        id: uid('po_'),
        no,
        supplier: sup === 'No supplier set' ? '' : sup,
        storeId,
        date: isoDay(new Date()),
        expected: '',
        notes: 'Suggested by AI',
        status: 'draft',
        createdAt: Date.now(),
        createdBy: user.id,
        extra: [],
        lines: pick.map((l) => {
          const it = d.items.find((i) => i.id === l.row.k)
          const u = l.packName ? (it.units || []).find((x) => x.name === l.packName) : null
          const uq = u?.qty || 1
          return {
            itemId: it.id,
            qty: Number(l.qty),
            unitId: u?.id,
            unitQty: uq,
            cost: r2((it.cost || 0) * uq),
            received: 0,
          }
        }),
      })
      return d
    })
    toast(`Draft purchase order created for ${sup}`)
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <NotReady cloud={cloud} />
      <ShopNeeded storeId={storeId} />
      <div className="card card-pad">
        <b>AI reorder</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          The AI looks at what each item sold in the last 7 and 28 days, what is on the shelf and already on order, and
          the pack sizes, then proposes what to order from each supplier. You check it, then make a purchase order or
          copy it to WhatsApp.
        </div>
        <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="small">
            Stock should last{' '}
            <select
              className="input"
              style={{ width: 'auto', display: 'inline-block' }}
              value={cover}
              onChange={(e) => setCover(Number(e.target.value))}
            >
              {[7, 14, 21, 30].map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || storeId === ALL || !rows.length}
            onClick={ask}
          >
            <Sparkles size={16} />
            {busy ? 'Thinking…' : 'Suggest what to order'}
          </button>
          <span className="muted small">
            {storeId === ALL ? '' : `${rows.length} item${rows.length === 1 ? '' : 's'} look low or are selling fast`}
          </span>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 8 }}>
            Working it out… (about 20 seconds)
          </div>
        )}
      </div>
      <Err text={err} />
      {lines && !lines.length && <div className="card card-pad muted">Nothing needs ordering right now.</div>}
      {groups.map(([sup, list]) => (
        <div className="card card-pad" key={sup} style={{ marginTop: 12 }}>
          <div className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b className="grow">{sup}</b>
            <button className="btn" onClick={() => copy(textOf(sup, list))}>
              <Copy size={15} />
              Copy for WhatsApp
            </button>
            <button className="btn primary" onClick={() => makePO(sup, list)}>
              Create draft purchase order
            </button>
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Item</th>
                  <th className="num">Order</th>
                  <th className="num hide-sm">Stock</th>
                  <th className="num hide-sm">Sold 7d / 28d</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.k}>
                    <td>
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={l.on}
                          onChange={(e) => edit(l.k, { on: e.target.checked })}
                          aria-label="Include"
                        />
                      </label>
                    </td>
                    <td>
                      {l.urgent && (
                        <>
                          <AlertCircle size={14} color="var(--danger)" aria-label="Urgent" />{' '}
                        </>
                      )}
                      {l.row.item}
                    </td>
                    <td className="num">
                      <input
                        className="input short"
                        style={{ width: 70, padding: '2px 6px' }}
                        inputMode="numeric"
                        value={l.qty}
                        onChange={(e) => edit(l.k, { qty: e.target.value })}
                        aria-label="Quantity"
                      />{' '}
                      {unit(l)}
                    </td>
                    <td className="num hide-sm">
                      {l.row.stock}
                      {l.row.incoming ? ` (+${l.row.incoming})` : ''}
                    </td>
                    <td className="num hide-sm">
                      {l.row.sold7} / {l.row.sold28}
                    </td>
                    <td className="small">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {lines?.length > 0 && (
        <div className="muted small" style={{ marginTop: 8 }}>
          Purchase orders are saved as drafts — find them under{' '}
          <button className="btn ghost sm" onClick={() => go?.('purchase')}>
            Inventory → Purchase orders
          </button>
          .
        </div>
      )}
    </div>
  )
}

// Promotion ideas
export function AiPromo({ db, cloud, go }) {
  const { storeId } = useStore()
  const [busy, setBusy] = useState(false),
    [ideas, setIdeas] = useState(null),
    [err, setErr] = useState('')
  const rows = useMemo(() => {
    const exp = new Map()
    for (const b of db.batches || [])
      if (b.qty > 0 && (storeId === ALL || b.storeId === storeId)) {
        const d = daysTo(b.expiry)
        if (d <= 45) exp.set(b.itemId, Math.min(exp.get(b.itemId) ?? 999, d))
      }
    return db.items
      .filter((i) => i.trackStock && !i.hasVariants)
      .map((i) => {
        const stock = stockOf(i, storeId),
          s28 = soldQty(db, i.id, storeId, 28)
        return {
          k: i.id,
          item: i.name,
          price: i.price,
          cost: i.cost || 0,
          stock: r2(stock),
          sold28: r2(s28),
          daysToExpiry: exp.get(i.id) ?? null,
        }
      })
      .filter((r) => r.stock > 0 && (r.sold28 === 0 || r.stock / (r.sold28 / 28) > 60 || r.daysToExpiry != null))
      .sort((a, b) => b.stock * b.cost - a.stock * a.cost)
      .slice(0, 100)
  }, [db.items, db.receipts, db.stockMoves, db.batches, storeId]) // eslint-disable-line
  const run = async () => {
    setBusy(true)
    setErr('')
    setIdeas(null)
    try {
      const r = await aiCall(cloud, 'promo', { rows })
      setIdeas(r.ideas || [])
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const name = (k) => db.items.find((i) => i.id === k)?.name || k
  return (
    <div style={{ maxWidth: 900 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Promotion ideas</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          From stock that is not selling, piling up, or close to expiry: bundles and discounts that move it without
          losing money, with ready-to-send WhatsApp messages in English and Malay.
        </div>
        <button className="btn primary" disabled={busy || !aiReady(cloud) || !rows.length} onClick={run}>
          <Sparkles size={16} />
          {busy ? 'Thinking…' : 'Suggest promotions'}
        </button>
        <span className="muted small" style={{ marginLeft: 10 }}>
          {rows.length} item{rows.length === 1 ? '' : 's'} to work with{storeId === ALL ? ' (all shops)' : ''}
        </span>
      </div>
      <Err text={err} />
      {ideas && !ideas.length && <div className="card card-pad muted">No promotion ideas this time.</div>}
      {(ideas || []).map((x, i) => (
        <div className="card card-pad" key={i} style={{ marginTop: 12 }}>
          <div className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b className="grow">{x.title}</b>
            <span className="badge">{x.kind.replace(/_/g, ' ')}</span>
          </div>
          <div className="small" style={{ margin: '6px 0' }}>
            {(x.keys || []).map(name).join(' + ')}
            {x.percent ? ` · ${x.percent}% off` : ''}
            {x.bundlePrice ? ` · ${x.qty ? x.qty + ' for ' : ''}${money(x.bundlePrice, db.settings)}` : ''}
          </div>
          <div className="small muted">{x.why}</div>
          {[
            ['English', x.messageEn],
            ['Bahasa Melayu', x.messageMs],
          ]
            .filter(([, t]) => t)
            .map(([l, t]) => (
              <div key={l} className="ask-msg assistant" style={{ margin: '8px 0 0', maxWidth: '100%' }}>
                <div className="ai-text">
                  <span className="muted small">{l}: </span>
                  {t}
                </div>
                <button className="iconbtn" aria-label={'Copy ' + l} onClick={() => copy(t)}>
                  <Copy size={14} />
                </button>
              </div>
            ))}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={() => go?.('posters')}>
              Make a poster
            </button>
            <button className="btn" onClick={() => go?.('promotions')}>
              Set it up as a promotion
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

// Month-end pack
const lastMonth = () => {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
export function MonthEnd({ db, cloud }) {
  const [month, setMonth] = useState(lastMonth()),
    [lang, setLang] = useState('en'),
    [busy, setBusy] = useState(false),
    [out, setOut] = useState(null),
    [err, setErr] = useState('')
  const m = (n) => money(n, db.settings)
  const run = async () => {
    setBusy(true)
    setErr('')
    setOut(null)
    const [y, mo] = month.split('-').map(Number),
      last = new Date(y, mo, 0).getDate()
    try {
      setOut({
        ...(await aiCall(cloud, 'monthend', {
          from: `${month}-01`,
          to: `${month}-${String(last).padStart(2, '0')}`,
          lang,
        })),
        month,
      })
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const stores = out?.numbers?.stores || []
  const tot = stores.reduce(
    (a, s) => ({
      net: a.net + s.net,
      cost: a.cost + s.cost,
      discounts: a.discounts + s.discounts,
      receipts: a.receipts + s.receipts,
      refundAmount: a.refundAmount + s.refundAmount,
    }),
    { net: 0, cost: 0, discounts: 0, receipts: 0, refundAmount: 0 },
  )
  const exp = (out?.numbers?.expenses || []).reduce((a, x) => a + (x.amount || 0), 0)
  const csv = () =>
    downloadFile(
      `month-end-${out.month}.csv`,
      toCsv([
        ['Shop', 'Receipts', 'Net sales', 'Cost of goods', 'Gross profit', 'Margin %', 'Discounts', 'Refunds'],
        ...stores.map((s) => [
          s.name,
          s.receipts,
          s.net,
          s.cost,
          r2(s.net - s.cost),
          s.net ? r2(((s.net - s.cost) / s.net) * 100) : 0,
          s.discounts,
          s.refundAmount,
        ]),
        [
          'TOTAL',
          tot.receipts,
          r2(tot.net),
          r2(tot.cost),
          r2(tot.net - tot.cost),
          tot.net ? r2(((tot.net - tot.cost) / tot.net) * 100) : 0,
          r2(tot.discounts),
          r2(tot.refundAmount),
        ],
        [],
        ['Expenses', 'Shop', 'Amount'],
        ...(out.numbers.expenses || []).map((x) => [x.category, x.shop, x.amount]),
      ]),
    )
  return (
    <div style={{ maxWidth: 900 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Month-end pack</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          The month's numbers for each shop, compared with the month before, with a plain-language write-up of what
          changed and what to check before the books are closed. Download it for your accountant.
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input"
            type="month"
            style={{ width: 'auto' }}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Month"
          />
          <select
            className="input"
            style={{ width: 'auto' }}
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Language"
          >
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
          <button className="btn primary" disabled={busy || !aiReady(cloud) || !month} onClick={run}>
            <Sparkles size={16} />
            {busy ? 'Writing…' : 'Build the pack'}
          </button>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 8 }}>
            Reading the month… (about 30 seconds)
          </div>
        )}
      </div>
      <Err text={err} />
      {out && (
        <>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Shop</th>
                    <th className="num">Receipts</th>
                    <th className="num">Net sales</th>
                    <th className="num">Cost</th>
                    <th className="num">Gross profit</th>
                    <th className="num">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {stores.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name}</td>
                      <td className="num">{s.receipts}</td>
                      <td className="num">{m(s.net)}</td>
                      <td className="num">{m(s.cost)}</td>
                      <td className="num">{m(s.net - s.cost)}</td>
                      <td className="num">{s.net ? r2(((s.net - s.cost) / s.net) * 100) : 0}%</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td>
                    <td className="num">{tot.receipts}</td>
                    <td className="num">{m(tot.net)}</td>
                    <td className="num">{m(tot.cost)}</td>
                    <td className="num">{m(tot.net - tot.cost)}</td>
                    <td className="num">{tot.net ? r2(((tot.net - tot.cost) / tot.net) * 100) : 0}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="small" style={{ marginTop: 8 }}>
              Expenses recorded: <b>{m(exp)}</b> · Profit after expenses: <b>{m(tot.net - tot.cost - exp)}</b>
            </div>
          </div>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="ai-text">{out.text}</div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={() => copy(out.text)}>
              <Copy size={15} />
              Copy the write-up
            </button>
            <button className="btn" onClick={csv}>
              <Download size={15} />
              Download numbers (CSV)
            </button>
            <button className="btn" onClick={() => downloadFile(`month-end-${out.month}.txt`, out.text, 'text/plain')}>
              <Download size={15} />
              Download write-up
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// Supplier statement check
const refKey = (s) =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
const sameSup = (a, b) => {
  const x = normText(a),
    y = normText(b)
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x))
}
const recTotal = (r) =>
  r.invoiceTotal != null && r.invoiceTotal !== ''
    ? Number(r.invoiceTotal)
    : r2((r.rows || []).filter((x) => x.include !== false).reduce((a, x) => a + (Number(x.amount) || 0), 0))
export function compareStatement(db, supplier, st) {
  const ours = db.receivings.filter((r) => r.status === 'accepted' && r.invoiceNo && sameSup(r.supplier, supplier))
  const seen = new Set(),
    out = []
  for (const l of st.lines || []) {
    if (l.type && l.type !== 'invoice' && l.type !== 'debit_note') {
      out.push({ ...l, status: 'info' })
      continue
    }
    const k = refKey(l.ref)
    const rec = ours.find((r) => {
      const o = refKey(r.invoiceNo)
      return o && (o === k || (k.length >= 6 && (o.includes(k) || k.includes(o))))
    })
    if (!rec) {
      out.push({ ...l, status: 'missing' })
      continue
    }
    seen.add(rec.id)
    const t = recTotal(rec)
    out.push({ ...l, status: Math.abs(t - l.amount) <= 0.05 ? 'ok' : 'diff', ours: t })
  }
  const dates = (st.lines || [])
    .map((l) => l.date)
    .filter(Boolean)
    .sort()
  const lo = dates[0] || '0000',
    hi = dates.at(-1) || '9999'
  const notOnStatement = ours.filter(
    (r) =>
      !seen.has(r.id) &&
      (!r.invoiceDate || (String(r.invoiceDate).slice(0, 10) >= lo && String(r.invoiceDate).slice(0, 10) <= hi)),
  )
  return { lines: out, notOnStatement }
}
export function StatementCheck({ db, cloud }) {
  const [sup, setSup] = useState(''),
    [shots, setShots] = useState([]),
    [busy, setBusy] = useState(false),
    [res, setRes] = useState(null),
    [err, setErr] = useState('')
  const m = (n) => money(n, db.settings)
  const run = async () => {
    setBusy(true)
    setErr('')
    setRes(null)
    try {
      const r = await aiCall(cloud, 'statement', {
        images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })),
      })
      const supplier = sup || r.supplier || ''
      setRes({ supplier, st: r, ...compareStatement(db, supplier, r) })
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const count = (s) => (res?.lines || []).filter((l) => l.status === s).length
  const message = () => {
    const L = [`Hi, we checked your statement against the invoices we received.`]
    const miss = res.lines.filter((l) => l.status === 'missing'),
      diff = res.lines.filter((l) => l.status === 'diff')
    if (miss.length) {
      L.push('', 'On your statement but we have no record of receiving:')
      for (const l of miss) L.push(`• ${l.ref}${l.date ? ' (' + l.date + ')' : ''} — ${m(l.amount)}`)
    }
    if (diff.length) {
      L.push('', 'Different amount:')
      for (const l of diff) L.push(`• ${l.ref} — your statement ${m(l.amount)}, our invoice ${m(l.ours)}`)
    }
    L.push('', 'Please check and send us a corrected statement / the missing invoice copies. Thank you.')
    return L.join('\n')
  }
  const badge = {
    ok: ['badge green', 'Matches'],
    diff: ['badge amber', 'Amount differs'],
    missing: ['badge red', 'Not received'],
    info: ['badge gray', 'Credit / payment'],
  }
  return (
    <div style={{ maxWidth: 940 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Supplier statement check</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Take a photo of a supplier's monthly statement. The AI reads it and checks every invoice against what you
          actually received in Sini Mart — so you only pay for goods that arrived, at the right amount.
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <select
            className="input"
            style={{ width: 'auto', minWidth: 200 }}
            value={sup}
            onChange={(e) => setSup(e.target.value)}
            aria-label="Supplier"
          >
            <option value="">Supplier (as printed on the statement)</option>
            {db.suppliers.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <PhotoPick onChange={setShots} label="Photo of the statement" />
        <div style={{ marginTop: 10 }}>
          <button className="btn primary" disabled={busy || !aiReady(cloud) || !shots.length} onClick={run}>
            <Sparkles size={16} />
            {busy ? 'Checking…' : 'Read and check'}
          </button>
        </div>
      </div>
      <Err text={err} />
      {res && (
        <>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <b className="grow">
                {res.supplier || 'Supplier'}
                {res.st.period || res.st.statementDate ? ` · ${res.st.period || res.st.statementDate}` : ''}
              </b>
              <span className="badge green">{count('ok')} match</span>
              <span className="badge amber">{count('diff')} differ</span>
              <span className="badge red">{count('missing')} not received</span>
              {res.st.closingBalance != null && <span className="badge">Balance {m(res.st.closingBalance)}</span>}
            </div>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Document</th>
                    <th className="num">Statement</th>
                    <th className="num">We received</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {res.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.date || '—'}</td>
                      <td>
                        {l.ref}
                        {l.type && l.type !== 'invoice' ? (
                          <span className="muted small"> · {l.type.replace('_', ' ')}</span>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className="num">{m(l.amount)}</td>
                      <td className="num">{l.ours != null ? m(l.ours) : '—'}</td>
                      <td>
                        <span className={badge[l.status][0]}>{badge[l.status][1]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {res.notOnStatement.length > 0 && (
            <div className="card card-pad" style={{ marginTop: 12 }}>
              <b>Received by you but not on this statement</b>
              <div className="small muted">These may belong to the next statement.</div>
              {res.notOnStatement.map((r) => (
                <div key={r.id} className="small">
                  {r.invoiceNo} · {r.invoiceDate || ''} · {m(recTotal(r))}
                </div>
              ))}
            </div>
          )}
          {(count('missing') > 0 || count('diff') > 0) && (
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => copy(message())}>
                <Copy size={15} />
                Copy a message to the supplier
              </button>
            </div>
          )}
          {!count('missing') && !count('diff') && (
            <div className="rv-warn" style={{ background: 'var(--brand-50)' }}>
              <CheckCircle2 size={16} />
              Everything on the statement matches what you received.
            </div>
          )}
        </>
      )}
    </div>
  )
}

// Shelf photo check
export function ShelfCheck({ db, cloud }) {
  const { storeId } = useStore()
  const [shots, setShots] = useState([]),
    [busy, setBusy] = useState(false),
    [res, setRes] = useState(null),
    [err, setErr] = useState('')
  const run = async () => {
    setBusy(true)
    setErr('')
    setRes(null)
    try {
      const r = await aiCall(cloud, 'shelf', { images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })) })
      setRes({
        ...r,
        rows: (r.products || []).map((p) => ({
          ...p,
          itemId: bestMatch(db, [p.brand, p.name, p.size].filter(Boolean).join(' ')),
        })),
      })
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const setItem = (i, itemId) => setRes((r) => ({ ...r, rows: r.rows.map((x, k) => (k === i ? { ...x, itemId } : x)) }))
  const advice = (p) => {
    const it = db.items.find((x) => x.id === p.itemId)
    if (!it) return null
    const st = stockOf(it, storeId)
    if (p.gap && st > 0) return ['Refill the shelf — the system says ' + st + ' in stock', 'amber']
    if (p.gap && st <= 0) return ['Out of stock — reorder', 'red']
    if (!p.gap && (p.facings || 0) > 0 && st <= 0)
      return ['On the shelf but the system shows ' + st + ' — count and correct the stock', 'amber']
    return ['Looks fine', 'green']
  }
  const todo = () =>
    (res?.rows || [])
      .map((p) => {
        const a = advice(p)
        const it = db.items.find((x) => x.id === p.itemId)
        return a && a[1] !== 'green' ? `• ${it?.name || p.name}: ${a[0]}` : null
      })
      .filter(Boolean)
      .join('\n')
  return (
    <div style={{ maxWidth: 940 }}>
      <NotReady cloud={cloud} />
      <ShopNeeded storeId={storeId} />
      <div className="card card-pad">
        <b>Shelf check (photo)</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Take a photo of a shelf or chiller. The AI lists what it sees and the empty gaps, and compares with the stock
          in Sini Mart: what to refill, what is out of stock, and where the system count looks wrong. It reads what is
          visible only — it is a helper, not a stock count.
        </div>
        <PhotoPick onChange={setShots} label="Photo of the shelf" max={3} />
        <div style={{ marginTop: 10 }}>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || !shots.length || storeId === ALL}
            onClick={run}
          >
            <Sparkles size={16} />
            {busy ? 'Looking…' : 'Check this shelf'}
          </button>
        </div>
      </div>
      <Err text={err} />
      {res && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          {res.note && (
            <div className="small muted" style={{ marginBottom: 6 }}>
              {res.note}
            </div>
          )}
          {res.emptyGaps > 0 && (
            <div className="rv-warn">
              <AlertTriangle size={16} />
              {res.emptyGaps} empty space{res.emptyGaps > 1 ? 's' : ''} on the shelf with no product.
            </div>
          )}
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Seen on the shelf</th>
                  <th>Item in Sini Mart</th>
                  <th className="num">Facings</th>
                  <th className="num">System stock</th>
                  <th>What to do</th>
                </tr>
              </thead>
              <tbody>
                {res.rows.map((p, i) => {
                  const a = advice(p)
                  const it = db.items.find((x) => x.id === p.itemId)
                  return (
                    <tr key={i}>
                      <td>
                        {p.name}
                        {p.gap ? (
                          <span className="badge amber" style={{ marginLeft: 6 }}>
                            gap
                          </span>
                        ) : (
                          ''
                        )}
                        {p.note ? <div className="small muted">{p.note}</div> : ''}
                      </td>
                      <td style={{ minWidth: 200 }}>
                        <ItemSelect
                          db={db}
                          text={[p.brand, p.name, p.size].filter(Boolean).join(' ')}
                          value={p.itemId}
                          onChange={(v) => setItem(i, v)}
                        />
                      </td>
                      <td className="num">{p.facings ?? '—'}</td>
                      <td className="num">{it ? stockOf(it, storeId) : '—'}</td>
                      <td>
                        {a ? (
                          <span className={'badge ' + a[1]}>{a[0]}</span>
                        ) : (
                          <span className="muted small">choose the item</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {todo() && (
            <button className="btn" style={{ marginTop: 10 }} onClick={() => copy(todo())}>
              <Copy size={15} />
              Copy the to-do list
            </button>
          )}
        </div>
      )}
    </div>
  )
}

// Expiry dates from photos
export function ExpiryPhoto({ db, setDb, cloud }) {
  const { storeId } = useStore()
  const [shots, setShots] = useState([]),
    [busy, setBusy] = useState(false),
    [rows, setRows] = useState(null),
    [err, setErr] = useState('')
  const run = async () => {
    setBusy(true)
    setErr('')
    setRows(null)
    try {
      const r = await aiCall(cloud, 'expiryphoto', {
        images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })),
      })
      setRows(
        (r.items || []).map((x) => ({
          ...x,
          itemId: bestMatch(db, [x.name, x.size].filter(Boolean).join(' ')),
          qty: x.qty ?? '',
          on: true,
        })),
      )
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const set = (i, patch) => setRows((rs) => rs.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = (x) => x.on && x.itemId && /^\d{4}-\d{2}-\d{2}$/.test(x.expiry) && Number(x.qty) > 0
  const add = () => {
    const pick = rows.filter(ready)
    if (!pick.length) return toast('Choose the item and the quantity first')
    setDb((d) => {
      for (const x of pick)
        addBatch(d, { itemId: x.itemId, storeId, expiry: x.expiry, qty: Number(x.qty), source: 'Photo (AI)' })
      return d
    })
    setRows((rs) => rs.filter((x) => !ready(x)))
    toast(`${pick.length} expiry date${pick.length > 1 ? 's' : ''} added`)
  }
  return (
    <div style={{ maxWidth: 940 }}>
      <NotReady cloud={cloud} />
      <ShopNeeded storeId={storeId} />
      <div className="card card-pad">
        <b>Expiry dates from photos</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Photograph the date on the packs or cartons (several products in one photo is fine). The AI reads the product
          and its expiry date; you confirm the item and how many, and they go onto the Expiry list so you get warned
          before they expire.
        </div>
        <PhotoPick onChange={setShots} label="Photo of the dates" />
        <div style={{ marginTop: 10 }}>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || !shots.length || storeId === ALL}
            onClick={run}
          >
            <Sparkles size={16} />
            {busy ? 'Reading…' : 'Read the dates'}
          </button>
        </div>
      </div>
      <Err text={err} />
      {rows && !rows.length && (
        <div className="card card-pad muted">No dates could be read — try a closer, sharper photo.</div>
      )}
      {rows?.length > 0 && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Read from photo</th>
                  <th>Item</th>
                  <th>Expires</th>
                  <th className="num">How many</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => (
                  <tr key={i}>
                    <td>
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={x.on}
                          onChange={(e) => set(i, { on: e.target.checked })}
                          aria-label="Include"
                        />
                      </label>
                    </td>
                    <td>
                      {x.name}
                      {x.size ? ' ' + x.size : ''}
                      {x.note ? <div className="small muted">{x.note}</div> : ''}
                    </td>
                    <td style={{ minWidth: 200 }}>
                      <ItemSelect
                        db={db}
                        text={[x.name, x.size].filter(Boolean).join(' ')}
                        value={x.itemId}
                        onChange={(v) => set(i, { itemId: v })}
                      />
                    </td>
                    <td>
                      <input
                        className="input"
                        type="date"
                        value={x.expiry}
                        onChange={(e) => set(i, { expiry: e.target.value })}
                        aria-label="Expiry date"
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input"
                        style={{ width: 80 }}
                        inputMode="numeric"
                        value={x.qty}
                        onChange={(e) => set(i, { qty: e.target.value })}
                        aria-label="Quantity"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} onClick={add}>
            Add to the expiry list
          </button>
        </div>
      )}
    </div>
  )
}

// Help box (cashiers and managers)
const HELPQ = 'sinimart-help'
const HELP_EXAMPLES = [
  'How do I do a refund?',
  'Macam mana nak tutup shift?',
  'How do I receive stock from an invoice?',
  '怎么用二维码收款?',
  'The cash is short — what do I do?',
]
export function HelpBox({ db, user, cloud }) {
  const [msgs, setMsgs] = useState(() => readJson(HELPQ, []))
  const [q, setQ] = useState(''),
    [busy, setBusy] = useState(false)
  const end = useRef()
  const keep = (list) => {
    setMsgs(list)
    writeJson(HELPQ, list.slice(-20))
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
      const r = await aiCall(cloud, 'help', { question, history: before.slice(-6), role: roleOf(db, user)?.name })
      keep([...list, { role: 'assistant', text: r.text }])
    } catch (e) {
      keep([...list, { role: 'assistant', text: e.message, err: true }])
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ask" style={{ maxWidth: 720 }}>
      {!aiReady(cloud) && (
        <div className="rv-warn">
          <AlertTriangle size={16} />
          Help needs internet and this device signed in to the cloud.
        </div>
      )}
      <div className="ask-list">
        {!msgs.length && (
          <div className="card card-pad">
            <b>Ask for help</b>
            <div className="muted small" style={{ margin: '4px 0 10px' }}>
              Ask how to do anything in the till or Back Office, in English, Bahasa Melayu or Chinese. For approvals and
              limits, a manager decides.
            </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {HELP_EXAMPLES.map((x) => (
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
          </div>
        ))}
        {busy && (
          <div className="ask-msg assistant">
            <div className="ai-text muted">Thinking…</div>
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
          placeholder="How do I…?"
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

// Item pictures: AI matches photos to items
export function PhotoMatch({ db, setDb, cloud }) {
  const [rows, setRows] = useState(null),
    [busy, setBusy] = useState(false),
    [prog, setProg] = useState(0),
    [replace, setReplace] = useState(false)
  const ref = useRef()
  const matchOf = (r) => {
    const bc = String(r.barcode || '').replace(/\D/g, '')
    if (bc.length >= 6) {
      const it = findBarcode(db.items, bc)?.item
      if (it) return { itemId: it.id, how: 'barcode' }
    }
    const id = bestMatch(db, [r.name, r.size].filter(Boolean).join(' '), 0.6)
    return { itemId: id, how: id ? 'name' : '' }
  }
  const run = async (files) => {
    const list = [...files].slice(0, 40)
    if (!list.length) return
    setBusy(true)
    setProg(0)
    setRows([])
    const out = []
    let done = 0
    const one = async (f) => {
      try {
        const ph = await photoForAi(f, 1000)
        const r = await aiCall(cloud, 'newitem', {
          images: [{ data: ph.data, mediaType: ph.mediaType }],
          categories: [],
        })
        const row = {
          file: f,
          thumb: ph.thumb,
          read: [r.name, r.size].filter(Boolean).join(' '),
          barcode: r.barcode || '',
        }
        out.push({ ...row, ...matchOf(r), use: true })
      } catch (e) {
        out.push({
          file: f,
          thumb: URL.createObjectURL(f),
          read: '',
          barcode: '',
          itemId: null,
          how: '',
          use: false,
          err: e.message,
        })
      }
      setProg(++done)
    }
    const q = [...list]
    await Promise.all(
      [0, 1, 2].map(async () => {
        while (q.length) await one(q.shift())
      }),
    )
    setRows(out)
    setBusy(false)
  }
  const set = (i, patch) => setRows((rs) => rs.map((x, k) => (k === i ? { ...x, ...patch } : x)))
  const ready = (x, i) => {
    if (!x.use || !x.itemId) return false
    const it = db.items.find((a) => a.id === x.itemId)
    if (!it || (it.image && !replace)) return false
    if (rows.findIndex((y) => y.use && y.itemId === x.itemId) !== i) return false
    return true
  }
  const todo = rows ? rows.filter(ready) : []
  const apply = async () => {
    const keys = []
    for (const x of todo) {
      try {
        const url = await photoToDataUrl(x.file)
        const key = 'img_' + x.itemId + '_' + Date.now().toString(36)
        await putImage(key, url)
        keys.push([x.itemId, key])
      } catch {
        /* skip */
      }
    }
    setDb((d) => {
      for (const [id, key] of keys) {
        const it = d.items.find((i) => i.id === id)
        if (it) it.image = key
      }
      return d
    })
    toast(`${keys.length} picture${keys.length === 1 ? '' : 's'} added`)
    setRows((rs) => rs.filter((x, i) => !ready(x, i)))
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Item pictures from photos</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Choose many product photos at once (the front of the pack; up to 40). The AI reads each one — name, size,
          barcode — and matches it to your item by barcode first, then by name. You check the matches, then the pictures
          are added to the item list.
        </div>
        <input
          ref={ref}
          type="file"
          accept="image/*"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            run(e.target.files)
            e.target.value = ''
          }}
        />
        <div className="row" style={{ gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn primary" disabled={busy || !aiReady(cloud)} onClick={() => ref.current.click()}>
            <Camera size={16} />
            {busy ? `Reading ${prog}…` : 'Choose product photos'}
          </button>
          <label className="small tick">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /> Replace pictures
            items already have
          </label>
        </div>
      </div>
      {rows?.length > 0 && !busy && (
        <div className="card card-pad" style={{ marginTop: 12 }}>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Photo</th>
                  <th>Read from photo</th>
                  <th>Item in Sini Mart</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => {
                  const it = db.items.find((a) => a.id === x.itemId)
                  const dup = x.use && x.itemId && rows.findIndex((y) => y.use && y.itemId === x.itemId) !== i
                  return (
                    <tr key={i}>
                      <td>
                        <label className="tick">
                          <input
                            type="checkbox"
                            checked={x.use}
                            onChange={(e) => set(i, { use: e.target.checked })}
                            aria-label="Use this photo"
                          />
                        </label>
                      </td>
                      <td>
                        <img src={x.thumb} alt={'Photo ' + (i + 1)} style={{ height: 56, borderRadius: 6 }} />
                      </td>
                      <td>
                        {x.read || <span className="muted">could not read</span>}
                        {x.barcode ? <div className="small muted">{x.barcode}</div> : ''}
                        {x.err ? (
                          <div className="small" style={{ color: 'var(--danger)' }}>
                            {x.err}
                          </div>
                        ) : (
                          ''
                        )}
                      </td>
                      <td style={{ minWidth: 220 }}>
                        <ItemSelect
                          db={db}
                          text={x.read}
                          value={x.itemId}
                          onChange={(v) => set(i, { itemId: v, how: v ? 'chosen' : '' })}
                        />
                      </td>
                      <td className="small">
                        {!x.itemId ? (
                          <span className="badge amber">choose the item</span>
                        ) : dup ? (
                          <span className="badge amber">another photo already uses this item</span>
                        ) : it?.image && !replace ? (
                          <span className="badge gray">already has a picture</span>
                        ) : (
                          <span className="badge green">
                            {x.how === 'barcode' ? 'barcode match' : x.how === 'name' ? 'name match' : 'ready'}
                          </span>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <button className="btn primary" style={{ marginTop: 10 }} disabled={!todo.length} onClick={apply}>
            Add {todo.length} picture{todo.length === 1 ? '' : 's'} to the item list
          </button>
        </div>
      )}
    </div>
  )
}
