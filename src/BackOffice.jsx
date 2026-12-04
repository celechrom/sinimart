import { useMemo, useState } from 'react'
import { Camera, Menu, BarChart3, ReceiptText, Clock, Package, Layers, Tag, Boxes, Users, UserCog, Settings, Download, Printer, Undo2, Search, ScanLine, ClipboardList, Truck, ShieldCheck, Timer, Store, ListOrdered, Percent, Megaphone, Tags, Factory, TrendingUp, CalendarClock, BookUser, ShieldAlert, Repeat, MessageCircle, CalendarRange, Snail, FileSpreadsheet, Gift, MonitorSmartphone, Rocket, Sparkles, Sunrise, ListChecks, Wallet, Scale, Image as ImageIcon, ChevronDown, ChevronRight } from 'lucide-react'
import { cashOk, clip } from './valid'
import { money, r2, uid, fmtDT, fmtDate, fmtTime, addDays, toCsv, downloadFile, buildReceipt, waLink, openExternal, takeReceiptNo } from './lib'
import { Modal, Field, printNode, toast, askConfirm } from './ui'
import { ReceiptView } from './TicketLog'
import { receiptText } from './Payment'
import { summarizeShift, shiftText, DENOMS, stockForLine, addVoucherTx, notify } from './extras'
import { printerReady, sendBytes, shiftBytes, printerCfg, printReceiptDirect } from './printer'
import { MonthlyReport, SlowMovers, AccountingExport } from './Insights'
import { VouchersPage } from './Vouchers'
import { GoLive, DevicesPage } from './Setup'
import { AiHome, AskAi, MorningReport, ItemCheckup, ShiftCashAi } from './AiAssistant'
import { AiReorder, AiPromo, MonthEnd, StatementCheck, ShelfCheck, ExpiryPhoto, HelpBox, PhotoMatch } from './AiTools'
import { Expenses, ProfitLoss } from './Expenses'
import { Posters } from './Posters'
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
import { planRefund, refundableLeft, pointsForRefund, applyRefundPoints, addRefunded, returnCredit } from './refunds'

// [key, label, icon, permission]
const SECTIONS = [
  ['Reports', [['dashboard', 'Sales summary', BarChart3, 'bo.reports'], ['monthly', 'Monthly & yearly', CalendarRange, 'bo.reports'], ['salesbyitem', 'Sales by item', ListOrdered, 'bo.reports'], ['discountsreport', 'Discounts & promos', Percent, 'bo.reports'], ['receipts', 'Receipts', ReceiptText, 'bo.reports'], ['shift', 'Shifts', Clock, 'bo.reports'], ['audit', 'Void log', ShieldAlert, 'bo.reports'], ['expenses', 'Expenses', Wallet, 'bo.expenses'], ['pl', 'Profit & loss', Scale, 'bo.expenses'], ['accounting', 'Accounting export', FileSpreadsheet, 'bo.reports'], ['monthend', 'Month-end pack (AI)', Sparkles, 'bo.reports']]],
  ['AI assistant', [['ai', 'What AI can do', Sparkles, 'bo.ai'], ['ask', 'Ask AI', MessageCircle, 'bo.ai'], ['morning', 'Morning report', Sunrise, 'bo.ai'], ['checkup', 'Item check-up', ListChecks, 'bo.items'], ['help', 'Help box', MessageCircle, 'bo.ai']]],
  ['Items', [['items', 'Item list', Package, 'bo.items'], ['categories', 'Categories', Layers, 'bo.items'], ['discounts', 'Discounts', Tag, 'bo.items'], ['promotions', 'Promotions', Megaphone, 'bo.promotions'], ['pricing', 'Bulk pricing', TrendingUp, 'bo.items'], ['labels', 'Price tags', Tags, 'bo.items'], ['posters', 'Posters', ImageIcon, 'bo.promotions'], ['promoai', 'Promotion ideas (AI)', Sparkles, 'bo.promotions'], ['photomatch', 'Item pictures (AI)', Camera, 'bo.items']]],
  ['Inventory', [['receive', 'Receive stock', ScanLine, 'bo.approveStock'], ['purchase', 'Purchase orders', ClipboardList, 'bo.inventory'], ['transfers', 'Transfers', Truck, 'bo.inventory'], ['inventory', 'Stock & valuation', Boxes, 'bo.inventory'], ['expiry', 'Expiry dates', CalendarClock, 'bo.inventory'], ['slow', 'Slow-moving stock', Snail, 'bo.inventory'], ['suppliers', 'Suppliers', Factory, 'bo.inventory'], ['reorder', 'AI reorder', Sparkles, 'bo.inventory'], ['statement', 'Statement check (AI)', Sparkles, 'bo.inventory'], ['shelf', 'Shelf check (AI)', Camera, 'bo.inventory'], ['expiryphoto', 'Expiry from photo (AI)', Camera, 'bo.inventory']]],
  ['People', [['customers', 'Customers', Users, 'bo.customers'], ['credit', 'Credit & prepaid', BookUser, 'bo.customers'], ['vouchers', 'Gift vouchers', Gift, 'bo.customers'], ['employees', 'Employees', UserCog, 'bo.employees'], ['roles', 'Roles & access', ShieldCheck, 'bo.employees'], ['timecards', 'Timecards', Timer, 'bo.employees']]],
  ['Settings', [['settings', 'Settings', Settings, 'bo.settings'], ['shops', 'Shops', Store, 'bo.settings'], ['devices', 'Devices', MonitorSmartphone, 'bo.settings'], ['golive', 'Go live', Rocket, 'bo.settings']]],
]
export const BO_SECTION_KEYS = SECTIONS.flatMap(([, l]) => l.map((x) => x[0]))

export default function BackOffice({ db, setDb, user, section, setSection, topRight, subBar, cloud }) {
  const [nav, setNav] = useState(false)
  const allowed = SECTIONS.map(([g, l]) => [g, l.filter((x) => can(db, user, x[3]))]).filter(([, l]) => l.length)
  const flat = allowed.flatMap(([, l]) => l)
  const cur = flat.find((x) => x[0] === section) || flat[0]
  const isManager = can(db, user, 'bo.approveStock')
  const props = { db, setDb, user, isManager, cloud }
  // D9: menu groups fold away; the group of the open page always stays open
  const [closed, setClosed] = useState(() => { try { return JSON.parse(localStorage.getItem('sinimart-bo-groups') || '[]') } catch { return [] } })
  const shut = (g, list) => closed.includes(g) && !list.some((x) => x[0] === cur?.[0])
  const toggleGrp = (g) => { const n = closed.includes(g) ? closed.filter((x) => x !== g) : [...closed, g]; setClosed(n); try { localStorage.setItem('sinimart-bo-groups', JSON.stringify(n)) } catch { /* */ } }
  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const sec = cur?.[0]
  return (
    <>
      <div className="topbar bo-top">
        <button className="iconbtn show-sm" onClick={() => setNav(!nav)} aria-label="Menu"><Menu size={24} /></button>
        <div className="title">{cur?.[1] || 'Back Office'}</div>
        {topRight}
      </div>
      {subBar}
      <div className="bo">
        <nav className={'bo-nav' + (nav ? ' open' : '')}>
          {allowed.map(([g, list]) => (
            <div key={g || 'x'}>
              {g && <div role="button" tabIndex={0} className="grp grp-btn" aria-expanded={!shut(g, list)} onClick={() => toggleGrp(g)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleGrp(g) } }}>{shut(g, list) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}{g}</div>}
              {!shut(g, list) && list.map(([k, l, Ic]) => (
                <button key={k} className={sec === k ? 'on' : ''} onClick={() => { setSection(k); setNav(false) }}><Ic size={18} />{l}{k === 'receive' && pending > 0 && <span className="nav-count">{pending}</span>}{k === 'pricing' && (db.priceAlerts || []).length > 0 && <span className="nav-count">{db.priceAlerts.length}</span>}{k === 'labels' && (db.tagQueue || []).length > 0 && <span className="nav-count">{db.tagQueue.length}</span>}</button>
              ))}
            </div>
          ))}
          <div className="muted small" style={{ padding: '14px 12px' }}>Build: {versionText()}</div>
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
              {sec === 'ai' && <AiHome {...props} go={setSection} />}
              {sec === 'ask' && <AskAi {...props} />}
              {sec === 'morning' && <MorningReport {...props} go={setSection} />}
              {sec === 'checkup' && <ItemCheckup {...props} go={setSection} />}
              {sec === 'expenses' && <Expenses {...props} />}
              {sec === 'pl' && <ProfitLoss {...props} />}
              {sec === 'posters' && <Posters {...props} />}
              {sec === 'reorder' && <AiReorder {...props} go={setSection} />}
              {sec === 'promoai' && <AiPromo {...props} go={setSection} />}
              {sec === 'monthend' && <MonthEnd {...props} />}
              {sec === 'statement' && <StatementCheck {...props} />}
              {sec === 'shelf' && <ShelfCheck {...props} />}
              {sec === 'expiryphoto' && <ExpiryPhoto {...props} />}
              {sec === 'photomatch' && <PhotoMatch {...props} />}
              {sec === 'help' && <HelpBox {...props} />}
            </>
          )}
        </main>
      </div>
    </>
  )
}

import { useRange, filterReceipts, Delta } from './reportkit'
import { versionText } from './channel'
import { bigMoneyOk, isManagerUser, askManagerPin, askReason } from './ManagerPin'

const minus = (m, v) => (v ? '-' + m(v) : m(0))
const signed = (m, v) => (v > 0.004 ? '+' + m(v) : m(v))

// ---------------- Dashboard ----------------
function kpis(recs) {
  // one definition everywhere (same as the shift report): gross = items sold, returns = items given back
  // (refund receipts + return lines in exchanges / no-receipt returns), all before cash rounding
  const sales = recs.filter((r) => r.type === 'sale')
  const gross = r2(sales.reduce((a, r) => a + r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0), 0))
  const refunds = r2(-recs.reduce((a, r) => a + (r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0)), 0))
  const net = r2(recs.reduce((a, r) => a + r.subtotal - r.discountTotal, 0))
  const cost = r2(recs.reduce((a, r) => a + r.costTotal, 0))
  const rounding = r2(recs.reduce((a, r) => a + (Number(r.rounding) || 0), 0))
  const saleNet = r2(sales.reduce((a, r) => a + Math.max(0, r.subtotal - r.discountTotal), 0))
  return { gross, refunds, discounts: r2(recs.reduce((a, r) => a + r.discountTotal, 0)), net, profit: r2(net - cost), count: sales.length, rounding, avg: sales.length ? r2(saleNet / sales.length) : 0 }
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
  const KP = [['gross', 'Gross sales'], ['refunds', 'Returns & refunds'], ['discounts', 'Discounts'], ['net', 'Net sales'], ...(showProfit ? [['profit', 'Gross profit']] : [])].map(([key, l]) => [key, l, k[key], kp[key]])
  const byStore = storeId === ALL ? db.stores.map((st) => ({ name: st.name, v: r2(recs.filter((r) => r.storeId === st.id).reduce((a, r) => a + r.subtotal - r.discountTotal, 0)) })) : null

  // series
  const oneDay = range.b - range.a <= 86400000 + 1000
  const buckets = []
  if (oneDay) for (let h = 0; h < 24; h++) buckets.push({ label: String(h).padStart(2, '0') + ':00', short: String(h), a: range.a + h * 3600000, b: range.a + (h + 1) * 3600000 })
  else for (let t = range.a; t < range.b; t = addDays(t, 1).getTime()) buckets.push({ label: fmtDate(t), short: new Date(t).getDate() + '/' + (new Date(t).getMonth() + 1), a: t, b: addDays(t, 1).getTime() })
  const val = (r) => {
    const n = r.subtotal - r.discountTotal
    if (metric === 'gross') return r.type === 'sale' ? r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0) : 0
    if (metric === 'refunds') return -(r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0))
    if (metric === 'discounts') return r.discountTotal
    if (metric === 'profit') return n - r.costTotal
    return n
  }
  for (const bk of buckets) bk.v = r2(recs.filter((r) => r.date >= bk.a && r.date < bk.b).reduce((a, r) => a + val(r), 0))

  // breakdowns
  const byItem = {}, byCat = {}, byPay = {}, byEmp = {}
  const itemCat = Object.fromEntries(db.items.map((i) => [i.id, i.categoryId]))
  for (const r of recs) {
    for (const l of r.lines) {
      const k = l.itemId || l.name
      byItem[k] ??= { name: l.name, qty: 0, net: 0, profit: 0 }
      const ln = l.net ?? l.gross
      byItem[k].qty = r2(byItem[k].qty + l.qty * (l.unitQty || 1)); byItem[k].net += ln; byItem[k].profit += ln - (l.cost || 0) * l.qty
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
      const kk = kpis(rr), g = kk.gross, rf = kk.refunds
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
        <select aria-label="Employee" className="input" value={emp} onChange={(e) => setEmp(e.target.value)}>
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
          <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap', rowGap: 2 }}>
            <h4 style={{ margin: 0, flex: '1 1 180px' }}>{KP.find((x) => x[0] === metric)[1]} {oneDay ? 'by hour' : 'by day'}</h4>
            <span className="muted small">{sales.length} receipt{sales.length === 1 ? '' : 's'} · avg sale {m(k.avg)}{Math.abs(k.rounding) > 0.004 ? ` · cash rounding ${signed(m, k.rounding)}` : ''}</span>
          </div>
          <BarChart data={buckets} fmt={m} />
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
        <div className="card top-items-card">
          <div className="card-pad row" style={{ paddingBottom: 0 }}><h4 style={{ flex: 1, margin: 0 }}>Top items</h4><button className="btn sm ghost" onClick={exportItems}><Download size={14} />CSV</button></div>
          <div className="tbl-wrap" style={{ maxHeight: 360 }} tabIndex={0} role="region" aria-label="Top items">
            <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Net sales</th><th className="num">Profit</th></tr></thead>
              <tbody>{topItems.slice(0, 15).map((i) => <tr key={i.name}><td className="wrap-words">{i.name}</td><td className="num">{r2(i.qty)}</td><td className="num">{m(i.net)}</td><td className="num">{m(i.profit)}</td></tr>)}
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

function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw))); const n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p }
function BarChart({ data, fmt }) {
  const [hover, setHover] = useState(null)
  const W = 900, H = 240, P = { l: 56, r: 8, t: 10, b: 26 }
  const hi = Math.max(0, ...data.map((d) => d.v)), lo = Math.min(0, ...data.map((d) => d.v))
  const step = niceStep(Math.max(1, hi - lo) / 4)
  const top = Math.max(step, Math.ceil(hi / step) * step), bot = Math.floor(lo / step) * step
  const iw = W - P.l - P.r, ih = H - P.t - P.b
  const bw = iw / data.length
  const barW = Math.max(2, Math.min(36, bw - 4))
  const y = (v) => P.t + ((top - v) / (top - bot)) * ih
  const ticks = []; for (let t = bot; t <= top + step / 2; t += step) ticks.push(+t.toFixed(4))
  const dec = step < 1 ? 2 : step % 1 ? 1 : 0
  const label = (t) => (Math.abs(t) >= 1000 ? +(t / 1000).toFixed(2) + 'k' : t.toFixed(dec))
  const every = Math.ceil(data.length / 12)
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Sales chart">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={P.l} x2={W - P.r} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--muted)' : 'var(--line)'} strokeWidth="1" />
            <text x={P.l - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{label(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = P.l + i * bw + (bw - barW) / 2
          const neg = d.v < 0, y0 = y(0), h = Math.abs(y(d.v) - y0)
          const rr = Math.min(4, barW / 2, h)
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={P.l + i * bw} y={P.t} width={bw} height={ih} fill="transparent" />
              {h > 0 && !neg && <path d={`M${x},${y0} V${y0 - h + rr} Q${x},${y0 - h} ${x + rr},${y0 - h} H${x + barW - rr} Q${x + barW},${y0 - h} ${x + barW},${y0 - h + rr} V${y0} Z`}
                fill={hover === i ? 'var(--brand-700)' : 'var(--brand)'} />}
              {h > 0 && neg && <rect x={x} y={y0} width={barW} height={h} rx={Math.min(2, rr)} fill={hover === i ? '#8e1c1c' : 'var(--danger)'} />}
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
export function Receipts({ db, setDb, user, posMode, onExchange, training }) {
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
  const [split, setSplit] = useState(null) // cashier's changes to where the refund goes
  const list = useMemo(() => filterReceipts(db, range, storeId).filter((r) => seeAll || r.employeeId === user.id)
    .filter((r) => !q || r.no.includes(q) || r.lines.some((l) => l.name.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => b.date - a.date), [db, range, storeId, q, seeAll, user.id])
  const selR = db.receipts.find((r) => r.id === sel)

  const exportCsv = () => downloadFile(`receipts-${range.label}.csv`, toCsv([
    ['Receipt', 'Date', 'Type', 'Employee', 'Customer', 'Gross', 'Discounts', 'Tax', 'Rounding', 'Total', 'Payment'],
    ...list.map((r) => [r.no, fmtDT(r.date), r.type, db.employees.find((e) => e.id === r.employeeId)?.name, db.customers.find((c) => c.id === r.customerId)?.name || '', r.subtotal, r.discountTotal, r2(r.taxAdded + r.taxIncluded), r.rounding, r.total, r.payments.map((p) => p.type).join('+')]),
  ]))

  // what a refund of these quantities would be: value of the lines, amount to give back, split per payment method
  const refundPlan = (qtys) => {
    const orig = selR
    const lines = orig.lines.map((l, i) => ({ ...l, idx: i, rq: Math.min(qtys[i] || 0, l.qty - (l.refundedQty || 0)) })).filter((l) => l.rq > 0)
    // multi-buy lines are re-priced for what the customer keeps (M8)
    const rl = lines.map(({ idx: _i, rq, refundedQty: _r, refundedNet: _n, ...l }) => { const f = rq / l.qty; const back = returnCredit(db, { ...l, refundedQty: _r, refundedNet: _n }, rq); return { ...l, qty: -rq, gross: -r2(Math.max(l.gross * f, back)), net: -back, discountTotal: -r2(Math.max(l.gross * f, back) - back) } })
    const sub = r2(rl.reduce((a, l) => a + l.gross, 0))
    const net = r2(rl.reduce((a, l) => a + l.net, 0))
    const share = orig.subtotal - orig.discountTotal ? net / (orig.subtotal - orig.discountTotal) : 0
    const taxAdded = r2(orig.taxAdded * share)
    const raw = -r2(net + taxAdded)
    // everything left on the receipt is being returned now
    const final = orig.lines.every((l, i) => l.qty <= 0 || r2((l.refundedQty || 0) + (lines.find((x) => x.idx === i)?.rq || 0)) >= l.qty)
    const plan = planRefund(db, orig, raw, final, s.cashRounding)
    return { lines, rl, sub, net, share, taxAdded, raw, final, ...plan }
  }
  const plan = selR && refunding && mode === 'refund' ? refundPlan(refunding) : null
  const splitNow = plan ? plan.split.map((x) => ({ ...x, amount: split?.[x.key] ?? x.amount })) : []
  const splitTotal = r2(splitNow.reduce((a, x) => a + x.amount, 0))
  const splitOk = !!plan && splitNow.every((x) => x.amount >= 0 && x.amount <= x.left + 0.001) && Math.abs(splitTotal - plan.amount) < 0.001

  const doRefund = (qtys) => {
    if (training) { toast('Training mode — refunds are not saved. Turn training off to give a real refund.'); return }
    const orig = selR
    const p = refundPlan(qtys)
    if (!p.lines.length) return
    if (p.amount <= 0) { toast('Nothing left to refund on this receipt'); return }
    const parts = p.split.map((x) => ({ ...x, amount: split?.[x.key] ?? x.amount })).filter((x) => x.amount > 0)
    const amount = r2(parts.reduce((a, x) => a + x.amount, 0))
    if (Math.abs(amount - p.amount) > 0.001) { toast('The refund split must add up to ' + m(p.amount)); return }
    // H5 (round 4): cash given back comes out of an open shift's drawer
    if (s.cashNeedsShift !== false && parts.some((x) => /cash|tunai/i.test(x.type)) && !db.shifts.some((x) => !x.closedAt && x.storeId === orig.storeId)) { toast(`Open a shift at ${storeName(db, orig.storeId)} first — cash given back is counted in the shift`); return }
    const pts = pointsForRefund(orig, amount, p.final)
    const rec = buildReceipt({
      no: loadCfg()?.orgId ? nextDeviceNo('receipt') : s.nextReceiptNo, date: Date.now(), lines: p.rl,
      calc: { subtotal: p.sub, discountTotal: r2(p.sub - p.net), taxIncluded: r2(orig.taxIncluded * p.share), taxAdded: p.taxAdded, taxBreak: (orig.taxBreak || []).map((t) => ({ ...t, amount: r2(t.amount * p.share) })), total: -p.raw },
      // rounding = cap to what was paid + cash rounding, so the total is exactly what goes back
      rounding: r2(p.raw - amount),
      customerId: orig.customerId, employeeId: user.id, type: 'refund', refundOf: orig.id, storeId: orig.storeId,
      payments: parts.map((x) => ({ type: x.type, amount: -x.amount, tendered: -x.amount, ...(x.voucherId ? { voucherId: x.voucherId, voucherCode: x.voucherCode } : {}) })),
      extra: { refundOfNo: orig.no, ...(pts.back ? { pointsReversed: pts.back } : {}), ...(pts.restore ? { pointsRestored: pts.restore } : {}) },
    })
    setDb((d) => {
      if (!loadCfg()?.orgId) rec.no = takeReceiptNo(d)
      const o = d.receipts.find((r) => r.id === orig.id)
      p.lines.forEach((l, k) => { const ol = o.lines[l.idx]; ol.refundedNet = r2((ol.refundedNet ?? (ol.net ?? ol.gross) * (ol.refundedQty || 0) / ol.qty) - p.rl[k].net); ol.refundedQty = r2((ol.refundedQty || 0) + l.rq) })
      o.refunded = o.lines.every((l) => l.qty <= 0 || (l.refundedQty || 0) >= l.qty)
      addRefunded(d, orig.id, amount)
      // cash given back comes out of the drawer of the shop's open shift
      rec.shiftId = d.shifts.find((x) => !x.closedAt && x.storeId === orig.storeId)?.id || null
      for (const l of p.lines) stockForLine(d, { ...l, qty: l.rq }, orig.storeId, { date: rec.date, note: '#' + rec.no, by: user.id, sign: 1, reason: 'Refund' })
      for (const x of parts) {
        // a voucher gets back only what was spent from it
        if (x.voucherId) addVoucherTx(d, { voucherId: x.voucherId, amount: x.amount, receiptId: rec.id, receiptNo: rec.no, storeId: orig.storeId, employeeId: user.id })
        // credit (hutang) / prepaid: the customer owes less, or gets the prepaid back
        if (x.type === CREDIT && orig.customerId) addCredit(d, { customerId: orig.customerId, type: 'charge', amount: -x.amount, receiptId: rec.id, receiptNo: rec.no, storeId: orig.storeId, employeeId: user.id, note: 'Refund' })
      }
      if (orig.customerId) { const c = d.customers.find((x) => x.id === orig.customerId); if (c) { c.spent = r2(c.spent - amount); if (p.final) c.visits = Math.max(0, (c.visits || 0) - 1) } }
      applyRefundPoints(d, orig, pts)
      logAudit(d, { type: 'refund', storeId: orig.storeId, employeeId: user.id, detail: `#${orig.no} → #${rec.no} (${parts.map((x) => x.type + ' ' + m(x.amount)).join(', ')})`, amount: -amount })
      d.receipts.push(rec)
      return d
    })
    setRefunding(null); setSplit(null); setSel(rec.id); toast(`Refunded ${m(amount)}`)
    notify(db, 'refunds', `↩️ Refund ${m(amount)} at ${storeName(db, orig.storeId)} by ${user.name} (#${orig.no})`)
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
                <td className="nowrap">#{r.no}</td><td className="nowrap">{fmtDT(r.date)}</td>{storeId === ALL && <td className="hide-sm"><div className="cell-clip">{storeName(db, r.storeId)}</div></td>}
                <td className="hide-sm"><div className="cell-clip" title={db.employees.find((e) => e.id === r.employeeId)?.name}>{db.employees.find((e) => e.id === r.employeeId)?.name}</div></td>
                <td className="hide-sm"><div className="cell-clip">{db.customers.find((c) => c.id === r.customerId)?.name || '—'}</div></td>
                <td>{r.type === 'refund' ? <span className="badge red">Refund</span> : r.total < 0 ? <span className="badge red">{r.lines.some((l) => l.qty > 0) ? 'Exchange' : 'Return'}</span> : r.refunded ? <span className="badge gray">Refunded</span> : (r.refundedAmount > 0 || r.lines.some((l) => l.refundedQty > 0)) ? <span className="badge amber">Part refunded</span> : r.exchange ? <span className="badge green">Exchange</span> : <span className="badge green">Sale</span>}</td>
                <td className="num">{m(r.total)}</td>
              </tr>
            ))}
            {!list.length && <tr><td colSpan={6} className="muted">No receipts in this period</td></tr>}
          </tbody>
        </table>
      </div>
      {selR && !refunding && (
        <Modal wide title={`Receipt #${selR.no}`} onClose={() => { setSel(null); setWaTo(null) }} footer={<>
          {selR.type === 'sale' && !selR.refunded && selR.total > 0 && canRefund && refundableLeft(db, selR) > 0 && <button className="btn danger" disabled={training} onClick={() => { setMode('refund'); setSplit(null); setRefunding(selR.lines.map((l) => (l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0))))) }}><Undo2 size={16} />REFUND</button>}
          {posMode && onExchange && selR.type === 'sale' && !selR.refunded && selR.total > 0 && canRefund && refundableLeft(db, selR) > 0 && selR.storeId === storeId && <button className="btn" disabled={training} onClick={() => { setMode('exchange'); setRefunding(selR.lines.map(() => 0)) }}><Repeat size={16} />EXCHANGE</button>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={() => setWaTo(db.customers.find((c) => c.id === selR.customerId)?.phone || '')}><MessageCircle size={16} />WhatsApp</button>
          <button className="btn primary" onClick={() => printReceiptDirect(selR, db)}><Printer size={16} />PRINT</button></>}>
          <ReceiptView db={db} receipt={selR} />
          {!canRefund && selR.type === 'sale' && <div className="muted small" style={{ marginTop: 10 }}>Your role can't give refunds.</div>}
          {training && canRefund && selR.type === 'sale' && <div className="muted small" style={{ marginTop: 10 }}>Training mode is on — refunds and exchanges are switched off so nothing real changes.</div>}
          {selR.type === 'sale' && selR.total > 0 && !selR.refunded && refundedLeftNote(db, selR, m)}
          {waTo != null && <div className="row" style={{ marginTop: 12 }}><input className="input grow" autoFocus type="tel" placeholder="Customer's phone number" value={waTo} onChange={(e) => setWaTo(e.target.value)} /><button className="btn primary" disabled={!waTo.replace(/\D/g, '')} onClick={() => { openExternal(waLink(waTo, receiptText(selR, db))); setWaTo(null) }}><MessageCircle size={16} />Send</button></div>}
        </Modal>
      )}
      {selR && refunding && (
        <Modal title={`${mode === 'exchange' ? 'Exchange' : 'Refund'} #${selR.no}`} onClose={() => setRefunding(null)} footer={mode === 'exchange'
          ? <button className="btn primary" disabled={!refunding.some((x) => x > 0)} onClick={() => { onExchange(selR, refunding); setRefunding(null); setSel(null) }}><Repeat size={16} />CONTINUE TO SALE</button>
          : <button className="btn primary" disabled={!refunding.some((x) => x > 0) || !plan?.amount || !splitOk} onClick={async () => { const parts = splitNow.length > 1 ? splitNow.filter((x) => Number(x.amount) > 0).map((x) => `${x.type} ${m(x.amount)}`).join(' + ') : `${splitNow[0]?.type || ''} ${m(plan.amount)}`; if (await askConfirm(<><b>Refund {m(plan.amount)}?</b><p>Give back: {parts}. This can't be undone.</p></>, { ok: 'REFUND' })) doRefund(refunding) }}>REFUND {plan?.amount ? m(plan.amount) : ''}</button>}>
          <div className="row" style={{ marginBottom: 8 }}><span className="grow muted small">{mode === 'exchange' ? 'Choose what the customer is bringing back. Then scan the new items — the customer pays or gets back only the difference.' : 'Select quantities to refund. Stock is returned automatically.'}</span>
            <button className="btn sm" onClick={() => { setRefunding(selR.lines.map((l) => (l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0))))); setSplit(null) }}>Whole receipt</button>
            <button className="btn sm ghost" onClick={() => { setRefunding(selR.lines.map(() => 0)); setSplit(null) }}>None</button></div>
          {mode !== 'exchange' && <div className="small" style={{ marginBottom: 6 }}>Up to <b>{m(refundableLeft(db, selR))}</b> can still be given back on this receipt.</div>}
          {selR.lines.map((l, i) => {
            const left = l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0))
            const whole = db.items.find((it) => it.id === l.itemId)?.soldBy !== 'weight'
            return (
              <div key={i} className="split-row">
                <div style={{ flex: 1, minWidth: 0 }} className="clip-cell">{l.name}<div className="small muted">{(() => { const q = Number(refunding[i]) || 0; const paid = l.qty > 0 ? r2((l.net ?? l.gross) / l.qty) : l.price; const n = q > 0 ? q : Math.max(1, left); const back = l.qty > 0 && left > 0 ? r2(returnCredit(db, l, n) / n) : paid; return q > 0 ? `${m(back)} back each (paid ${m(paid)} each)` : `${m(back)} back each${back !== l.price ? ' (shelf price ' + m(l.price) + ')' : ''}` })()} · {left} of {l.qty} can come back</div></div>
                <input aria-label={'Quantity to give back: ' + l.name} className="input" style={{ width: 90 }} type="number" min="0" max={left} step={whole ? 1 : 'any'} disabled={left <= 0} value={refunding[i]} onChange={(e) => { const v = [...refunding]; const n = Number(e.target.value) || 0; v[i] = Math.max(0, Math.min(left, whole ? Math.floor(n) : n)); setRefunding(v); setSplit(null) }} />
              </div>
            )
          })}
          {plan && plan.lines.length > 0 && <div className="pay-card refund-plan" style={{ marginTop: 12 }}>
            <div className="row"><b className="grow">Give back</b><b className="tnum">{m(plan.amount)}</b></div>
            {Math.abs(plan.amount - plan.raw) >= 0.01 && <div className="small muted">Items are worth {m(plan.raw)}; {refundableLeft(db, selR) < plan.raw - 0.004 ? `only ${m(refundableLeft(db, selR))} is left of what the customer paid` : plan.final ? 'the last refund gives back exactly the rest of what was paid' : 'cash is rounded to 5 sen'}.</div>}
            {splitNow.length > 1 ? <>
              <div className="small muted" style={{ margin: '8px 0 4px' }}>Back to each way the customer paid (you can change the amounts):</div>
              {splitNow.map((x) => <div key={x.key} className="split-row"><span style={{ flex: 1 }}>{x.type}{x.voucherCode ? ' ' + x.voucherCode : ''}<div className="small muted">up to {m(x.left)}</div></span>
                <input className="input" aria-label={'Refund to ' + x.type} style={{ width: 110 }} type="number" step="0.01" min="0" max={x.left} value={x.amount} onChange={(e) => setSplit({ ...Object.fromEntries(splitNow.map((y) => [y.key, y.amount])), [x.key]: Math.max(0, r2(Number(e.target.value) || 0)) })} /></div>)}
              {!splitOk && <div className="small" style={{ color: 'var(--danger)' }}>The amounts must add up to {m(plan.amount)} (now {m(splitTotal)}), each no more than its limit.</div>}
            </> : splitNow[0] && <div className="small muted">Back to {splitNow[0].type}{splitNow[0].voucherCode ? ' ' + splitNow[0].voucherCode : ''}</div>}
          </div>}
        </Modal>
      )}
    </>
  )
}

function refundedLeftNote(db, r, m) {
  const left = refundableLeft(db, r)
  if (left >= r.total - 0.004) return null
  return <div className="muted small" style={{ marginTop: 10 }}>Already refunded {m(r2(r.total - left))} — {m(left)} can still be given back.</div>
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
    <hr /><div className="clip">Opened {fmtDT(sh.openedAt)} · {clip(emp(sh.openedBy) || '', 24)}</div>{sh.closedAt && <div className="clip">Closed {fmtDT(sh.closedAt)} · {clip(emp(sh.closedBy) || '', 24)}</div>}<hr />
    <R l="Starting cash" v={m(sh.startCash)} /><R l="Cash payments" v={m(x.cashSales)} /><R l="Cash refunds" v={minus(m, x.cashRefunds)} /><R l="Paid in" v={m(x.payIn)} /><R l="Paid out" v={minus(m, x.payOut)} />
    <R l="Expected cash" v={m(x.expected)} b />
    {sh.closedAt && <><R l="Counted cash" v={m(sh.actualCash)} /><R l="Difference" v={signed(m, r2(sh.actualCash - x.expected))} b /></>}
    {sh.counts && <><hr />{DENOMS.filter((d) => sh.counts[d]).map((d) => <R key={d} l={`RM${d >= 1 ? d : d.toFixed(2)} x ${sh.counts[d]}`} v={m(d * sh.counts[d])} />)}</>}
    <hr /><R l="Gross sales" v={m(x.gross)} /><R l="Returns" v={'-' + m(x.returns)} /><R l="Discounts" v={'-' + m(x.disc)} /><R l="Net sales" v={m(x.net)} b /><R l="Receipts" v={x.count} />
    <hr />{Object.entries(x.byPay).map(([k, v]) => <R key={k} l={k} v={m(v)} />)}
    {sh.moves.length > 0 && <><hr />{sh.moves.map((mv) => <R key={mv.id} l={`${fmtTime(mv.at)} ${mv.kind === 'in' ? 'In' : 'Out'} ${mv.note || ''}`} v={(mv.kind === 'in' ? '' : '-') + m(mv.amount)} />)}</>}
    <hr /><div className="c">Printed {fmtDT(Date.now())}</div>
  </>
}
export function Shifts({ db, setDb, user, cloud, training }) {
  const cashStep = Number(db.settings.cashRounding) >= 0.05 ? 0.05 : 0.01
  const cashErr = (v, what = 'Amount') => (v === '' || v == null ? '' : isNaN(Number(v)) ? 'Type a number' : Number(v) < 0 ? `${what} can't be below 0` : !cashOk(v, cashStep) ? (cashStep === 0.05 ? 'Cash comes in 5 sen steps (e.g. 100.55)' : 'At most 2 decimals') : '')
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

  // Low (round 4): blind count — staff who aren't managers count the drawer without seeing what it should hold
  const blind = !isManagerUser(db, user) && db.settings.blindCount !== false
  const ShiftReport = ({ sh }) => {
    const x = summarize(sh)
    const hide = blind && !sh.closedAt
    const Row = ({ l, v, b }) => <div className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)', fontWeight: b ? 700 : 400 }}><span className="grow">{l}</span><span className="tnum">{v}</span></div>
    return (
      <>
        <div className="muted small clip" style={{ marginBottom: 10 }}>Opened {fmtDT(sh.openedAt)} by {clip(db.employees.find((e) => e.id === sh.openedBy)?.name || '', 24)}{sh.closedAt ? ` · closed ${fmtDT(sh.closedAt)}` : ''}</div>
        <h4>Cash drawer</h4>
        <Row l="Starting cash" v={m(sh.startCash)} />{!hide && <><Row l="Cash payments" v={m(x.cashSales)} /><Row l="Cash refunds" v={minus(m, x.cashRefunds)} /></>}
        <Row l="Paid in" v={m(x.payIn)} /><Row l="Paid out" v={minus(m, x.payOut)} />{hide ? <div className="small muted" style={{ padding: '7px 0' }}>Blind count: the expected cash is shown to managers only.</div> : <Row l="Expected cash amount" v={m(x.expected)} b />}
        {sh.closedAt && <><Row l="Actual cash amount" v={m(sh.actualCash)} /><Row l="Difference (over + / short -)" v={signed(m, r2(sh.actualCash - x.expected))} b /></>}
        {!hide && <ShiftCashAi db={db} cloud={cloud} sh={sh} />}
        {sh.counts && <div className="small muted" style={{ padding: '6px 0' }}>Counted: {DENOMS.filter((d) => sh.counts[d]).map((d) => `RM${d >= 1 ? d : d.toFixed(2)}×${sh.counts[d]}`).join(' · ')}</div>}
        <h4 style={{ marginTop: 18 }}>Sales summary</h4>
        <Row l="Gross sales" v={m(x.gross)} />{x.returns > 0 && <Row l="Returns & exchanges" v={'-' + m(x.returns)} />}<Row l="Discounts" v={minus(m, x.disc)} /><Row l="Net sales" v={m(x.net)} b /><Row l="Taxes" v={m(x.tax)} />{Math.abs(x.rounding) > 0.004 && <Row l="Cash rounding" v={signed(m, x.rounding)} />}<Row l="Receipts" v={x.count} />
        {!hide && Object.entries(x.byPay).map(([k, v]) => <Row key={k} l={k} v={m(v)} />)}
        {!hide && <button className="btn" style={{ marginTop: 12 }} onClick={() => printShift(db, sh)}><Printer size={16} />Print {sh.closedAt ? 'shift slip' : 'X report'}</button>}
      </>
    )
  }
  const closeNow = (extra) => {
    const counts = closing.counts && Object.values(closing.counts).some((v) => Number(v) > 0) ? Object.fromEntries(Object.entries(closing.counts).filter(([, v]) => Number(v) > 0).map(([k, v]) => [k, Number(v)])) : null
    let closed
    const actual = closing.actual === '' ? countTotal(closing.counts) : Number(closing.actual) || 0
    setDb((d) => { const x = d.shifts.find((y) => y.id === cur.id); x.closedAt = Date.now(); x.actualCash = r2(actual); x.closedBy = user.id; if (counts) x.counts = counts; if (extra?.why) { x.diffWhy = extra.why; x.diffApprovedBy = extra.by?.id; logAudit(d, { type: 'shift_off', storeId: x.storeId, employeeId: user.id, detail: `Shift closed ${m(Math.abs(r2(actual - summarize(x).expected)))} ${actual < summarize(x).expected ? 'short' : 'over'} — ${extra.why}` + (extra.by?.id !== user.id ? ` (approved by ${extra.by.name})` : ''), amount: Math.abs(r2(actual - summarize(x).expected)) }) } closed = JSON.parse(JSON.stringify(x)); return d })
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
          <Field label={`Starting cash in drawer (${s.currency})`} error={cashErr(start, 'Starting cash')}><input className="input" type="number" step={cashStep} min="0" value={start} onChange={(e) => setStart(e.target.value)} placeholder="0.00" />{Number(start) < 0 && <span className="small" style={{ color: 'var(--danger)' }}>Starting cash can't be negative</span>}</Field>
          <button className="btn primary block" disabled={!!cashErr(start)} onClick={async () => {
            if (training) { toast('Training mode: practice only — the shift is not opened'); setStart(''); return }
            // round 6: the starting cash should be what the last shift counted — a different float needs a manager and is logged
            const lastSh = db.shifts.filter((x) => x.closedAt && x.storeId === storeId).sort((a, b) => b.closedAt - a.closedAt)[0]
            const fd = lastSh ? r2((Number(start) || 0) - (lastSh.actualCash || 0)) : 0
            if (Math.abs(fd) > 2 && !isManagerUser(db, user)) {
              const by = await askManagerPin({ db, title: 'Manager approval', why: `The last shift here was closed with ${m(lastSh.actualCash || 0)} counted, but the new shift starts with ${m(Number(start) || 0)}. A manager or the owner approves a different starting cash.` })
              if (!by) return
            }
            setDb((d) => { if (Math.abs(fd) > 2) logAudit(d, { type: 'float_differs', storeId, employeeId: user.id, detail: `Shift opened with ${m(Number(start) || 0)}; the last count was ${m(lastSh.actualCash || 0)}`, amount: Math.abs(fd) }); d.shifts.push({ id: uid('sh_'), storeId, openedAt: Date.now(), openedBy: user.id, startCash: r2(Number(start) || 0), moves: [] }); return d })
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
          {cur.moves.length > 0 && <><h4 style={{ marginTop: 18 }}>Cash movements</h4>{cur.moves.map((x) => <div key={x.id} className="row small" style={{ padding: '6px 0' }}><span>{fmtTime(x.at)}</span><span className="grow">{x.kind === 'in' ? 'Pay in' : 'Pay out'}{x.note ? ' · ' + x.note : ''}</span><b>{x.kind === 'out' ? '-' : ''}{m(x.amount)}</b></div>)}</>}
        </div>
      )}
      <h2 style={{ marginTop: 24, fontSize: 17 }}>Shift history</h2>
      <div className="card tbl-wrap">
        <table className="tbl"><thead><tr>{!one && <th>Shop</th>}<th>Opened</th><th>Closed</th><th className="num">Expected</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead>
          <tbody>{[...db.shifts].filter((x) => x.closedAt && (!one || x.storeId === storeId)).reverse().map((x) => { const e = summarize(x).expected; return (
            <tr key={x.id} className="click" onClick={() => setView(x)}>{!one && <td>{storeName(db, x.storeId)}</td>}<td>{fmtDT(x.openedAt)}</td><td>{fmtDT(x.closedAt)}</td><td className="num">{m(e)}</td><td className="num">{m(x.actualCash)}</td><td className="num" style={{ color: x.actualCash - e < -0.009 ? 'var(--danger)' : x.actualCash - e > 0.009 ? 'var(--warn)' : undefined }}>{signed(m, r2(x.actualCash - e))}</td></tr>) })}
            {!db.shifts.some((x) => x.closedAt) && <tr><td colSpan={5} className="muted">No closed shifts yet</td></tr>}</tbody></table>
      </div>
      {mv && (() => {
        const over = !blind && mv.kind === 'out' && Number(mv.amount) > summarize(cur).expected + 0.004
        const err = mv.amount === '' ? '' : !(Number(mv.amount) > 0) ? 'Enter an amount above 0' : cashErr(mv.amount) || (over ? (blind ? 'That is more than the drawer holds' : `The drawer should only have ${m(summarize(cur).expected)}`) : '')
        const noteErr = mv.kind === 'out' && mv.note.trim().length < 3 ? 'Say what the cash is for' : ''
        const ok = mv.amount !== '' && !err && !noteErr
        const saveMv = async () => {
          if (!ok) return
          if (training) { toast('Training mode: practice only — nothing saved'); setMv(null); return }
          const amt = r2(Number(mv.amount))
          // big pay outs need a manager (Settings → manager approval limit)
          // M4 (round 4): a pay out always says what it was for, and is confirmed with the amount
          if (mv.kind === 'out' && !(await askConfirm(<><b>Pay out {m(amt)} from the drawer?</b><p>For: {mv.note.trim()}. {blind ? '' : <> The drawer should then hold {m(r2(summarize(cur).expected - amt))}.</>}</p></>, { ok: 'YES, PAY OUT' }))) return
          const by = mv.kind === 'out' ? await bigMoneyOk(db, user, amt, `Paying out ${m(amt)}`, { storeId: cur.storeId, out: true }) : user; if (!by) return
          setDb((d) => { d.shifts.find((x) => x.id === cur.id).moves.push({ id: uid(), kind: mv.kind, amount: amt, note: mv.note.trim(), at: Date.now(), by: user.id, ...(by.id !== user.id ? { approvedBy: by.id } : {}) }); if (mv.kind === 'out') logAudit(d, { type: 'payout', storeId: cur.storeId, employeeId: user.id, detail: mv.note.trim() + (by.id !== user.id ? ' (approved by ' + by.name + ')' : ''), amount: amt }); return d }); setMv(null)
          toast(`${mv.kind === 'in' ? 'Pay in' : 'Pay out'} ${m(amt)} saved`)
        }
        return (
          <Modal title={(mv.kind === 'in' ? 'Pay in' : 'Pay out') + (training ? ' (training)' : '')} onClose={() => setMv(null)} footer={<>{!ok && mv.amount !== '' && (err || noteErr) && <span className="why">{err || noteErr}</span>}<button className="btn primary" disabled={!ok} onClick={saveMv}>SAVE</button></>}>
            <form noValidate onSubmit={(e) => { e.preventDefault(); saveMv() }}>
              <Field label="Amount" error={err}><input autoFocus className="input" type="number" inputMode="decimal" step={cashStep} min="0" value={mv.amount} onChange={(e) => setMv({ ...mv, amount: e.target.value })} /></Field>
              <Field label={mv.kind === 'out' ? 'What is it for? (needed)' : 'Comment'} error={mv.note && noteErr}><input className="input" aria-label="Comment" maxLength={80} value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} placeholder={mv.kind === 'in' ? 'e.g. Change float from the office' : 'e.g. Supplier payment'} /></Field>
              <button type="submit" hidden />
            </form>
          </Modal>
        )
      })()}
      {closing && (() => {
        const exp = summarize(cur).expected
        const fromCount = countTotal(closing.counts)
        const actual = closing.actual === '' ? fromCount : Number(closing.actual) || 0
        return (
          <Modal title="Close shift" onClose={() => setClosing(null)} footer={<button className="btn primary" disabled={actual < 0 || (closing.actual !== '' && !!cashErr(closing.actual))} onClick={async () => {
            if (training) { toast('Training mode: practice only — turn training off to close the real shift'); setClosing(null); return }
            const diff = r2(actual - exp)
            // round 6: counts are remembered on the shift — a third try (even after cancelling) needs a manager
            const tries = (cur.countTries || []).length + 1
            setDb((d) => { const x = d.shifts.find((y) => y.id === cur.id); if (x) x.countTries = [...(x.countTries || []), r2(actual)]; return d })
            if (tries >= 3 && !isManagerUser(db, user) && !(await askManagerPin({ db, title: 'Manager approval', why: 'This is the third count of this drawer. A manager or the owner checks it.' }))) return
            // M3 (round 5): a count that is far off is counted once more, then needs a reason and a manager
            const tol = Math.max(2, r2(exp * 0.01)), off = Math.abs(diff) > tol
            if (off && !closing.recount) {
              setClosing({ ...closing, recount: true, actual: '', counts: {} })
              toast(blind ? "The count doesn't match what the system expects. Count the drawer again, note by note." : `${m(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'} — count again to be sure`)
              return
            }
            let extra = null
            if (off) {
              const why = await askReason({ title: 'The cash is off', why: 'The second count still does not match. Say what happened — a manager approves closing the shift.', options: ['Counted twice, it is really off', 'Cash taken out was not written down', 'Wrong change was given', 'A till or card mistake'], ok: 'CONTINUE' })
              if (!why) return
              const by = isManagerUser(db, user) ? user : await askManagerPin({ db, title: 'Manager approval', why: 'The shift is being closed with the cash off by a lot. A manager or the owner approves it.' })
              if (!by) return
              extra = { why, by }
            }
            const parked = db.openTickets.filter((t) => (t.storeId || storeId) === storeId)
            const owners = [...new Set(parked.map((t) => clip(db.employees.find((e) => e.id === t.employeeId)?.name || '?', 20)))]
            if (await askConfirm(<><b>Close the shift?</b><p>Counted {m(actual)}{blind ? '' : <> · expected {m(exp)} · {Math.abs(diff) < 0.005 ? 'no difference' : diff > 0 ? `${m(diff)} over` : `${m(-diff)} short`}</>}. The shift can't be opened again.</p>
              {parked.length > 0 && <p className="why">⚠️ {parked.length} parked ticket{parked.length === 1 ? '' : 's'} still open ({owners.join(', ')}). They are not paid and not in this shift's cash.</p>}</>, { ok: 'CLOSE SHIFT' })) closeNow(extra)
          }}>CLOSE SHIFT & PRINT</button>}>
            {closing.recount && <p className="why">Count the drawer once more, note by note. If it is still off, a manager approves closing the shift.</p>}
            <Field label="Count the cash in the drawer, note by note">
              <div className="denoms">{DENOMS.map((d) => (
                <label key={d}><span>RM{d >= 1 ? d : d.toFixed(2)}</span>
                  <input className="input" type="number" inputMode="numeric" min="0" step="1" aria-label={'Number of RM' + d} value={closing.counts[d] ?? ''} onChange={(e) => { const v = e.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(e.target.value) || 0))); setClosing({ ...closing, actual: '', counts: { ...closing.counts, [d]: v } }) }} />
                  <b className="tnum small">{(Number(closing.counts[d]) || 0) ? m(d * Number(closing.counts[d])) : ''}</b></label>))}</div>
            </Field>
            <div className="grid2">
              {blind ? <Field label="Expected cash"><div className="muted small">Hidden — count first (blind count)</div></Field> : <Field label="Expected cash"><div className="tnum" style={{ fontSize: 18 }}>{m(exp)}</div></Field>}
              <Field label="Actual cash counted"><input className="input" type="number" step="0.01" min="0" value={closing.actual === '' ? (fromCount ? String(fromCount) : '') : closing.actual} placeholder="0.00" onChange={(e) => setClosing({ ...closing, actual: e.target.value })} />{actual < 0 && <span className="small" style={{ color: 'var(--danger)' }}>Can't be negative</span>}</Field>
            </div>
            {!blind && <div className="muted">Difference: <b style={{ color: actual - exp < -0.009 ? 'var(--danger)' : actual - exp > 0.009 ? 'var(--warn)' : 'var(--ok)' }}>{signed(m, r2(actual - exp))}</b> {actual - exp > 0.009 ? '(over)' : actual - exp < -0.009 ? '(short)' : ''}</div>}
          </Modal>
        )
      })()}
      {view && <Modal title="Shift report" onClose={() => setView(null)}><ShiftReport sh={view} /></Modal>}
    </>
  )
}
