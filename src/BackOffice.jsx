import {
  History,
  ScrollText,
  BarChart3,
  CalendarRange,
  ListOrdered,
  Percent,
  ReceiptText,
  Clock,
  ShieldAlert,
  Wallet,
  Scale,
  FileSpreadsheet,
  Sparkles,
  FileText,
  FileCheck,
  FileClock,
  MessageCircle,
  Sunrise,
  ListChecks,
  Package,
  Layers,
  Tag,
  Megaphone,
  TrendingUp,
  Tags,
  Image as ImageIcon,
  Camera,
  ScanLine,
  ClipboardList,
  Truck,
  Boxes,
  CalendarClock,
  Snail,
  Factory,
  Users,
  BookUser,
  Gift,
  UserCog,
  ShieldCheck,
  Timer,
  Settings,
  Store,
  MonitorSmartphone,
  Rocket,
  Menu,
  ChevronRight,
  ChevronDown,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { versionText } from './core/channel'
import { readJson, writeJson } from './core/device'
import { hideNonMoving } from './stock/stockRules'
import { RequireStore, useStore } from './core/store'
import { PastTickets } from './sales/PastTickets'
import { CreditAccounts } from './customers/CreditAccounts'
import { Customers } from './customers/Customers'
import { BulkPricing } from './items/BulkPricing'
import { Categories } from './items/Categories'
import { Discounts } from './items/Discounts'
import { Items } from './items/Items'
import { LabelsPage } from './items/Labels'
import { Posters } from './items/Posters'
import { Promotions } from './items/Promotions'
import { Quotations, Invoices, Bills } from './money/Documents'
import { Expenses, ProfitLoss } from './money/Expenses'
import { Shifts } from './money/Shifts'
import { VouchersPage } from './money/Vouchers'
import { AuditLog } from './reports/AuditLog'
import { ActivityLog } from './reports/ActivityLog'
import { Dashboard } from './reports/Dashboard'
import { MonthlyReport, AccountingExport, SlowMovers } from './reports/Insights'
import { SalesByItem, DiscountsReport } from './reports/Reports'
import { Receipts } from './sales/Receipts'
import { Roles, Shops } from './settings/Admin'
import { SettingsPage } from './settings/SettingsPage'
import { Employees } from './staff/Employees'
import { Timecards } from './staff/TimeClock'
import { Expiry } from './stock/Expiry'
import { Inventory } from './stock/Inventory'
import { Transfers } from './stock/Transfers'
import ReceiveStock from './stock/Receive'
import { Suppliers } from './stock/Suppliers'
import { PurchaseOrders } from './stock/PurchaseOrders'
import { AiReorder } from './ai/AiReorder'
import { AiPromo } from './ai/AiPromo'
import { MonthEnd } from './ai/MonthEnd'
import { StatementCheck } from './ai/StatementCheck'
import { ShelfCheck } from './ai/ShelfCheck'
import { ExpiryPhoto } from './ai/ExpiryPhoto'
import { HelpBox } from './ai/HelpBox'
import { PhotoMatch } from './ai/PhotoMatch'
import { AiHome } from './ai/AiHome'
import { AskAi } from './ai/AskAi'
import { MorningReport } from './ai/MorningReport'
import { ItemCheckup } from './ai/ItemCheckup'
import { GoLive } from './settings/GoLive'
import { DevicesPage } from './settings/DevicesPage'
import { can } from './core/perms'

// [key, label, icon, permission, page] — the menu and the pages come from this one list
const TicketsPage = (p) => <PastTickets db={p.db} setDb={p.setDb} user={p.user} storeId={useStore().storeId} />
const ReceivePage = (p) => (
  <RequireStore db={p.db} label="receiving stock">
    <ReceiveStock {...p} />
  </RequireStore>
)
const SECTIONS = [
  [
    'Reports',
    [
      ['dashboard', 'Sales summary', BarChart3, 'bo.reports', Dashboard],
      ['monthly', 'Monthly & yearly', CalendarRange, 'bo.reports', MonthlyReport],
      ['salesbyitem', 'Sales by item', ListOrdered, 'bo.reports', SalesByItem],
      ['discountsreport', 'Discounts & promos', Percent, 'bo.reports', DiscountsReport],
      ['receipts', 'Receipts', ReceiptText, 'bo.reports', Receipts],
      ['shift', 'Shifts', Clock, 'bo.reports', Shifts],
      ['audit', 'Void log', ShieldAlert, 'bo.reports', AuditLog],
      ['activity', 'Activity log', ScrollText, 'bo.reports', ActivityLog],
      ['tickets', 'Past tickets', History, 'bo.reports', TicketsPage],
      ['expenses', 'Expenses', Wallet, 'bo.expenses', Expenses],
      ['pl', 'Profit & loss', Scale, 'bo.expenses', ProfitLoss],
      ['accounting', 'Accounting export', FileSpreadsheet, 'bo.reports', AccountingExport],
      ['monthend', 'Month-end pack (AI)', Sparkles, 'bo.reports', MonthEnd],
    ],
  ],
  [
    'Quotes & invoices',
    [
      ['quotes', 'Quotations', FileText, 'bo.documents', Quotations],
      ['invoices', 'Invoices', FileCheck, 'bo.documents', Invoices],
      ['bills', 'Bills', FileClock, 'bo.documents', Bills],
    ],
  ],
  [
    'AI assistant',
    [
      ['ai', 'What AI can do', Sparkles, 'bo.ai', AiHome],
      ['ask', 'Ask AI', MessageCircle, 'bo.ai', AskAi],
      ['morning', 'Morning report', Sunrise, 'bo.ai', MorningReport],
      ['checkup', 'Item check-up', ListChecks, 'bo.items', ItemCheckup],
      ['help', 'Help box', MessageCircle, 'bo.ai', HelpBox],
    ],
  ],
  [
    'Items',
    [
      ['items', 'Item list', Package, 'bo.items', Items],
      ['categories', 'Categories', Layers, 'bo.items', Categories],
      ['discounts', 'Discounts', Tag, 'bo.items', Discounts],
      ['promotions', 'Promotions', Megaphone, 'bo.promotions', Promotions],
      ['pricing', 'Bulk pricing', TrendingUp, 'bo.items', BulkPricing],
      ['labels', 'Price tags', Tags, 'bo.items', LabelsPage],
      ['posters', 'Posters', ImageIcon, 'bo.promotions', Posters],
      ['promoai', 'Promotion ideas (AI)', Sparkles, 'bo.promotions', AiPromo],
      ['photomatch', 'Item pictures (AI)', Camera, 'bo.items', PhotoMatch],
    ],
  ],
  [
    'Inventory',
    [
      ['receive', 'Receive stock', ScanLine, 'bo.approveStock', ReceivePage],
      ['purchase', 'Purchase orders', ClipboardList, 'bo.inventory', PurchaseOrders],
      ['transfers', 'Transfers', Truck, 'bo.inventory', Transfers],
      ['inventory', 'Stock & valuation', Boxes, 'bo.inventory', Inventory],
      ['expiry', 'Expiry dates', CalendarClock, 'bo.inventory', Expiry],
      ['slow', 'Slow-moving stock', Snail, 'bo.inventory', SlowMovers],
      ['suppliers', 'Suppliers', Factory, 'bo.inventory', Suppliers],
      ['reorder', 'AI reorder', Sparkles, 'bo.inventory', AiReorder],
      ['statement', 'Statement check (AI)', Sparkles, 'bo.inventory', StatementCheck],
      ['shelf', 'Shelf check (AI)', Camera, 'bo.inventory', ShelfCheck],
      ['expiryphoto', 'Expiry from photo (AI)', Camera, 'bo.inventory', ExpiryPhoto],
    ],
  ],
  [
    'People',
    [
      ['customers', 'Customers', Users, 'bo.customers', Customers],
      ['credit', 'Credit & prepaid', BookUser, 'bo.customers', CreditAccounts],
      ['vouchers', 'Gift vouchers', Gift, 'bo.customers', VouchersPage],
      ['employees', 'Employees', UserCog, 'bo.employees', Employees],
      ['roles', 'Roles & access', ShieldCheck, 'bo.employees', Roles],
      ['timecards', 'Timecards', Timer, 'bo.employees', Timecards],
    ],
  ],
  [
    'Settings',
    [
      ['settings', 'Settings', Settings, 'bo.settings', SettingsPage],
      ['shops', 'Shops', Store, 'bo.settings', Shops],
      ['devices', 'Devices', MonitorSmartphone, 'bo.settings', DevicesPage],
      ['golive', 'Go live', Rocket, 'bo.settings', GoLive],
    ],
  ],
]
export const BO_SECTION_KEYS = SECTIONS.flatMap(([, l]) => l.map((x) => x[0]))
export default function BackOffice({ db, setDb, user, section, setSection, topRight, subBar, cloud }) {
  const [nav, setNav] = useState(false)
  // once a day, a minute after Back Office opens (the other shops' sales have arrived by then): hide non-moving items
  useEffect(() => {
    if (!db?.items?.length || !db.stockMoves?.length) return
    const today = new Date().toISOString().slice(0, 10)
    if (db.settings?.nonMovingSweep === today) return
    const t = setTimeout(
      () =>
        setDb((d) => {
          if (d.settings.nonMovingSweep === today) return d
          d.settings.nonMovingSweep = today
          hideNonMoving(d)
          return d
        }),
      60000,
    )
    return () => clearTimeout(t)
  }, [!!db?.items?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!nav) return
    const k = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-wrap')) {
        e.preventDefault()
        setNav(false)
        document.querySelector('.bo-top [aria-label="Menu"]')?.focus()
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [nav])
  const allowed = SECTIONS.map(([g, l]) => [g, l.filter((x) => can(db, user, x[3]))]).filter(([, l]) => l.length)
  const flat = allowed.flatMap(([, l]) => l)
  const cur = flat.find((x) => x[0] === section) || flat[0]
  const isManager = can(db, user, 'bo.approveStock')
  const props = { db, setDb, user, isManager, cloud }
  // menu groups fold away; the group of the open page always stays open
  // groups start folded (only the one holding the current page is open); what the person opens or folds is remembered
  const [closed, setClosed] = useState(() => readJson('sinimart-bo-groups2', null))
  const shut = (g, list) => (closed === null || closed.includes(g)) && !list.some((x) => x[0] === cur?.[0])
  const toggleGrp = (g) => {
    const names = allowed.map(([n]) => n).filter(Boolean)
    const was = closed === null ? names : closed
    const n = was.includes(g) ? was.filter((x) => x !== g) : [...was, g]
    setClosed(n)
    writeJson('sinimart-bo-groups2', n)
  }
  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const sec = cur?.[0],
    Page = cur?.[4]
  return (
    <>
      <header className="topbar bo-top">
        <button className="iconbtn show-sm" onClick={() => setNav(!nav)} aria-label="Menu" aria-expanded={nav}>
          <Menu size={24} />
        </button>
        <h1 className="title">{cur?.[1] || 'Back Office'}</h1>
        {topRight}
      </header>
      {subBar}
      <div className="bo">
        <nav className={'bo-nav' + (nav ? ' open' : '')}>
          {allowed.map(([g, list]) => (
            <div key={g || 'x'}>
              {g && (
                <div
                  role="button"
                  tabIndex={0}
                  className="grp grp-btn"
                  aria-expanded={!shut(g, list)}
                  onClick={() => toggleGrp(g)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggleGrp(g)
                    }
                  }}
                >
                  {shut(g, list) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                  {g}
                </div>
              )}
              {!shut(g, list) &&
                list.map(([k, l, Ic]) => (
                  <button
                    key={k}
                    data-page={k}
                    className={sec === k ? 'on' : ''}
                    onClick={() => {
                      setSection(k)
                      setNav(false)
                    }}
                  >
                    <Ic size={18} />
                    {l}
                    {k === 'receive' && pending > 0 && <span className="nav-count">{pending}</span>}
                    {k === 'pricing' && (db.priceAlerts || []).length > 0 && (
                      <span className="nav-count">{db.priceAlerts.length}</span>
                    )}
                    {k === 'labels' && (db.tagQueue || []).length > 0 && (
                      <span className="nav-count">{db.tagQueue.length}</span>
                    )}
                  </button>
                ))}
            </div>
          ))}
          <div className="muted small" style={{ padding: '14px 12px' }}>
            Build: {versionText()}
          </div>
        </nav>
        <main className="bo-main" onClick={() => nav && setNav(false)}>
          {Page ? (
            <Page {...props} go={setSection} />
          ) : (
            <div className="empty">Your role has no Back Office access</div>
          )}
        </main>
      </div>
    </>
  )
}
