// Back Office → Sales summary.
import { useState, useLayoutEffect, useRef } from 'react'
import { Download } from 'lucide-react'
import { r2, money, addDays, fmtDate, downloadFile, toCsv } from '../core/format'
import { useStore } from '../core/store'
import { rowButton } from '../core/ui'
import { useRange, filterReceipts, Delta } from './reportkit'
import { kpis, netExVoucher } from './kpis'
import { voucherShare } from '../money/voucherLedger'
import { ALL, storeName } from '../core/shops'
import { can } from '../core/perms'

export const minus = (m, v) => (v ? '-' + m(v) : m(0))
export const signed = (m, v) => (v > 0.004 ? '+' + m(v) : m(v))

export function Dashboard({ db, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const range = useRange('7')
  const [emp, setEmp] = useState('all')
  const [metric, setMetric] = useState('net')
  const showProfit = can(db, user, 'bo.viewCost')
  const recs = filterReceipts(db, range, storeId, emp)
  const prevRecs = filterReceipts(db, { ...range, a: range.prevA, b: range.prevB }, storeId, emp)
  const k = kpis(recs),
    kp = kpis(prevRecs)
  const sales = recs.filter((r) => r.type === 'sale')
  const KP = [
    ['gross', 'Gross sales'],
    ['refunds', 'Returns & refunds'],
    ['discounts', 'Discounts'],
    ['voucher', 'Paid by voucher'],
    ['net', 'Net sales'],
    ...(showProfit
      ? [
          ['cost', 'Cost price'],
          ['profit', 'Gross profit'],
        ]
      : []),
    ['receipts', 'Receipts'], // (sales given out, a count: not money)
  ].map(([key, l]) => [key, l, key === 'receipts' ? k.count : k[key], key === 'receipts' ? kp.count : kp[key]])
  const shown = (key) => (key === 'receipts' ? (n) => String(n) : m)
  const byStore =
    storeId === ALL
      ? db.stores.map((st) => ({
          name: st.name,
          v: r2(recs.filter((r) => r.storeId === st.id).reduce((a, r) => a + netExVoucher(r), 0)),
        }))
      : null

  // series
  const oneDay = range.b - range.a <= 86400000 + 1000
  const buckets = []
  if (oneDay)
    for (let h = 0; h < 24; h++)
      buckets.push({
        label: String(h).padStart(2, '0') + ':00',
        short: String(h),
        a: range.a + h * 3600000,
        b: range.a + (h + 1) * 3600000,
      })
  else
    for (let t = range.a; t < range.b; t = addDays(t, 1).getTime())
      buckets.push({
        label: fmtDate(t),
        short: new Date(t).getDate() + '/' + (new Date(t).getMonth() + 1),
        a: t,
        b: addDays(t, 1).getTime(),
      })
  const val = (r) => {
    const n = r.subtotal - r.discountTotal,
      keep = 1 - voucherShare(r)
    if (metric === 'gross')
      return r.type === 'sale' ? r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0) : 0
    if (metric === 'refunds')
      return -(r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0))
    if (metric === 'receipts') return r.type === 'sale' ? 1 : 0
    if (metric === 'discounts') return r.discountTotal
    if (metric === 'voucher') return n * (1 - keep)
    if (metric === 'cost') return r.costTotal * keep
    if (metric === 'profit') return (n - r.costTotal) * keep
    return n * keep
  }
  for (const bk of buckets)
    bk.v = r2(recs.filter((r) => r.date >= bk.a && r.date < bk.b).reduce((a, r) => a + val(r), 0))

  // breakdowns
  const byItem = {},
    byCat = {},
    byPay = {},
    byEmp = {}
  const itemCat = Object.fromEntries(db.items.map((i) => [i.id, i.categoryId]))
  for (const r of recs) {
    for (const l of r.lines) {
      const k = l.itemId || l.name
      byItem[k] ??= { name: l.name, qty: 0, net: 0, profit: 0 }
      const ln = l.net ?? l.gross
      byItem[k].qty = r2(byItem[k].qty + l.qty * (l.unitQty || 1))
      byItem[k].net += ln
      byItem[k].profit += ln - (l.cost || 0) * l.qty
      const c = itemCat[l.itemId] || 'none'
      byCat[c] = (byCat[c] || 0) + ln
    }
    for (const p of r.payments) byPay[p.type] = (byPay[p.type] || 0) + p.amount
    byEmp[r.employeeId] = (byEmp[r.employeeId] || 0) + netExVoucher(r)
  }
  const topItems = Object.values(byItem).sort((a, b) => b.net - a.net)
  const catRows = Object.entries(byCat)
    .map(([id, v]) => ({ name: db.categories.find((c) => c.id === id)?.name || 'No category', v: r2(v) }))
    .sort((a, b) => b.v - a.v)
  const payRows = Object.entries(byPay)
    .map(([k, v]) => ({ name: k, v: r2(v) }))
    .sort((a, b) => b.v - a.v)
  const empRows = Object.entries(byEmp)
    .map(([id, v]) => ({ name: db.employees.find((e) => e.id === id)?.name || 'Unknown', v: r2(v) }))
    .sort((a, b) => b.v - a.v)

  const exportCsv = () => {
    const rows = [
      [
        storeName(db, storeId) + ' — Date',
        'Gross sales',
        'Refunds',
        'Discounts',
        'Paid by voucher',
        'Net sales',
        'Cost',
        'Gross profit',
        'Receipts',
      ],
    ]
    for (const bk of buckets) {
      const kk = kpis(recs.filter((r) => r.date >= bk.a && r.date < bk.b))
      rows.push([bk.label, kk.gross, kk.refunds, kk.discounts, kk.voucher, kk.net, kk.cost, kk.profit, kk.count])
    }
    downloadFile(`sales-summary-${range.label}.csv`, toCsv(rows))
  }
  const exportItems = () =>
    downloadFile(
      `sales-by-item-${range.label}.csv`,
      toCsv([
        ['Item', 'Qty sold', 'Net sales', 'Gross profit'],
        ...topItems.map((i) => [i.name, i.qty, r2(i.net), r2(i.profit)]),
      ]),
    )

  return (
    <>
      <div className="toolbar">
        {range.ui}
        <select aria-label="Employee" className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>
          <option value="all">All employees</option>
          {db.employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={exportCsv}>
          <Download size={16} />
          Export
        </button>
      </div>
      <div className="card">
        <div className="kpis">
          {KP.map(([key, l, v, pv]) => (
            <div
              key={key}
              className={'kpi' + (metric === key ? ' on' : '')}
              {...rowButton(() => setMetric(key))}
              aria-pressed={metric === key}
            >
              <div className="l">{l}</div>
              <div className="v">{shown(key)(v)}</div>
              <div className="small muted">
                {shown(key)(pv)} prev. <Delta now={v} prev={pv} />
              </div>
            </div>
          ))}
        </div>
        <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
          <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap', rowGap: 2 }}>
            <h4 style={{ margin: 0, flex: '1 1 180px' }}>
              {KP.find((x) => x[0] === metric)[1]} {oneDay ? 'by hour' : 'by day'}
            </h4>
            <span className="muted small">
              {sales.length} receipt{sales.length === 1 ? '' : 's'} · avg sale {m(k.avg)}
              {Math.abs(k.rounding) > 0.004 ? ` · cash rounding ${signed(m, k.rounding)}` : ''}
            </span>
          </div>
          {sales.length ? (
            <BarChart data={buckets} fmt={shown(metric)} whole={metric === 'receipts'} />
          ) : (
            <div className="empty">No sales in this period. Pick other dates above.</div>
          )}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 18 }}>
        <div className="card top-items-card">
          <div className="card-pad row" style={{ paddingBottom: 0 }}>
            <h4 style={{ flex: 1, margin: 0 }}>Top items</h4>
            <button className="btn sm ghost" onClick={exportItems}>
              <Download size={14} />
              CSV
            </button>
          </div>
          <div className="tbl-wrap" style={{ maxHeight: 360 }} tabIndex={0} role="region" aria-label="Top items">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th className="num">Net sales</th>
                  <th className="num">Profit</th>
                </tr>
              </thead>
              <tbody>
                {topItems.slice(0, 15).map((i) => (
                  <tr key={i.name}>
                    <td className="wrap-words">{i.name}</td>
                    <td className="num">{r2(i.qty)}</td>
                    <td className="num">{m(i.net)}</td>
                    <td className="num">{m(i.profit)}</td>
                  </tr>
                ))}
                {!topItems.length && (
                  <tr>
                    <td colSpan={4} className="muted">
                      No sales in this period
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        {byStore && <ShareCard title="Sales by shop" rows={byStore} m={m} />}
        <ShareCard title="Sales by category" rows={catRows} m={m} />
        <ShareCard title="Sales by payment type" rows={payRows} m={m} />
        <ShareCard title="Sales by employee" rows={empRows} m={m} />
      </div>
    </>
  )
}
function ShareCard({ title, rows, m }) {
  const max = Math.max(1, ...rows.map((r) => Math.abs(r.v)))
  const tot = rows.reduce((a, r) => a + r.v, 0) || 1
  return (
    <div className="card card-pad">
      <h4>{title}</h4>
      {rows.map((r) => (
        <div key={r.name} style={{ marginBottom: 12 }}>
          <div className="row small" style={{ marginBottom: 4 }}>
            <span className="grow">{r.name}</span>
            <span className="muted">{Math.round((r.v / tot) * 100)}%</span>
            <b className="tnum" style={{ minWidth: 92, textAlign: 'right' }}>
              {m(r.v)}
            </b>
          </div>
          <div className="minibar">
            <i style={{ width: (Math.max(0, r.v) / max) * 100 + '%' }} />
          </div>
        </div>
      ))}
      {!rows.length && <div className="muted">No data</div>}
    </div>
  )
}
function niceStep(raw) {
  const p = Math.pow(10, Math.floor(Math.log10(raw)))
  const n = raw / p
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p
}
// whole: the values are counts, so the scale goes up in whole numbers
function BarChart({ data, fmt, whole }) {
  const [hover, setHover] = useState(null)
  // one bar is in the Tab order; the arrow keys go from bar to bar (a tap shows a bar's amount too)
  const [at, setAt] = useState(null)
  // a tapped or keyboard-chosen bar keeps showing its amount after the pointer has gone
  const [pin, setPin] = useState(null)
  const show = hover ?? pin
  const cur = at != null && at < data.length ? at : data.length - 1
  const moveTo = (e, i) => {
    const n = Math.max(0, Math.min(data.length - 1, i))
    setAt(n)
    e.currentTarget.parentNode.querySelectorAll('[data-bar]')[n]?.focus()
  }
  // drawn at the width it really has, so the words on it keep their size on a phone
  const box = useRef(null)
  const [W, setW] = useState(900)
  useLayoutEffect(() => {
    const fit = () => setW(Math.max(240, Math.round(box.current.clientWidth)))
    fit()
    const o = new ResizeObserver(fit)
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  const H = 240,
    P = { l: 56, r: 8, t: 10, b: 26 }
  const hi = Math.max(0, ...data.map((d) => d.v)),
    lo = Math.min(0, ...data.map((d) => d.v))
  const step = whole ? Math.max(1, Math.round(niceStep(Math.max(1, hi - lo) / 4))) : niceStep(Math.max(1, hi - lo) / 4)
  const top = Math.max(step, Math.ceil(hi / step) * step),
    bot = Math.floor(lo / step) * step
  const iw = W - P.l - P.r,
    ih = H - P.t - P.b
  const bw = iw / data.length
  const barW = Math.max(2, Math.min(36, bw - 4))
  const y = (v) => P.t + ((top - v) / (top - bot)) * ih
  const ticks = []
  for (let t = bot; t <= top + step / 2; t += step) ticks.push(+t.toFixed(4))
  const dec = step < 1 ? 2 : step % 1 ? 1 : 0
  const label = (t) => (Math.abs(t) >= 1000 ? +(t / 1000).toFixed(2) + 'k' : t.toFixed(dec))
  const every = Math.ceil(data.length / Math.max(2, Math.min(12, Math.floor(iw / 48)))) // names under the bars, never touching
  return (
    <div ref={box} style={{ position: 'relative' }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        role="group"
        aria-label="Sales chart. Use the arrow keys to go from bar to bar."
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={P.l}
              x2={W - P.r}
              y1={y(t)}
              y2={y(t)}
              stroke={t === 0 ? 'var(--muted)' : 'var(--line)'}
              strokeWidth="1"
            />
            <text x={P.l - 8} y={y(t) + 4} textAnchor="end" fontSize="13" fill="var(--muted)">
              {label(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = P.l + i * bw + (bw - barW) / 2
          const neg = d.v < 0,
            y0 = y(0),
            h = Math.abs(y(d.v) - y0)
          const rr = Math.min(4, barW / 2, h)
          return (
            <g
              key={i}
              data-bar
              tabIndex={i === cur ? 0 : -1}
              role="img"
              aria-label={`${d.label}: ${fmt(d.v)}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => {
                setAt(i)
                setPin(i)
              }}
              onFocus={() => {
                setAt(i)
                setPin(i)
              }}
              onBlur={() => setPin(null)}
              onKeyDown={(e) => {
                const k = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: data.length - 1 }[e.key]
                if (k != null) {
                  e.preventDefault()
                  moveTo(e, k)
                }
              }}
            >
              <rect x={P.l + i * bw} y={P.t} width={bw} height={ih} fill="transparent" />
              {h > 0 && !neg && (
                <path
                  d={`M${x},${y0} V${y0 - h + rr} Q${x},${y0 - h} ${x + rr},${y0 - h} H${x + barW - rr} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + rr} V${y0} Z`}
                  fill={show === i ? 'var(--brand-700)' : 'var(--brand)'}
                />
              )}
              {h > 0 && neg && (
                <rect
                  x={x}
                  y={y0}
                  width={barW}
                  height={h}
                  rx={Math.min(2, rr)}
                  fill={show === i ? '#8e1c1c' : 'var(--danger)'}
                />
              )}
              {i % every === 0 && (
                <text x={P.l + i * bw + bw / 2} y={H - 8} textAnchor="middle" fontSize="13" fill="var(--muted)">
                  {d.short}
                </text>
              )}
            </g>
          )
        })}
      </svg>
      {show != null && data[show] && (
        <div
          className="chart-tip"
          style={{ left: `${((P.l + show * bw + bw / 2) / W) * 100}%`, top: `${(y(data[show].v) / H) * 100}%` }}
        >
          {data[show].label}
          <br />
          <b>{fmt(data[show].v)}</b>
        </div>
      )}
    </div>
  )
}
