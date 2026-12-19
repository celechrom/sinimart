// Multi-shop, permissions and item helpers
import { r2 } from './format'
import { priceOf } from '../items/catalog'
import { payKind } from '../money/payKinds'
import { fitShelves } from '../sales/shelf'
// Shops
// the registered business (Sini Mart is only its trade mark); used when Settings holds none
export const LEGAL_NAME = 'Zia MJ Enterprise',
  LEGAL_SSM = '202503078116 (PG0568765-D)'
export const legalName = (s) => String(s?.companyName || '').trim() || LEGAL_NAME
export const legalSsm = (s) => String(s?.ssmNo || '').trim() || LEGAL_SSM
export const DEFAULT_STORES = [
  { id: 'st_1', name: 'Sini Mart Riana Green', address: '', phone: '' },
  { id: 'st_2', name: 'Sini Mart Seri Riana', address: '', phone: '' },
  { id: 'st_3', name: 'Sini Mart Hamilton', address: '', phone: '' },
]
export const ALL = 'all'

// An item with sharedStock has ONE combined stock for all shops: every shop sees the same number, a sale or a delivery
// at any shop changes it. The per-shop numbers in stockBy still record where each movement happened.
export function stockOf(item, storeId) {
  if (!item) return 0
  const by = item.stockBy || {}
  if (!storeId || storeId === ALL || item.sharedStock)
    return r2(Object.values(by).reduce((a, v) => a + (Number(v) || 0), 0))
  return Number(by[storeId]) || 0
}
export function addStock(item, storeId, delta) {
  item.stockBy = item.stockBy || {}
  item.stockBy[storeId] = r2((Number(item.stockBy[storeId]) || 0) + delta)
}
export function setStock(item, storeId, qty) {
  item.stockBy = item.stockBy || {}
  // combined stock: make the TOTAL equal qty by adjusting this shop's part
  if (item.sharedStock) {
    const others = Object.entries(item.stockBy).reduce((a, [k, v]) => (k === storeId ? a : a + (Number(v) || 0)), 0)
    item.stockBy[storeId] = r2(qty - others)
    return
  }
  item.stockBy[storeId] = r2(qty)
}
// Items as one shop sees them: stock + price resolved for that shop.
// Read-only view for display/selling; write stock through addStock().
export function viewItems(db, storeId) {
  // packs (e.g. BUNGKUS, PKT) can have their own price per shop too
  const unitsFor = (i) =>
    storeId === ALL || !i.units?.some((u) => u.priceBy?.[storeId] != null)
      ? i.units
      : i.units.map((u) => (u.priceBy?.[storeId] != null ? { ...u, price: u.priceBy[storeId] } : u))
  return db.items.map((i) => ({
    ...i,
    stock: stockOf(i, storeId),
    price: storeId === ALL ? i.price : priceOf(i, storeId),
    ...(i.units ? { units: unitsFor(i) } : {}),
  }))
}
export const storeName = (db, id) => (id === ALL ? 'All shops' : db.stores.find((s) => s.id === id)?.name || '—')

// Permissions
export const POS_PERMS = [
  ['acceptPayments', 'Take payments'],
  ['restrictedDiscounts', 'Give manager-only discounts'],
  ['changePrice', 'Change price in a sale'],
  ['voidSaved', 'Remove items from saved tickets'],
  ['viewAllReceipts', 'See all receipts (not only own)'],
  ['refunds', 'Give refunds'],
  ['reprint', 'Reprint / resend receipts'],
  ['shift', 'Open, close and view shifts'],
  ['receiveStock', 'Scan / receive stock (needs approval)'],
  ['transfers', 'Send and receive stock transfers between shops'],
  ['noSale', 'Open cash drawer without a sale'],
  ['labels', 'Print price tags'],
  ['viewCost', 'See item cost'],
  ['vouchers', 'Sell gift vouchers'],
  ['priceLevels', 'Choose a price level (e.g. wholesale) on a ticket'],
  ['training', 'Turn on training mode'],
  ['layout', 'Arrange the shelves on the sales screen'],
]
export const BO_PERMS = [
  ['reports', 'View sales reports'],
  ['items', 'Manage items & prices'],
  ['inventory', 'Manage inventory, purchase orders, transfers'],
  ['approveStock', 'Approve received stock'],
  ['viewCost', 'See item cost & profit'],
  ['customers', 'Manage customers & credit'],
  ['promotions', 'Manage promotions'],
  ['employees', 'Manage employees, roles & timecards'],
  ['settings', 'Change settings, shops, payment types, taxes'],
  ['expenses', 'Record expenses, see profit & loss'],
  ['ai', 'Use the AI assistant (ask, morning report)'],
  ['documents', 'Make quotations, invoices and bills'],
]
const allOn = (list) => Object.fromEntries(list.map(([k]) => [k, true]))
export const DEFAULT_ROLES = [
  {
    id: 'r_owner',
    name: 'Owner',
    fixed: true,
    pos: true,
    backOffice: true,
    posPerms: allOn(POS_PERMS),
    boPerms: allOn(BO_PERMS),
  },
  {
    id: 'r_manager',
    name: 'Manager',
    pos: true,
    backOffice: true,
    posPerms: allOn(POS_PERMS),
    boPerms: { ...allOn(BO_PERMS), employees: false, settings: false },
  },
  {
    id: 'r_cashier',
    name: 'Cashier',
    pos: true,
    backOffice: false,
    posPerms: {
      acceptPayments: true,
      reprint: true,
      shift: true,
      receiveStock: true,
      transfers: true,
      labels: true,
      vouchers: true,
    },
    boPerms: {},
  },
]
// auto-lock minutes: 'Never' only when someone chose it on purpose; old data with no choice locks after 5 min
export const lockMinutes = (st) => Number(st?.autoLockMin) || (st?.autoLockNeverOk ? 0 : 5)

export function roleOf(db, user) {
  return (
    db.roles?.find((r) => r.id === user?.roleId) || DEFAULT_ROLES.find((r) => r.id === user?.roleId) || DEFAULT_ROLES[2]
  )
}
// can(db, user, 'pos.refunds') / can(db, user, 'bo.reports')
export function can(db, user, perm) {
  if (!user) return false
  const r = roleOf(db, user)
  if (r.fixed) return true
  const [area, key] = perm.split('.')
  if (area === 'pos') return !!(r.pos && r.posPerms?.[key])
  if (area === 'bo') return !!(r.backOffice && r.boPerms?.[key])
  return false
}
export const canBackOffice = (db, user) => !!roleOf(db, user).backOffice
// cashiers never see the Back Office button on the POS (they have Item list and Receive stock on the POS itself)
export const isCashierRole = (db, user) => {
  const r = roleOf(db, user)
  return !r.fixed && (r.id === 'r_cashier' || /cashier|juruwang/i.test(r.name || ''))
}
export const posBackOffice = (db, user) => canBackOffice(db, user) && !isCashierRole(db, user)
export const userStores = (db, user) =>
  !user?.storeIds?.length ? db.stores : db.stores.filter((s) => user.storeIds.includes(s.id))

// Migration from single-shop data (v2)
export function migrateMulti(db) {
  if (!db.stores?.length) {
    db.stores = structuredClone(DEFAULT_STORES)
  }
  // placeholder names from an earlier build -> the real shop names
  const ph = { st_1: 'Shop 1', st_2: 'Shop 2', st_3: 'Shop 3' }
  for (const st of db.stores)
    if (ph[st.id] && st.name === ph[st.id]) st.name = DEFAULT_STORES.find((x) => x.id === st.id).name
  // names in capitals (items, categories, discounts)
  if (db.settings && db.settings.upperNames === undefined) db.settings.upperNames = true
  if (db.settings?.upperNames) {
    for (const i of db.items) {
      i.name = upper(i.name)
      if (i.variantName) i.variantName = upper(i.variantName)
    }
    for (const c of db.categories) c.name = upper(c.name)
    for (const d of db.discounts) d.name = upper(d.name)
  }
  const first = db.stores[0].id
  for (const i of db.items) {
    if (!i.stockBy) {
      i.stockBy = { [first]: Number(i.stock) || 0 }
    }
    delete i.stock
    i.priceBy = i.priceBy || {}
  }
  for (const r of db.receipts) if (!r.storeId) r.storeId = first
  for (const s of db.shifts) if (!s.storeId) s.storeId = first
  for (const m of db.stockMoves) if (!m.storeId) m.storeId = first
  for (const r of db.receivings || []) if (!r.storeId) r.storeId = first
  for (const t of db.openTickets) if (!t.storeId) t.storeId = first
  if (!db.roles?.length) db.roles = structuredClone(DEFAULT_ROLES)
  for (const e of db.employees) {
    if (!e.roleId) e.roleId = e.role === 'owner' ? 'r_owner' : e.role === 'manager' ? 'r_manager' : 'r_cashier'
    delete e.role
    e.storeIds = e.storeIds || []
  }
  for (const k of [
    'promotions',
    'creditTx',
    'batches',
    'auditLog',
    'priceHistory',
    'tagQueue',
    'priceAlerts',
    'vouchers',
    'voucherTx',
    'devices',
    'salePages',
    'expenses',
    'documents',
    'ticketHistory',
    'activityLog',
  ])
    db[k] = db[k] || []
  fitShelves(db) // shelves are at most 7 across × 5 down
  // permissions added later: managers get them, cashiers can sell vouchers
  if (db.settings && !db.settings.permsV2) {
    for (const r of db.roles) {
      r.posPerms = r.posPerms || {}
      if (r.id === 'r_manager') for (const k of ['vouchers', 'priceLevels', 'training']) r.posPerms[k] ??= true
      if (r.id === 'r_cashier') r.posPerms.vouchers ??= true
    }
    db.settings.permsV2 = true
  }
  if (db.settings && !db.settings.permsV3) {
    for (const r of db.roles)
      if (r.id === 'r_manager') {
        r.posPerms = r.posPerms || {}
        r.posPerms.layout ??= true
      }
    db.settings.permsV3 = true
  }
  // Dec 2026: quotations, invoices and bills are for the owner and managers
  if (db.settings && !db.settings.permsV4) {
    for (const r of db.roles)
      if (r.id === 'r_manager') {
        r.boPerms = r.boPerms || {}
        r.boPerms.documents ??= true
      }
    db.settings.permsV4 = true
  }
  // Dec 2026: stock transfers on the POS — managers and cashiers get it (the owner can turn it off per role; custom roles start without it)
  if (db.settings && !db.settings.permsV5) {
    for (const r of db.roles)
      if (r.id === 'r_manager' || r.id === 'r_cashier') {
        r.posPerms = r.posPerms || {}
        r.posPerms.transfers ??= true
      }
    db.settings.permsV5 = true
  }
  // Dec 2026: the QR on the customer screen and pay screen carries the sale amount by default.
  // The switch was saved as OFF on the shops, so it is turned on once; the owner can turn it off again.
  if (db.settings && !db.settings.qrAmountV1) {
    db.settings.duitnowAmount = true
    db.settings.qrAmountV1 = true
  }
  for (const sp of db.suppliers || []) {
    sp.contact = sp.contact || ''
    sp.email = sp.email || ''
    sp.address = sp.address || ''
    sp.terms = sp.terms || ''
  }
  for (const c of db.customers) if (c.creditLimit === undefined) c.creditLimit = 0
  if (db.settings) {
    const st = db.settings
    if (st.targetMargin === undefined) st.targetMargin = 20
    if (!st.priceRounding) st.priceRounding = '0.10'
    if (st.expiryWarnDays === undefined) st.expiryWarnDays = 30
    if (st.autoLockMin === undefined) st.autoLockMin = 5
    if (st.receiptLang === undefined) st.receiptLang = ''
    if (!st.priceLevels) st.priceLevels = []
    if (st.voucherMonths === undefined) st.voucherMonths = 12
    // demo data still in use? (decides whether demo PINs are shown on the login screen)
    if (st.demo === undefined) st.demo = db.employees.some((e) => e.id === 'e_cashier' && e.pin === '1111')
    if (!st.paymentTypes.some((t) => /credit|hutang/i.test(t))) st.creditEnabled = st.creditEnabled ?? true
    // repair settings a till can't sell with (no Cash, duplicate types, no currency / name)
    {
      const seen = new Set()
      st.paymentTypes = (st.paymentTypes || [])
        .map((t) => String(t).trim())
        .filter((t) => {
          const k = t.toLowerCase()
          if (!t || seen.has(k)) return false
          seen.add(k)
          return true
        })
    }
    if (!st.paymentTypes.some((t) => payKind(st, t) === 'cash')) st.paymentTypes.unshift('Cash')
    if (!String(st.currency ?? '').trim()) st.currency = 'RM'
    if (!String(st.storeName ?? '').trim()) st.storeName = 'Sini Mart'
    // auto-lock now defaults to 5 minutes (once; the owner can still choose Never afterwards)
    // owner's rule (1 Dec 2026): cashiers and managers sell only with an open shift; the owner always can
    if (!st.shiftRuleV2) {
      st.requireShift = true
      st.shiftRuleV2 = true
    }
    if (!st.lockDefault5) {
      if (!st.autoLockMin) st.autoLockMin = 5
      st.lockDefault5 = true
    }
    // cash only moves inside an open shift (every role); big manual discounts need a manager
    if (st.cashNeedsShift === undefined) st.cashNeedsShift = true
    if (st.discountPinPct === undefined) st.discountPinPct = 20
    // the registered business shown on every receipt (the owner can change it in Settings)
    if (!st.companyName) st.companyName = LEGAL_NAME
    if (!st.ssmNo) st.ssmNo = LEGAL_SSM
    // receipts follow each till's screen language unless the owner picked one (an old default forced English)
    if (!st.receiptLangV2) {
      if (st.receiptLang === 'en') st.receiptLang = ''
      st.receiptLangV2 = true
    }
  }
  // taxes saved before the 0–100 % rule are switched off (the owner sees why in Settings)
  for (const t of db.taxes || [])
    if (!(Number(t.rate) >= 0 && Number(t.rate) <= 100)) {
      t.enabled = false
      t.badRate = true
    }
  db.damaged = db.damaged || []
  db.purchaseOrders = db.purchaseOrders || []
  db.transfers = db.transfers || []
  db.timecards = db.timecards || []
  db.counters = db.counters || { po: 1, to: 1 }
  return db
}

// Names typed for items, categories and discounts are kept in capital letters
export const upper = (t) => (t == null ? t : String(t).toUpperCase())
export const nameCase = (db, t) => (db.settings?.upperNames === false ? t : upper(t))
