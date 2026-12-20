// Inventory → Shelf check (AI): gaps and stock mismatches seen on a shelf photo.
import { useStore } from '../core/store'
import { useState } from 'react'
import { aiCall, aiReady } from './ai'
import { bestMatch, NotReady, ShopNeeded, PhotoPick, Err, ItemSelect, copy } from './aiParts'
import { Sparkles, AlertTriangle, Copy } from 'lucide-react'
import { ALL } from '../core/shops'
import { stockOf, holderOf } from '../stock/levels'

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
    const st = stockOf(holderOf(db.items, it), storeId)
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
                      <td className="num">{it ? stockOf(holderOf(db.items, it), storeId) : '—'}</td>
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
