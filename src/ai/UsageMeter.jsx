import { MoneyInput } from '../core/MoneyInput'
// The AI spend meter: this month's estimated cost against the monthly credit.
import { useState, useEffect } from 'react'
import { aiCall, aiReady } from './ai'
import { RefreshCw } from 'lucide-react'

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
          <MoneyInput
            className="input short"
            style={{ width: 90, display: 'inline-block', padding: '2px 8px' }}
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
