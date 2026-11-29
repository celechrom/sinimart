import { useMemo, useState } from 'react'
import { Menu, BarChart3, ReceiptText, Clock, Package, Layers, Tag, Boxes, Users, UserCog, Settings, Download, Printer, Undo2, Search, ScanLine, ClipboardList, Truck, ShieldCheck, Timer, Store, ListOrdered, Percent, Megaphone, Tags, Factory, TrendingUp, CalendarClock, BookUser, ShieldAlert, Repeat, MessageCircle, CalendarRange, Snail, FileSpreadsheet, Gift, MonitorSmartphone, Rocket } from 'lucide-react'
import { money, r2, uid, fmtDT, fmtDate, fmtTime, addDays, toCsv, downloadFile, buildReceipt, waLink, openExternal } from './lib'
import { Modal, Field, ReceiptPaper, printNode, toast } from './ui'
import { receiptText } from './Payment'
import { summarizeShift, shiftText, DENOMS, stockForLine, VOUCHER, addVoucherTx, notify } from './extras'
import { printerReady, sendBytes, shiftBytes, printerCfg, printReceiptDirect } from './printer'
import { MonthlyReport, SlowMovers, AccountingExport } from './Insights'
import { VouchersPage } from './Vouchers'
import { GoLive, DevicesPage } from './Setup'
import { Items, Categories, Discounts, Inventory, Customers, Employees, SettingsPage } from './Manage'
import ReceiveStock from './Receive'
import { PurchaseOrders, Transfers } from './Purchasing'
import { Timecards } from './TimeClock'
import { Roles, Shops } from './Admin'
import { SalesByItem, DiscountsReport } from './Reports'
import { Promotions, Suppliers, BulkPricing, CreditAccounts, Expiry, AuditLog } from './RetailScreens'
import { LabelsPage } from './Labels'
import { can, storeName, ALL } from './model'
import { useStore, RequireStore } from './store'
import { loadCfg, nextDeviceNo } from './cloud'
import { CREDIT } from './Payment'
import { addCredit, logAudit } from './retail'

// [key, label, icon, permission]
const SECTIONS = [
  ['Reports', [['dashboard', 'Sales summary', BarChart3, 'bo.reports'], ['monthly', 'Monthly & yearly', CalendarRange, 'bo.reports'], ['salesbyitem', 'Sales by item', ListOrdered, 'bo.reports'], ['discountsreport', 'Discounts & promos', Percent, 'bo.reports'], ['receipts', 'Receipts', ReceiptText, 'bo.reports'], ['shift', 'Shifts', Clock, 'bo.reports'], ['audit', 'Void log', ShieldAlert, 'bo.reports'], ['accounting', 'Accounting export', FileSpreadsheet, 'bo.reports']]],
  ['Items', [['items', 'Item list', Package, 'bo.items'], ['categories', 'Categories', Layers, 'bo.items'], ['discounts', 'Discounts', Tag, 'bo.items'], ['promotions', 'Promotions', Megaphone, 'bo.promotions'], ['pricing', 'Bulk pricing', TrendingUp, 'bo.items'], ['labels', 'Price tags', Tags, 'bo.items']]],
  ['Inventory', [['receive', 'Receive stock', ScanLine, 'bo.approveStock'], ['purchase', 'Purchase orders', ClipboardList, 'bo.inventory'], ['transfers', 'Transfers', Truck, 'bo.inventory'], ['inventory', 'Stock & valuation', Boxes, 'bo.inventory'], ['expiry', 'Expiry dates', CalendarClock, 'bo.inventory'], ['slow', 'Slow-moving stock', Snail, 'bo.inventory'], ['suppliers', 'Suppliers', Factory, 'bo.inventory']]],
  ['People', [['customers', 'Customers', Users, 'bo.customers'], ['credit', 'Credit & prepaid', BookUser, 'bo.customers'], ['vouchers', 'Gift vouchers', Gift, 'bo.customers'], ['employees', 'Employees', UserCog, 'bo.employees'], ['roles', 'Roles & access', ShieldCheck, 'bo.employees'], ['timecards', 'Timecards', Timer, 'bo.employees']]],
  ['Settings', [['settings', 'Settings', Settings, 'bo.settings'], ['shops', 'Shops', Store, 'bo.settings'], ['devices', 'Devices', MonitorSmartphone, 'bo.settings'], ['golive', 'Go live', Rocket, 'bo.settings']]],
]
export const BO_SECTION_KEYS = SECTIONS.flatMap(([, l]) => l.map((x) => x[0]))

export default function BackOffice({ db, setDb, user, section, setSection, topRight, cloud }) {
  const [nav, setNav] = useState(false)
  const allowed = SECTIONS.map(([g, l]) => [g, l.filter((x) => can(db, user, x[3]))]).filter(([, l]) => l.length)
  const flat = allowed.flatMap(([, l]) => l)
  const cur = flat.find((x) => x[0] === section) || flat[0]
  const isManager = can(db, user, 'bo.approveStock')
  const props = { db, setDb, user, isManager, cloud }
  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const sec = cur?.[0]
  return (
    <>
      <div className="topbar">
        <button className="iconbtn show-sm" onClick={() => setNav(!nav)} aria-label="Menu"><Menu size={24} /></button>
        <div className="title">{cur?.[1] || 'Back Office'}</div>
        {topRight}
      </div>
      <div className="bo">
        <nav className={'bo-nav' + (nav ? ' open' : '')}>
          {allowed.map(([g, list]) => (
            <div key={g || 'x'}>
              {g && <div className="grp">{g}</div>}
              {list.map(([k, l, Ic]) => (
                <button key={k} className={sec === k ? 'on' : ''} onClick={() => { setSection(k); setNav(false) }}><Ic size={18} />{l}{k === 'receive' && pending > 0 && <span className="nav-count">{pending}</span>}{k === 'pricing' && (db.priceAlerts || []).length > 0 && <span className="nav-count">{db.priceAlerts.length}</span>}{k === 'labels' && (db.tagQueue || []).length > 0 && <span className="nav-count">{db.tagQueue.length}</span>}</button>
              ))}
            </div>
          ))}
        </nav>
        <main className="bo-main" onClick={() => nav && setNav(false)}>
          {!cur ? <div className="empty">Your role has no Back Office access</div> : (
            <>
              {sec === 'dashboard' && <Dashboard {...props} />}
              {sec === 'salesbyitem' && <SalesByItem {...props} />}
              {sec === 'discountsreport' && <DiscountsReport {...props} />}
              {sec === 'receipts' && <Receipts {...props} />}
              {sec === 'shift' && <Shifts {...props} />}
              {sec === 'items' && <Items {...props} />}
              {sec === 'categories' && <Categories {...props} />}
              {sec === 'discounts' && <Discounts {...props} />}
              {sec === 'inventory' && <Inventory {...props} />}
              {sec === 'receive' && <RequireStore db={db} label="receiving stock"><ReceiveStock {...props} /></RequireStore>}
              {sec === 'purchase' && <PurchaseOrders {...props} />}
              {sec === 'transfers' && <Transfers {...props} />}
              {sec === 'customers' && <Customers {...props} />}
              {sec === 'employees' && <Employees {...props} />}
              {sec === 'roles' && <Roles {...props} />}
              {sec === 'timecards' && <Timecards {...props} />}
              {sec === 'settings' && <SettingsPage {...props} />}
              {sec === 'promotions' && <Promotions {...props} />}
              {sec === 'pricing' && <BulkPricing {...props} />}
              {sec === 'labels' && <LabelsPage {...props} />}
              {sec === 'expiry' && <Expiry {...props} />}
              {sec === 'suppliers' && <Suppliers {...props} goPO={() => setSection('purchase')} />}
              {sec === 'credit' && <CreditAccounts {...props} />}
              {sec === 'audit' && <AuditLog {...props} />}
              {sec === 'shops' && <Shops {...props} />}
              {sec === 'monthly' && <MonthlyReport {...props} />}
              {sec === 'accounting' && <AccountingExport {...props} />}
              {sec === 'slow' && <SlowMovers {...props} />}
              {sec === 'vouchers' && <VouchersPage {...props} />}
              {sec === 'devices' && <DevicesPage {...props} />}
              {sec === 'golive' && <GoLive {...props} />}
            </>
          )}
        </main>
      </div>
    </>
  )
}

import { useRange, filterReceipts, Delta } from './reportkit'

// ---------------- Dashboard ----------------
function kpis(recs) {
  const sales = recs.filter((r) => r.type === 'sale')
  const refunds = recs.filter((r) => r.type === 'refund')
  const net = r2(recs.reduce((a, r) => a + r.subtotal - r.discountTotal, 0))
  const cost = r2(recs.reduce((a, r) => a + r.costTotal, 0))
  return {
    gross: r2(sales.reduce((a, r) => a + r.subtotal, 0)), refunds: r2(-refunds.reduce((a, r) => a + r.total, 0)),
    discounts: r2(recs.reduce((a, r) => a + r.discountTotal, 0)), net, profit: r2(net - cost), count: sales.length,
  }
}
function Dashboard({ db, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const range = useRange('7')
  const [emp, setEmp] = useState('all')
  const [metric, setMetric] = useState('net')
  const showProfit = can(db, user, 'bo.viewCost')
  const recs = filterReceipts(db, range, storeId, emp)
  const prevRecs = filterReceipts(db, { ...range, a: range.prevA, b: range.prevB }, storeId, emp)
  const k = kpis(recs), kp = kpis(prevRecs)
  const sales = recs.filter((r) => r.type === 'sale')
  const net = k.net
  const KP = [['gross', 'Gross sales'], ['refunds', 'Refunds'], ['discounts', 'Discounts'], ['net', 'Net sales'], ...(showProfit ? [['profit', 'Gross profit']] : [])].map(([key, l]) => [key, l, k[key], kp[key]])
  const byStore = storeId === ALL ? db.stores.map((st) => ({ name: st.name, v: r2(recs.filter((r) => r.storeId === st.id).reduce((a, r) => a + r.subtotal - r.discountTotal, 0)) })) : null

  // series
  const oneDay = range.b - range.a <= 86400000 + 1000
  const buckets = []
  if (oneDay) for (let h = 0; h < 24; h++) buckets.push({ label: String(h).padStart(2, '0') + ':00', short: String(h), a: range.a + h * 3600000, b: range.a + (h + 1) * 3600000 })
  else for (let t = range.a; t < range.b; t = addDays(t, 1).getTime()) buckets.push({ label: fmtDate(t), short: new Date(t).getDate() + '/' + (new Date(t).getMonth() + 1), a: t, b: addDays(t, 1).getTime() })
  const val = (r) => {
    const n = r.subtotal - r.discountTotal
    if (metric === 'gross') return r.type === 'sale' ? r.subtotal : 0
    if (metric === 'refunds') return r.type === 'refund' ? -r.total : 0
    if (metric === 'discounts') return r.discountTotal
    if (metric === 'profit') return n - r.costTotal
    return n
  }
  for (const bk of buckets) bk.v = r2(recs.filter((r) => r.date >= bk.a && r.date < bk.b).reduce((a, r) => a + val(r), 0))

  // breakdowns
  const byItem = {}, byCat = {}, byPay = {}, byEmp = {}
  const itemCat = Object.fromEntries(db.items.map((i) => [i.id, i.categoryId]))
  for (const r of recs) {
    const sign = r.type === 'refund' ? -1 : 1
    for (const l of r.lines) {
      const k = l.itemId || l.name
      byItem[k] ??= { name: l.name, qty: 0, net: 0, profit: 0 }
      const ln = sign * Math.abs(l.net ?? l.gross)
      byItem[k].qty = r2(byItem[k].qty + sign * Math.abs(l.qty)); byItem[k].net += ln; byItem[k].profit += ln - sign * Math.abs(l.cost * l.qty)
      const c = itemCat[l.itemId] || 'none'
      byCat[c] = (byCat[c] || 0) + ln
    }
    for (const p of r.payments) byPay[p.type] = (byPay[p.type] || 0) + p.amount
    byEmp[r.employeeId] = (byEmp[r.employeeId] || 0) + (r.subtotal - r.discountTotal)
  }
  const topItems = Object.values(byItem).sort((a, b) => b.net - a.net)
  const catRows = Object.entries(byCat).map(([id, v]) => ({ name: db.categories.find((c) => c.id === id)?.name || 'No category', v: r2(v) })).sort((a, b) => b.v - a.v)
  const payRows = Object.entries(byPay).map(([k, v]) => ({ name: k, v: r2(v) })).sort((a, b) => b.v - a.v)
  const empRows = Object.entries(byEmp).map(([id, v]) => ({ name: db.employees.find((e) => e.id === id)?.name || 'Unknown', v: r2(v) })).sort((a, b) => b.v - a.v)

  const exportCsv = () => {
    const rows = [[storeName(db, storeId) + ' — Date', 'Gross sales', 'Refunds', 'Discounts', 'Net sales', 'Cost', 'Gross profit', 'Receipts']]
    for (const bk of buckets) {
      const rr = recs.filter((r) => r.date >= bk.a && r.date < bk.b)
      const g = rr.filter((r) => r.type === 'sale').reduce((a, r) => a + r.subtotal, 0)
      const rf = -rr.filter((r) => r.type === 'refund').reduce((a, r) => a + r.total, 0)
      const d = rr.reduce((a, r) => a + r.discountTotal, 0)
      const n = rr.reduce((a, r) => a + r.subtotal - r.discountTotal, 0)
      const c = rr.reduce((a, r) => a + r.costTotal, 0)
      rows.push([bk.label, r2(g), r2(rf), r2(d), r2(n), r2(c), r2(n - c), rr.filter((r) => r.type === 'sale').length])
    }
    downloadFile(`sales-summary-${range.label}.csv`, toCsv(rows))
  }
  const exportItems = () => downloadFile(`sales-by-item-${range.label}.csv`, toCsv([['Item', 'Qty sold', 'Net sales', 'Gross profit'], ...topItems.map((i) => [i.name, i.qty, r2(i.net), r2(i.profit)])]))

  return (
    <>
      <div className="toolbar">
        {range.ui}
        <select className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>
          <option value="all">All employees</option>
          {db.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={exportCsv}><Download size={16} />Export</button>
      </div>
      <div className="card">
        <div className="kpis">
          {KP.map(([key, l, v, pv]) => <div key={key} className={'kpi' + (metric === key ? ' on' : '')} onClick={() => setMetric(key)}><div className="l">{l}</div><div className="v">{m(v)}</div><div className="small muted">{m(pv)} prev. <Delta now={v} prev={pv} /></div></div>)}
        </div>
        <div className="card-pad" style={{ borderTop: '1px solid var(--line)' }}>
          <div className="row" style={{ marginBottom: 8 }}>
            <h4 style={{ margin: 0, flex: 1 }}>{KP.find((x) => x[0] === metric)[1]} {oneDay ? 'by hour' : 'by day'}</h4>
            <span className="muted small">{sales.length} receipts · avg sale {m(sales.length ? net / sales.length : 0)}</span>
          </div>
          <BarChart data={buckets} fmt={m} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
        <div className="card">
          <div className="card-pad row" style={{ paddingBottom: 0 }}><h4 style={{ flex: 1, margin: 0 }}>Top items</h4><button className="btn sm ghost" onClick={exportItems}><Download size={14} />CSV</button></div>
          <div className="tbl-wrap" style={{ maxHeight: 360 }}>
            <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Net sales</th><th className="num">Profit</th></tr></thead>
              <tbody>{topItems.slice(0, 15).map((i) => <tr key={i.name}><td>{i.name}</td><td className="num">{r2(i.qty)}</td><td className="num">{m(i.net)}</td><td className="num">{m(i.profit)}</td></tr>)}
                {!topItems.length && <tr><td colSpan={4} className="muted">No sales in this period</td></tr>}</tbody></table>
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
          <div className="row small" style={{ marginBottom: 4 }}><span className="grow">{r.name}</span><span className="muted">{Math.round(r.v / tot * 100)}%</span><b className="tnum" style={{ minWidth: 92, textAlign: 'right' }}>{m(r.v)}</b></div>
          <div className="minibar"><i style={{ width: (Math.max(0, r.v) / max * 100) + '%' }} /></div>
        </div>
      ))}
      {!rows.length && <div className="muted">No data</div>}
    </div>
  )
}

function BarChart({ data, fmt }) {
  const [hover, setHover] = useState(null)
  const W = 900, H = 240, P = { l: 56, r: 8, t: 10, b: 26 }
  const max = Math.max(1, ...data.map((d) => d.v))
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); const n = max / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p })()
  const iw = W - P.l - P.r, ih = H - P.t - P.b
  const bw = iw / data.length
  const barW = Math.max(2, Math.min(36, bw - 4))
  const y = (v) => P.t + ih - (Math.max(0, v) / nice) * ih
  const ticks = [0, .25, .5, .75, 1].map((f) => f * nice)
  const every = Math.ceil(data.length / 12)
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Sales chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeWidth="1" />
            <text x={P.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{t >= 1000 ? (t / 1000) + 'k' : Math.round(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = P.l + i * bw + (bw - barW) / 2
          const h = Math.max(0, P.t + ih - y(d.v))
          const rr = Math.min(4, barW / 2, h)
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={P.l + i * bw} y={P.t} width={bw} height={ih} fill="transparent" />
              {h > 0 && <path d={`M${x},${P.t + ih} V${P.t + ih - h + rr} Q${x},${P.t + ih - h} ${x + rr},${P.t + ih - h} H${x + barW - rr} Q${x + barW},${P.t + ih - h} ${x + barW},${P.t + ih - h + rr} V${P.t + ih} Z`}
                fill={hover === i ? 'var(--brand-700)' : 'var(--brand)'} />}
              {i % every === 0 && <text x={P.l + i * bw + bw / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.short}</text>}
            </g>
          )
        })}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: `${((P.l + hover * bw + bw / 2) / W) * 100}%`, top: `${(y(data[hover].v) / H) * 100}%` }}>
          {data[hover].label}<br /><b>{fmt(data[hover].v)}</b>
        </div>
      )}
    </div>
  )
}

// ---------------- Receipts ----------------
export function Receipts({ db, setDb, user, posMode, onExchange }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const canRefund = can(db, user, posMode ? 'pos.refunds' : 'bo.reports') && can(db, user, 'pos.refunds')
  const seeAll = !posMode || can(db, user, 'pos.viewAllReceipts')
  const range = useRange('today')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [refunding, setRefunding] = useState(null)
  const [mode, setMode] = useState('refund') // refund | exchange
  const [waTo, setWaTo] = useState(null)
  const list = useMemo(() => filterReceipts(db, range, storeId).filter((r) => seeAll || r.employeeId === user.id)
    .filter((r) => !q || r.no.includes(q) || r.lines.some((l) => l.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.date - a.date), [db, range, storeId, q, seeAll, user.id])
  const selR = db.receipts.find((r) => r.id === sel)

  const exportCsv = () => downloadFile(`receipts-${range.label}.csv`, toCsv([
    ['Receipt', 'Date', 'Type', 'Employee', 'Customer', 'Gross', 'Discounts', 'Tax', 'Rounding', 'Total', 'Payment'],
    ...list.map((r) => [r.no, fmtDT(r.date), r.type, db.employees.find((e) => e.id === r.employeeId)?.name, db.customers.find((c) => c.id === r.customerId)?.name || '', r.subtotal, r.discountTotal, r2(r.taxAdded + r.taxIncluded), r.rounding, r.total, r.payments.map((p) => p.type).join('+')]),
  ]))

  const doRefund = (qtys) => {
    const orig = selR
    const lines = orig.lines.map((l, i) => ({ ...l, idx: i, rq: Math.min(qtys[i] || 0, l.qty - (l.refundedQty || 0)) })).filter((l) => l.rq > 0)
    if (!lines.length) return
    const rl = lines.map(({ idx: _i, rq, refundedQty: _r, ...l }) => { const f = rq / l.qty; return { ...l, qty: -rq, gross: -r2(l.gross * f), net: -r2(l.net * f), discountTotal: -r2(l.discountTotal * f) } })
    const sub = r2(rl.reduce((a, l) => a + l.gross, 0))
    const net = r2(rl.reduce((a, l) => a + l.net, 0))
    const share = orig.subtotal - orig.discountTotal ? net / (orig.subtotal - orig.discountTotal) : 0
    const taxAdded = r2(orig.taxAdded * share)
    const total = r2(net + taxAdded)
    const rec = buildReceipt({
      no: loadCfg()?.orgId ? nextDeviceNo('receipt') : s.nextReceiptNo, date: Date.now(), lines: rl, calc: { subtotal: sub, discountTotal: r2(sub - net), taxIncluded: r2(orig.taxIncluded * share), taxAdded, taxBreak: (orig.taxBreak || []).map((t) => ({ ...t, amount: r2(t.amount * share) })), total },
      customerId: orig.customerId, employeeId: user.id, payments: [{ type: orig.payments[0]?.type || 'Cash', amount: total }], type: 'refund', refundOf: orig.id, storeId: orig.storeId,
    })
    setDb((d) => {
      if (!loadCfg()?.orgId) d.settings.nextReceiptNo++
      const o = d.receipts.find((r) => r.id === orig.id)
      lines.forEach((l) => { const ol = o.lines[l.idx]; ol.refundedQty = r2((ol.refundedQty || 0) + l.rq) })
      o.refunded = o.lines.every((l) => (l.refundedQty || 0) >= l.qty)
      for (const l of lines) stockForLine(d, { ...l, qty: l.rq }, orig.storeId, { date: rec.date, note: '#' + rec.no, by: user.id, sign: 1, reason: 'Refund' })
      // refund of a voucher payment goes back on the voucher
      const vp = orig.payments.find((p) => p.voucherId)
      if (vp && rec.payments[0]?.type === VOUCHER) { rec.payments[0].voucherId = vp.voucherId; rec.payments[0].voucherCode = vp.voucherCode; addVoucherTx(d, { voucherId: vp.voucherId, amount: -total, receiptId: rec.id, receiptNo: rec.no, storeId: orig.storeId, employeeId: user.id }) }
      if (orig.customerId) { const c = d.customers.find((x) => x.id === orig.customerId); if (c) c.spent = r2(c.spent + total) }
      // refund of a credit (hutang) sale reduces what the customer owes
      if (orig.customerId && rec.payments[0]?.type === CREDIT) addCredit(d, { customerId: orig.customerId, type: 'charge', amount: total, receiptId: rec.id, receiptNo: rec.no, storeId: orig.storeId, employeeId: user.id, note: 'Refund' })
      logAudit(d, { type: 'refund', storeId: orig.storeId, employeeId: user.id, detail: `#${orig.no} → #${rec.no}`, amount: -total })
      d.receipts.push(rec)
      return d
    })
    setRefunding(null); setSel(rec.id); toast(`Refunded ${m(-total)}`)
    notify(db, 'refunds', `↩️ Refund ${m(-total)} at ${storeName(db, orig.storeId)} by ${user.name} (#${orig.no})`)
  }

  return (
    <>
      <div className="toolbar">
        {range.ui}
        <div className="row" style={{ position: 'relative' }}><Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} /><input className="input" style={{ paddingLeft: 32 }} placeholder="Receipt # or item" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={exportCsv}><Download size={16} />Export</button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Receipt</th><th>Date</th>{storeId === ALL && <th className="hide-sm">Shop</th>}<th className="hide-sm">Employee</th><th className="hide-sm">Customer</th><th>Type</th><th className="num">Total</th></tr></thead>
          <tbody>
            {list.slice(0, 300).map((r) => (
              <tr key={r.id} className="click" onClick={() => setSel(r.id)}>
                <td>#{r.no}</td><td>{fmtDT(r.date)}</td>{storeId === ALL && <td className="hide-sm">{storeName(db, r.storeId)}</td>}
                <td className="hide-sm">{db.employees.find((e) => e.id === r.employeeId)?.name}</td>
                <td className="hide-sm">{db.customers.find((c) => c.id === r.customerId)?.name || '—'}</td>
                <td>{r.type === 'refund' ? <span className="badge red">Refund</span> : r.refunded ? <span className="badge gray">Refunded</span> : <span className="badge green">Sale</span>}</td>
                <td className="num">{m(r.total)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={6} className="muted">No receipts in this period</td></tr>}
          </tbody>
        </table>
      </div>
      {selR && !refunding && (
        <Modal title={`Receipt #${selR.no}`} onClose={() => { setSel(null); setWaTo(null) }} footer={<>
          {selR.type === 'sale' && !selR.refunded && canRefund && <button className="btn danger" onClick={() => { setMode('refund'); setRefunding(selR.lines.map(() => 0)) }}><Undo2 size={16} />REFUND</button>}
          {posMode && onExchange && selR.type === 'sale' && !selR.refunded && canRefund && selR.storeId === storeId && <button className="btn" onClick={() => { setMode('exchange'); setRefunding(selR.lines.map(() => 0)) }}><Repeat size={16} />EXCHANGE</button>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={() => setWaTo(db.customers.find((c) => c.id === selR.customerId)?.phone || '')}><MessageCircle size={16} />WhatsApp</button>
          <button className="btn primary" onClick={() => printReceiptDirect(selR, db)}><Printer size={16} />PRINT</button></>}>
          <div style={{ background: 'var(--bg)', padding: 12, borderRadius: 8 }}><ReceiptPaper receipt={selR} db={db} /></div>
          {!canRefund && selR.type === 'sale' && <div className="muted small" style={{ marginTop: 10 }}>Your role can't give refunds.</div>}
          {waTo != null && <div className="row" style={{ marginTop: 12 }}><input className="input grow" autoFocus type="tel" placeholder="Customer's phone number" value={waTo} onChange={(e) => setWaTo(e.target.value)} /><button className="btn primary" disabled={!waTo.replace(/\D/g, '')} onClick={() => { openExternal(waLink(waTo, receiptText(selR, db))); setWaTo(null) }}><MessageCircle size={16} />Send</button></div>}
        </Modal>
      )}
      {selR && refunding && (
        <Modal title={`${mode === 'exchange' ? 'Exchange' : 'Refund'} #${selR.no}`} onClose={() => setRefunding(null)} footer={mode === 'exchange'
          ? <button className="btn primary" disabled={!refunding.some((x) => x > 0)} onClick={() => { onExchange(selR, refunding); setRefunding(null); setSel(null) }}><Repeat size={16} />CONTINUE TO SALE</button>
          : <button className="btn primary" disabled={!refunding.some((x) => x > 0)} onClick={() => doRefund(refunding)}>REFUND</button>}>
          <div className="row" style={{ marginBottom: 8 }}><span className="grow muted small">{mode === 'exchange' ? 'Choose what the customer is bringing back. Then scan the new items — the customer pays or gets back only the difference.' : 'Select quantities to refund. Stock is returned automatically.'}</span>
            <button className="btn sm" onClick={() => setRefunding(selR.lines.map((l) => r2(l.qty - (l.refundedQty || 0))))}>All</button></div>
          {selR.lines.map((l, i) => {
            const left = l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0))
            return (
              <div key={i} className="split-row">
                <div style={{ flex: 1 }}>{l.name}<div className="small muted">{m(l.price)} · {left} refundable</div></div>
                <input className="input" style={{ width: 90 }} type="number" min="0" max={left} step="any" disabled={left <= 0} value={refunding[i]} onChange={(e) => { const v = [...refunding]; v[i] = Math.max(0, Math.min(left, Number(e.target.value) || 0)); setRefunding(v) }} />
              </div>
            )
          })}
        </Modal>
      )}
    </>
  )
}

// ---------------- Shifts / cash management ----------------
// printed shift slip (X report while open, Z report when closed)
export async function printShift(db, sh) {
  if (printerReady()) { try { await sendBytes(shiftBytes(db, sh, printerCfg().width)); return } catch (e) { toast('Printer: ' + (e.message || e) + ' — using normal print') } }
  printNode(<ShiftSlip db={db} sh={sh} />)
}
function ShiftSlip({ db, sh }) {
  const s = db.settings, m = (n) => money(n, s), x = summarizeShift(db, sh)
  const R = ({ l, v, b }) => <div className="r" style={{ fontWeight: b ? 700 : 400 }}><span>{l}</span><span>{v}</span></div>
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  return <>
    <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>{s.storeName}</div>
    <div className="c">{storeName(db, sh.storeId)}</div>
    <div className="c" style={{ fontWeight: 700, marginTop: 6 }}>{sh.closedAt ? 'SHIFT CLOSED (Z)' : 'SHIFT REPORT (X)'}</div>
    <hr /><div>Opened {fmtDT(sh.openedAt)} · {emp(sh.openedBy)}</div>{sh.closedAt && <div>Closed {fmtDT(sh.closedAt)} · {emp(sh.closedBy)}</div>}<hr />
    <R l="Starting cash" v={m(sh.startCash)} /><R l="Cash payments" v={m(x.cashSales)} /><R l="Cash refunds" v={'-' + m(x.cashRefunds)} /><R l="Paid in" v={m(x.payIn)} /><R l="Paid out" v={'-' + m(x.payOut)} />
    <R l="Expected cash" v={m(x.expected)} b />
    {sh.closedAt && <><R l="Counted cash" v={m(sh.actualCash)} /><R l="Difference" v={m(r2(sh.actualCash - x.expected))} b /></>}
    {sh.counts && <><hr />{DENOMS.filter((d) => sh.counts[d]).map((d) => <R key={d} l={`RM${d >= 1 ? d : d.toFixed(2)} x ${sh.counts[d]}`} v={m(d * sh.counts[d])} />)}</>}
    <hr /><R l="Gross sales" v={m(x.gross)} /><R l="Returns" v={'-' + m(x.returns)} /><R l="Discounts" v={'-' + m(x.disc)} /><R l="Net sales" v={m(x.net)} b /><R l="Receipts" v={x.count} />
    <hr />{Object.entries(x.byPay).map(([k, v]) => <R key={k} l={k} v={m(v)} />)}
    {sh.moves.length > 0 && <><hr />{sh.moves.map((mv) => <R key={mv.id} l={`${fmtTime(mv.at)} ${mv.kind === 'in' ? 'In' : 'Out'} ${mv.note || ''}`} v={(mv.kind === 'in' ? '' : '-') + m(mv.amount)} />)}</>}
    <hr /><div className="c">Printed {fmtDT(Date.now())}</div>
  </>
}
export function Shifts({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const one = storeId && storeId !== ALL
  const cur = one ? db.shifts.find((x) => !x.closedAt && x.storeId === storeId) : null
  const openElsewhere = !one ? db.shifts.filter((x) => !x.closedAt) : []
  const [start, setStart] = useState('')
  const [mv, setMv] = useState(null)
  const [closing, setClosing] = useState(null)
  const [view, setView] = useState(null)
  const summarize = (sh) => summarizeShift(db, sh)

  const ShiftReport = ({ sh }) => {
    const x = summarize(sh)
    const Row = ({ l, v, b }) => <div className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)', fontWeight: b ? 700 : 400 }}><span className="grow">{l}</span><span className="tnum">{v}</span></div>
    return (
      <>
        <div className="muted small" style={{ marginBottom: 10 }}>Opened {fmtDT(sh.openedAt)} by {db.employees.find((e) => e.id === sh.openedBy)?.name}{sh.closedAt ? ` · closed ${fmtDT(sh.closedAt)}` : ''}</div>
        <h4>Cash drawer</h4>
        <Row l="Starting cash" v={m(sh.startCash)} /><Row l="Cash payments" v={m(x.cashSales)} /><Row l="Cash refunds" v={'-' + m(x.cashRefunds)} />
        <Row l="Paid in" v={m(x.payIn)} /><Row l="Paid out" v={'-' + m(x.payOut)} /><Row l="Expected cash amount" v={m(x.expected)} b />
        {sh.closedAt && <><Row l="Actual cash amount" v={m(sh.actualCash)} /><Row l="Difference" v={m(r2(sh.actualCash - x.expected))} b /></>}
        {sh.counts && <div className="small muted" style={{ padding: '6px 0' }}>Counted: {DENOMS.filter((d) => sh.counts[d]).map((d) => `RM${d >= 1 ? d : d.toFixed(2)}×${sh.counts[d]}`).join(' · ')}</div>}
        <h4 style={{ marginTop: 18 }}>Sales summary</h4>
        <Row l="Gross sales" v={m(x.gross)} />{x.returns > 0 && <Row l="Returns & exchanges" v={'-' + m(x.returns)} />}<Row l="Discounts" v={m(x.disc)} /><Row l="Net sales" v={m(x.net)} b /><Row l="Taxes" v={m(x.tax)} /><Row l="Receipts" v={x.count} />
        {Object.entries(x.byPay).map(([k, v]) => <Row key={k} l={k} v={m(v)} />)}
        <button className="btn" style={{ marginTop: 12 }} onClick={() => printShift(db, sh)}><Printer size={16} />Print {sh.closedAt ? 'shift slip' : 'X report'}</button>
      </>
    )
  }
  const closeNow = () => {
    const counts = closing.counts && Object.values(closing.counts).some((v) => Number(v) > 0) ? Object.fromEntries(Object.entries(closing.counts).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])) : null
    let closed
    const actual = closing.actual === '' ? countTotal(closing.counts) : Number(closing.actual) || 0
    setDb((d) => { const x = d.shifts.find((y) => y.id === cur.id); x.closedAt = Date.now(); x.actualCash = r2(actual); x.closedBy = user.id; if (counts) x.counts = counts; closed = JSON.parse(JSON.stringify(x)); return d })
    setClosing(null); toast('Shift closed')
    if (closed) {
      const after = { ...db, shifts: db.shifts.map((x) => (x.id === closed.id ? closed : x)) }
      printShift(after, closed)
      notify(after, 'shift', '🧾 ' + shiftText(after, closed))
    }
  }
  const countTotal = (c) => r2(DENOMS.reduce((a, d) => a + d * (Number(c?.[d]) || 0), 0))

  return (
    <>
      {!one ? (
        <div className="card card-pad" style={{ maxWidth: 620 }}>
          <h4>Open shifts</h4>
          {openElsewhere.map((x) => <div key={x.id} className="list-item" onClick={() => setView(x)}><span className="grow">{storeName(db, x.storeId)}</span><span className="muted small">since {fmtDT(x.openedAt)}</span><b>{m(summarize(x).expected)}</b></div>)}
          {!openElsewhere.length && <div className="muted">No shift is open in any shop.</div>}
          <div className="muted small" style={{ marginTop: 10 }}>Choose one shop at the top to open, close or move cash.</div>
        </div>
      ) : !cur ? (
        <div className="card card-pad" style={{ maxWidth: 520 }}>
          <h4>Open shift</h4>
          <Field label={`Starting cash in drawer (${s.currency})`}><input className="input" type="number" step="0.01" value={start} onChange={(e) => setStart(e.target.value)} placeholder="0.00" /></Field>
          <button className="btn primary block" onClick={() => {
            setDb((d) => { d.shifts.push({ id: uid('sh_'), storeId, openedAt: Date.now(), openedBy: user.id, startCash: r2(Number(start) || 0), moves: [] }); return d })
            setStart(''); toast('Shift opened')
          }}>OPEN SHIFT</button>
        </div>
      ) : (
        <div className="card card-pad" style={{ maxWidth: 620 }}>
          <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            <h4 className="grow" style={{ margin: 0 }}>Current shift</h4>
            <button className="btn" onClick={() => setMv({ kind: 'in', amount: '', note: '' })}>Pay in</button>
            <button className="btn" onClick={() => setMv({ kind: 'out', amount: '', note: '' })}>Pay out</button>
            <button className="btn primary" onClick={() => setClosing({ actual: '', counts: {} })}>CLOSE SHIFT</button>
          </div>
          <ShiftReport sh={cur} />
          {cur.moves.length > 0 && <><h4 style={{ marginTop: 18 }}>Cash movements</h4>{cur.moves.map((x) => <div key={x.id} className="row small" style={{ padding: '6px 0' }}><span>{fmtTime(x.at)}</span><span className="grow">{x.kind === 'in' ? 'Pay in' : 'Pay out'} · {x.note}</span><b>{m(x.amount)}</b></div>)}</>}
        </div>
      )}
      <h2 style={{ marginTop: 24, fontSize: 17 }}>Shift history</h2>
      <div className="card tbl-wrap">
        <table className="tbl"><thead><tr>{!one && <th>Shop</th>}<th>Opened</th><th>Closed</th><th className="num">Expected</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead>
          <tbody>{[...db.shifts].filter((x) => x.closedAt && (!one || x.storeId === storeId)).reverse().map((x) => { const e = summarize(x).expected; return (
            <tr key={x.id} className="click" onClick={() => setView(x)}>{!one && <td>{storeName(db, x.storeId)}</td>}<td>{fmtDT(x.openedAt)}</td><td>{fmtDT(x.closedAt)}</td><td className="num">{m(e)}</td><td className="num">{m(x.actualCash)}</td><td className="num" style={{ color: Math.abs(x.actualCash - e) > 0.009 ? 'var(--danger)' : undefined }}>{m(r2(x.actualCash - e))}</td></tr>) })}
            {!db.shifts.some((x) => x.closedAt) && <tr><td colSpan={5} className="muted">No closed shifts yet</td></tr>}</tbody></table>
      </div>
      {mv && (
        <Modal title={mv.kind === 'in' ? 'Pay in' : 'Pay out'} onClose={() => setMv(null)} footer={<button className="btn primary" disabled={!(Number(mv.amount) > 0)} onClick={() => {
          setDb((d) => { d.shifts.find((x) => x.id === cur.id).moves.push({ id: uid(), kind: mv.kind, amount: r2(Number(mv.amount)), note: mv.note, at: Date.now(), by: user.id }); return d }); setMv(null)
        }}>SAVE</button>}>
          <Field label="Amount"><input autoFocus className="input" type="number" step="0.01" value={mv.amount} onChange={(e) => setMv({ ...mv, amount: e.target.value })} /></Field>
          <Field label="Comment"><input className="input" value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} placeholder="e.g. Supplier payment" /></Field>
        </Modal>
      )}
      {closing && (() => {
        const exp = summarize(cur).expected
        const fromCount = countTotal(closing.counts)
        const actual = closing.actual === '' ? fromCount : Number(closing.actual) || 0
        return (
          <Modal title="Close shift" onClose={() => setClosing(null)} footer={<button className="btn primary" onClick={() => closeNow()}>CLOSE SHIFT & PRINT</button>}>
            <Field label="Count the cash in the drawer, note by note">
              <div className="denoms">{DENOMS.map((d) => (
                <label key={d}><span>RM{d >= 1 ? d : d.toFixed(2)}</span>
                  <input className="input" type="number" inputMode="numeric" min="0" value={closing.counts[d] ?? ''} onChange={(e) => setClosing({ ...closing, actual: '', counts: { ...closing.counts, [d]: e.target.value } })} />
                  <b className="tnum small">{(Number(closing.counts[d]) || 0) ? m(d * Number(closing.counts[d])) : ''}</b></label>))}</div>
            </Field>
            <div className="grid2">
              <Field label="Expected cash"><div className="tnum" style={{ fontSize: 18 }}>{m(exp)}</div></Field>
              <Field label="Actual cash counted"><input className="input" type="number" step="0.01" value={closing.actual === '' ? (fromCount ? String(fromCount) : '') : closing.actual} placeholder="0.00" onChange={(e) => setClosing({ ...closing, actual: e.target.value })} /></Field>
            </div>
            <div className="muted">Difference: <b style={{ color: Math.abs(actual - exp) > 0.009 ? 'var(--danger)' : 'var(--ok)' }}>{m(r2(actual - exp))}</b></div>
          </Modal>
        )
      })()}
      {view && <Modal title="Shift report" onClose={() => setView(null)}><ShiftReport sh={view} /></Modal>}
    </>
  )
}
