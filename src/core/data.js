// The shop data on this device: an empty shop, bringing older data up to date, SKUs for new items.
import { DEFAULT_STORES, LEGAL_NAME, LEGAL_SSM } from './shops'
import { upper } from './valid'
import { DEFAULT_ROLES } from './perms'
// (bringing saved data up to date touches what the till's shelves and the payment types keep)
import { fitShelves } from '../sales/shelf'
import { payKind } from '../money/payKinds'

export const STORAGE_KEY = 'sinimart-pos-v1'
// Saved data is brought up to date here at every start, in place. What that changes is NOT saved by itself: the first
// save after a start writes only what differs from what was read (useSharedDb.js, persist.shapeOf), and a record
// tidied in place is the same object before and after. So a step added here must be one of these:
//  - tidying that gives the same result at every start (a missing field filled in, a name put in capitals). The device
//    may keep the record in its old shape for a long time; it is tidied again each start, and saved in its tidy shape
//    the next time the record itself changes.
//  - a step that must run only ONCE, or whose result depends on the moment (a new id, the time, a counter): it marks
//    itself in the settings (`settings.<name>V<n> = true`). When a part that is not a list was changed at a start,
//    the first save after it is the whole copy, as it was after every start before 19 Dec 2026.
// A whole list added or replaced is always saved. tests/unit/speed.test.mjs holds these steps to it.
export function migrate(db) {
  const base = seedDb()
  for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k]
  const { demo: _demo, ...baseSettings } = base.settings // eslint-disable-line no-unused-vars
  db.settings = { ...baseSettings, ...db.settings }
  if (db.taxes.some((t) => t.id === 't_sst') && !db.items.some((i) => (i.taxIds || []).includes('t_sst')))
    db.taxes = db.taxes.filter((t) => t.id !== 't_sst')
  return migrateMulti(db)
}
// Every item gets an automatic SKU: yymmdd (the day it was added) + a 6-digit running number — e.g. 261201000042.
// Items that already have a SKU keep it. The running number carries on from the highest one in use.
export function autoSkus(d) {
  const items = d?.items
  if (!items || !items.some((i) => !i.sku)) return false
  let max = 0
  for (const i of items) if (/^\d{12}$/.test(String(i.sku || ''))) max = Math.max(max, Number(String(i.sku).slice(6)))
  const now = new Date(),
    p = (n) => String(n).padStart(2, '0')
  const ymd = p(now.getFullYear() % 100) + p(now.getMonth() + 1) + p(now.getDate())
  for (const i of items) if (!i.sku) i.sku = ymd + String(++max).padStart(6, '0')
  return true
}
// A new, empty shop
// No made-up items, customers or sales: the owner sets a PIN on first start (Login),
// then adds items, staff and customers — or downloads them from the cloud.
export function seedDb() {
  const db = {
    settings: {
      storeName: 'Sini Mart',
      address: '',
      phone: '',
      currency: 'RM',
      receiptHeader: 'Thank you for shopping with us!',
      receiptFooter: 'Goods sold are not returnable without receipt.',
      cashRounding: 0.05,
      loyaltyEnabled: true,
      loyaltyPercent: 1,
      pointValue: 0.01,
      paymentTypes: ['Cash', 'Card', 'DuitNow QR'],
      openTicketsEnabled: true,
      predefinedTickets: ['Counter 1', 'Counter 2', 'Delivery', 'Phone order'],
      requireShift: true,
      nextReceiptNo: 1,
      darkMode: false,
      demo: false,
    },
    categories: [],
    items: [],
    taxes: [],
    discounts: [],
    customers: [],
    suppliers: [],
    employees: [{ id: 'e_owner', name: 'Owner', pin: '', role: 'owner' }],
    receipts: [],
    openTickets: [],
    shifts: [],
    stockMoves: [],
    receivings: [],
    ocrAliases: {},
  }
  return migrateMulti(db)
}
export const needsSetup = (db) => !db.employees.some((e) => e.pin || e.pinHash)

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
