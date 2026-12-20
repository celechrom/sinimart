// Back Office → Expiry dates.
import { useState, useMemo } from 'react'
import { Sparkles, CalendarClock, Percent, PackageX } from 'lucide-react'
import { aiReady, suggestClearance } from '../ai/ai'
import { money, uid, isoDay, fmtDate } from '../core/format'
import { useStore } from '../core/store'
import { askConfirm, toast, Toolbar } from '../core/ui'
import { priceOf } from '../items/catalog'
import { batchesLeft, daysTo } from './batches'
import { ALL } from '../core/shops'
import { addStock } from './levels'
import { nameCase } from '../core/valid'

// Expiry dates
export function Expiry({ db, setDb, user, cloud }) {
  const [aiPct, setAiPct] = useState(null)
  const [aiBusy, setAiBusy] = useState(false)
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [days, setDays] = useState(s.expiryWarnDays || 30)
  const shops = storeId === ALL ? db.stores : db.stores.filter((x) => x.id === storeId)
  const rows = useMemo(() => {
    const out = []
    for (const it of db.items.filter(
      (i) => !i.stockFrom && (i.trackExpiry || (db.batches || []).some((b) => b.itemId === i.id)),
    ))
      for (const st of shops)
        for (const b of batchesLeft(db, it.id, st.id)) {
          const d = daysTo(b.expiry)
          if (d <= days) out.push({ it, st, b, d })
        }
    return out.sort((a, b) => a.d - b.d)
  }, [db, days, storeId]) // eslint-disable-line
  const writeOff = async (r) => {
    if (!(await askConfirm(`Write off ${r.b.left} × ${r.it.name} at ${r.st.name} as expired?`))) return
    setDb((d) => {
      const it = d.items.find((i) => i.id === r.it.id)
      addStock(it, r.st.id, -r.b.left)
      d.stockMoves.push({
        id: uid('m_'),
        date: Date.now(),
        itemId: it.id,
        storeId: r.st.id,
        qty: -r.b.left,
        reason: 'Expired',
        note: 'Expiry ' + r.b.expiry,
        by: user.id,
      })
      return d
    })
    toast('Written off')
  }
  const clearance = (r, pct = 30) => {
    setDb((d) => {
      d.promotions = d.promotions || []
      d.promotions.push({
        id: uid('pr_'),
        name: nameCase(d, `CLEARANCE ${r.it.name}`).slice(0, 40),
        type: 'percent',
        percent: pct,
        itemIds: [r.it.id],
        categoryIds: [],
        start: isoDay(new Date()),
        end: r.b.expiry,
        days: [],
        storeIds: [r.st.id],
        memberOnly: false,
        active: true,
      })
      d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== r.it.id)
      d.tagQueue.push({ id: r.it.id, at: Date.now() })
      return d
    })
    toast(`${pct}% clearance promotion created until the expiry date`)
  }
  return (
    <>
      <Toolbar>
        <span className="muted small">Show items expiring within</span>
        <select
          aria-label="Expiring within"
          className="input"
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
        >
          {[7, 14, 30, 60, 90].map((d) => (
            <option key={d} value={d}>
              {d} days
            </option>
          ))}
        </select>
        <button
          className="btn"
          disabled={aiBusy || !rows.length || !aiReady(cloud)}
          onClick={async () => {
            setAiBusy(true)
            try {
              setAiPct(
                await suggestClearance(
                  db,
                  cloud,
                  rows.filter((r) => r.d >= 0).map((r) => ({ ...r, price: priceOf(r.it, r.st.id) || 0 })),
                ),
              )
            } catch (e) {
              toast(e.message)
            } finally {
              setAiBusy(false)
            }
          }}
        >
          <Sparkles size={16} />
          {aiBusy ? 'Thinking…' : 'SUGGEST CLEARANCE (AI)'}
        </button>
        <div style={{ flex: 1 }} />
        <span className="muted small">
          Turn on "Track expiry dates" on an item; staff then enter the expiry date when receiving it.
        </span>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              {storeId === ALL && <th>Shop</th>}
              <th>Expiry</th>
              <th className="num">Left (est.)</th>
              <th className="num">Value</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.b.id + r.st.id}>
                <td>{r.it.name}</td>
                {storeId === ALL && <td>{r.st.name}</td>}
                <td>
                  <CalendarClock size={13} /> {fmtDate(r.b.expiry)}{' '}
                  <span className={'badge ' + (r.d < 0 ? 'red' : r.d <= 7 ? 'amber' : '')}>
                    {r.d < 0 ? `expired ${-r.d}d ago` : r.d === 0 ? 'today' : `in ${r.d}d`}
                  </span>
                </td>
                <td className="num">{r.b.left}</td>
                <td className="num">{m(r.b.left * (priceOf(r.it, r.st.id) || 0))}</td>
                <td className="right">
                  {r.d >= 0 && aiPct?.[r.b.id + r.st.id] && (
                    <span className="small muted" title={aiPct[r.b.id + r.st.id].reason || ''}>
                      AI: {aiPct[r.b.id + r.st.id].reason}{' '}
                    </span>
                  )}
                  {r.d >= 0 && (
                    <button
                      className="btn sm"
                      onClick={() => clearance(r, Math.round(aiPct?.[r.b.id + r.st.id]?.percent ?? 30) || 30)}
                    >
                      <Percent size={13} />
                      {aiPct?.[r.b.id + r.st.id] ? `${Math.round(aiPct[r.b.id + r.st.id].percent)}% off` : 'Clearance'}
                    </button>
                  )}{' '}
                  <button className="btn sm danger" onClick={() => writeOff(r)}>
                    <PackageX size={13} />
                    Write off
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">
                  Nothing expiring in the next {days} days
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        "Left" assumes the oldest expiry is sold first. Use a stock count if shelves differ.
      </div>
    </>
  )
}
