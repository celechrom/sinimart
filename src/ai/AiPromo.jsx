// Items → Promotion ideas: bundles and discounts for slow, overstocked or near-expiry stock.
import { useStore } from '../core/store'
import { useState, useMemo } from 'react'
import { daysTo } from '../stock/batches'
import { soldQty } from '../stock/salesSpeed'
import { r2, money } from '../core/format'
import { aiCall, aiReady } from './ai'
import { NotReady, Err, copy } from './aiParts'
import { Sparkles, Copy } from 'lucide-react'
import { ALL } from '../core/shops'
import { holdsStock } from '../stock/levels'
import { availOf } from '../stock/onTickets'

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
      .filter(holdsStock)
      .map((i) => {
        const stock = availOf(db, i, storeId),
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
  }, [db.items, db.receipts, db.stockMoves, db.batches, db.openTickets, storeId]) // eslint-disable-line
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
