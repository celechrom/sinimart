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
  House,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { BoMenu } from './BoMenu'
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

const TicketsPage = (p) => <PastTickets db={p.db} setDb={p.setDb} user={p.user} storeId={useStore().storeId} />
const ReceivePage = (p) => (
  <RequireStore db={p.db} label="receiving stock">
    <ReceiveStock {...p} />
  </RequireStore>
)
// The menu: [name, icon, [[heading, pages]], other words the search finds it by]. A page is
// [key, label, icon, permission, page, other words the search finds it by]. The menu and the pages come from this one list.
const MENU = [
  [
    'Home',
    House,
    [['', [['dashboard', 'Sales summary', BarChart3, 'bo.reports', Dashboard, 'home today dashboard']]]],
    '',
  ],
  [
    'Sales',
    BarChart3,
    [
      [
        'Reports',
        [
          ['monthly', 'Monthly & yearly', CalendarRange, 'bo.reports', MonthlyReport, ''],
          ['salesbyitem', 'Sales by item', ListOrdered, 'bo.reports', SalesByItem, ''],
          ['discountsreport', 'Discounts & promos', Percent, 'bo.reports', DiscountsReport, ''],
        ],
      ],
      [
        'Records',
        [
          ['receipts', 'Receipts', ReceiptText, 'bo.reports', Receipts, 'refund reprint sale'],
          ['tickets', 'Past tickets', History, 'bo.reports', TicketsPage, 'deleted saved open'],
        ],
      ],
      [
        'Checks',
        [
          ['shift', 'Shifts', Clock, 'bo.reports', Shifts, 'cash drawer closing float'],
          ['audit', 'Void log', ShieldAlert, 'bo.reports', AuditLog, 'delete remove refund cancelled'],
          ['activity', 'Activity log', ScrollText, 'bo.reports', ActivityLog, 'history who changed'],
        ],
      ],
    ],
    'reports',
  ],
  [
    'Money',
    Wallet,
    [
      [
        'Costs and profit',
        [
          ['expenses', 'Expenses', Wallet, 'bo.expenses', Expenses, 'bill rent salary photo ai'],
          ['pl', 'Profit & loss', Scale, 'bo.expenses', ProfitLoss, 'profit loss'],
        ],
      ],
      [
        'Documents',
        [
          ['quotes', 'Quotations', FileText, 'bo.documents', Quotations, ''],
          ['invoices', 'Invoices', FileCheck, 'bo.documents', Invoices, ''],
          ['bills', 'Bills', FileClock, 'bo.documents', Bills, ''],
        ],
      ],
      [
        'For the accountant',
        [
          ['accounting', 'Accounting export', FileSpreadsheet, 'bo.reports', AccountingExport, ''],
          ['monthend', 'Month-end pack', Sparkles, 'bo.reports', MonthEnd, 'ai accountant'],
        ],
      ],
    ],
    'reports',
  ],
  [
    'Items',
    Package,
    [
      [
        'Products',
        [
          ['items', 'Item list', Package, 'bo.items', Items, ''],
          ['categories', 'Categories', Layers, 'bo.items', Categories, ''],
          ['photomatch', 'Item pictures', Camera, 'bo.items', PhotoMatch, 'ai photo'],
          ['checkup', 'Item check-up', ListChecks, 'bo.items', ItemCheckup, 'ai duplicate'],
        ],
      ],
      [
        'Prices',
        [
          ['pricing', 'Bulk pricing', TrendingUp, 'bo.items', BulkPricing, 'change price'],
          ['discounts', 'Discounts', Tag, 'bo.items', Discounts, ''],
          ['promotions', 'Promotions', Megaphone, 'bo.promotions', Promotions, ''],
          ['promoai', 'Promotion ideas', Sparkles, 'bo.promotions', AiPromo, 'ai'],
        ],
      ],
      [
        'Print',
        [
          ['labels', 'Price tags', Tags, 'bo.items', LabelsPage, 'label sticker barcode print'],
          ['posters', 'Posters', ImageIcon, 'bo.promotions', Posters, ''],
        ],
      ],
    ],
    '',
  ],
  [
    'Stock',
    Truck,
    [
      [
        'Coming in',
        [
          ['receive', 'Receive stock', ScanLine, 'bo.approveStock', ReceivePage, 'invoice delivery scan photo ai'],
          ['purchase', 'Purchase orders', ClipboardList, 'bo.inventory', PurchaseOrders, ''],
          ['suppliers', 'Suppliers', Factory, 'bo.inventory', Suppliers, ''],
          ['statement', 'Statement check', Sparkles, 'bo.inventory', StatementCheck, 'ai'],
          ['reorder', 'AI reorder', Sparkles, 'bo.inventory', AiReorder, 'order buy'],
        ],
      ],
      [
        'In the shops',
        [
          ['inventory', 'Stock & valuation', Boxes, 'bo.inventory', Inventory, 'count adjust value'],
          ['transfers', 'Transfers', Truck, 'bo.inventory', Transfers, ''],
          ['shelf', 'Shelf check', Camera, 'bo.inventory', ShelfCheck, 'ai photo'],
        ],
      ],
      [
        'Watch',
        [
          ['expiry', 'Expiry dates', CalendarClock, 'bo.inventory', Expiry, ''],
          ['expiryphoto', 'Expiry from photo', Camera, 'bo.inventory', ExpiryPhoto, 'ai'],
          ['slow', 'Slow-moving stock', Snail, 'bo.inventory', SlowMovers, 'not selling'],
        ],
      ],
    ],
    'inventory',
  ],
  [
    'People',
    Users,
    [
      [
        'Customers',
        [
          ['customers', 'Customers', Users, 'bo.customers', Customers, ''],
          ['credit', 'Credit & prepaid', BookUser, 'bo.customers', CreditAccounts, 'hutang owe debt'],
          ['vouchers', 'Gift vouchers', Gift, 'bo.customers', VouchersPage, 'gift card'],
        ],
      ],
      [
        'Staff',
        [
          ['employees', 'Employees', UserCog, 'bo.employees', Employees, 'staff pin'],
          ['roles', 'Roles & access', ShieldCheck, 'bo.employees', Roles, 'permission'],
          ['timecards', 'Timecards', Timer, 'bo.employees', Timecards, 'clock hours'],
        ],
      ],
    ],
    '',
  ],
  [
    'AI help',
    MessageCircle,
    [
      [
        'Ask',
        [
          ['ask', 'Ask AI', MessageCircle, 'bo.ai', AskAi, 'question'],
          ['help', 'Help box', MessageCircle, 'bo.ai', HelpBox, ''],
        ],
      ],
      [
        'Set up',
        [
          ['ai', 'What AI can do', Sparkles, 'bo.ai', AiHome, ''],
          ['morning', 'Morning report', Sunrise, 'bo.ai', MorningReport, ''],
        ],
      ],
    ],
    'assistant',
  ],
  [
    'Settings',
    Settings,
    [
      [
        'Business',
        [
          ['settings', 'Settings', Settings, 'bo.settings', SettingsPage, 'printer receipt cloud tax payment'],
          ['shops', 'Shops', Store, 'bo.settings', Shops, 'store branch address'],
        ],
      ],
      [
        'Tills',
        [
          ['devices', 'Devices', MonitorSmartphone, 'bo.settings', DevicesPage, 'till phone'],
          ['golive', 'Go live', Rocket, 'bo.settings', GoLive, ''],
        ],
      ],
    ],
    '',
  ],
]
export const BO_SECTION_KEYS = MENU.flatMap(([, , heads]) => heads.flatMap(([, l]) => l.map((x) => x[0])))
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
  // only what this person may open; a group with nothing left is not shown
  const groups = MENU.map(([name, Icon, heads, words]) => ({
    name,
    Icon,
    words,
    heads: heads.map(([h, l]) => [h, l.filter((x) => can(db, user, x[3]))]).filter(([, l]) => l.length),
  })).filter((g) => g.heads.length)
  const flat = groups.flatMap((g) => g.heads.flatMap(([, l]) => l))
  const cur = flat.find((x) => x[0] === section) || flat[0]
  const isManager = can(db, user, 'bo.approveStock')
  const props = { db, setDb, user, isManager, cloud }
  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const Page = cur?.[4]
  // work waiting on a page
  const counts = { receive: pending, pricing: (db.priceAlerts || []).length, labels: (db.tagQueue || []).length }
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
        <BoMenu
          groups={groups}
          cur={cur?.[0]}
          open={nav}
          counts={counts}
          onPick={(k) => {
            setSection(k)
            setNav(false)
          }}
        />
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
