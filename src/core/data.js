// The shop data on this device: an empty shop, bringing older data up to date, SKUs for new items.
import { migrateMulti } from './model'

export const STORAGE_KEY = 'sinimart-pos-v1'
export function migrate(db) {
  const base = seedDb()
  for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k]
  const { demo: _demo, ...baseSettings } = base.settings // eslint-disable-line no-unused-vars
  db.settings = { ...baseSettings, ...db.settings }
  if (db.taxes.some((t) => t.id === 't_sst') && !db.items.some((i) => (i.taxIds || []).includes('t_sst')))
    db.taxes = db.taxes.filter((t) => t.id !== 't_sst')
  return migrateMulti(db)
}
// Money
// Round to sen the way people do: half a sen goes away from zero for refunds too (-17.595 → -17.60),
// and 1.005 → 1.01 even though the computer stores it as 1.00499999…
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
