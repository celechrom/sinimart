// A made-up shop the size of the real one, for speed tests. No real names, prices or sales.
// Sizes follow the live shops in Dec 2026: about 5,400 items, 400 receipts and 1,350 stock moves a day.
import '../unit/resolve.mjs'
const { seedDb } = await import('../../src/core/data.js')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const WORDS = [
  'MILO',
  'NESCAFE',
  'MAGGI',
  'KARI',
  'AYAM',
  'SUSU',
  'TEH',
  'KOPI',
  'BISKUT',
  'COKLAT',
  'ROTI',
  'GULA',
  'GARAM',
  'BERAS',
  'MINYAK',
  'SABUN',
  'SYAMPU',
  'UBAT',
  'GIGI',
  'TISU',
  'AIR',
  'JUS',
  'OREN',
  'EPAL',
  'MANGGA',
  'ORIGINAL',
  'PEDAS',
  'MANIS',
  'KECIL',
  'BESAR',
  'CLASSIC',
  'GOLD',
  'MINI',
  'MAX',
  'FRESH',
  'COOL',
]
const SIZES = ['50G', '100G', '250G', '500G', '1KG', '200ML', '330ML', '500ML', '1L', '1.5L', '6S', '12S', '24S']

export function shopData({ days = 7, items = 5400, perDay = 400, seed = 7 } = {}) {
  const rnd = rng(seed),
    pick = (a) => a[Math.floor(rnd() * a.length)],
    id = (p) => p + Math.floor(rnd() * 1e12).toString(36)
  const db = seedDb()
  const stores = db.stores.map((s) => s.id),
    now = Date.UTC(2026, 11, 13, 12)
  db.categories = Array.from({ length: 40 }, (_, k) => ({ id: 'c_' + k, name: 'CATEGORY ' + k, color: null }))
  db.employees = Array.from({ length: 10 }, (_, k) => ({
    id: 'e_' + k,
    name: 'STAFF ' + k,
    pinHash: 'x'.repeat(64),
    roleId: k ? 'r_cashier' : 'r_owner',
    storeIds: [],
  }))
  db.items = Array.from({ length: items }, (_, k) => {
    const price = Math.ceil(rnd() * 60) / 2
    return {
      id: 'i_' + k.toString(36) + id(''),
      name: `${pick(WORDS)} ${pick(WORDS)} ${pick(WORDS)} ${pick(SIZES)}`,
      categoryId: 'c_' + (k % 40),
      description: '',
      price,
      cost: Math.round(price * 70) / 100,
      sku: '2612' + String(13000000 + k),
      barcode: '955' + String(1000000000 + Math.floor(rnd() * 8999999999)),
      barcodes: [],
      trackStock: true,
      lowStock: 5,
      soldBy: 'each',
      taxIds: [],
      color: null,
      available: true,
      stockBy: Object.fromEntries(stores.map((s) => [s, Math.floor(rnd() * 60)])),
      priceBy: rnd() < 0.2 ? { [stores[1]]: price + 0.5 } : {},
      supplierIds: [],
      updatedAt: now,
      ...(k % 12 === 0
        ? { units: [{ id: 'u' + k, name: 'CTN', qty: 24, price: price * 22, barcode: '1955' + String(100000000 + k) }] }
        : {}),
    }
  })
  const n = days * perDay
  db.receipts = []
  db.stockMoves = []
  db.auditLog = []
  db.activityLog = []
  for (let k = 0; k < n; k++) {
    const date = now - (n - k) * ((days * 86400000) / n),
      storeId = rnd() < 0.78 ? stores[1] : stores[0],
      emp = 'e_' + Math.floor(rnd() * 10)
    const lines = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
      const it = db.items[Math.floor(rnd() * items)],
        qty = 1 + Math.floor(rnd() * 2)
      return {
        itemId: it.id,
        name: it.name,
        price: it.price,
        qty,
        cost: it.cost,
        gross: it.price * qty,
        net: it.price * qty,
        discountTotal: 0,
        taxIds: [],
      }
    })
    const total = lines.reduce((a, l) => a + l.net, 0)
    const rid = id('r_')
    db.receipts.push({
      id: rid,
      no: 'AB1-' + String(k).padStart(5, '0'),
      date,
      type: 'sale',
      refundOf: null,
      lines,
      subtotal: total,
      discountTotal: 0,
      promos: [],
      taxIncluded: 0,
      taxAdded: 0,
      taxBreak: [],
      total,
      rounding: 0,
      costTotal: lines.reduce((a, l) => a + l.cost * l.qty, 0),
      discountIds: [],
      customerId: null,
      employeeId: emp,
      payments: [{ type: 'Cash', amount: total }],
      change: 0,
      pointsEarned: 0,
      pointsRedeemed: 0,
      ticketName: '',
      shiftId: 'sh_' + Math.floor(k / 200),
      refunded: false,
      note: '',
      storeId,
      log: [
        { at: date - 20000, by: emp, type: 'create' },
        ...lines.map((l) => ({ at: date - 10000, by: emp, type: 'add', name: l.name, qty: l.qty, price: l.price })),
        { at: date, by: emp, type: 'pay', total, payments: [{ type: 'Cash', amount: total }] },
      ],
    })
    for (const l of lines)
      db.stockMoves.push({
        id: id('m_'),
        date,
        itemId: l.itemId,
        storeId,
        qty: -l.qty,
        reason: 'Sale',
        note: '#AB1-' + String(k).padStart(5, '0'),
        by: emp,
      })
    // deliveries, transfers and counts make stock moves too (the live shops have about 3.4 moves per receipt)
    for (let x = rnd() < 0.4 ? 2 : 1; x > 0; x--)
      db.stockMoves.push({
        id: id('m_'),
        date,
        itemId: db.items[Math.floor(rnd() * items)].id,
        storeId,
        qty: 6,
        reason: 'Received',
        note: 'INV',
        by: emp,
      })
    if (k % 3 === 0)
      db.auditLog.push({
        id: id('a_'),
        at: date,
        type: 'void_item',
        storeId,
        employeeId: emp,
        detail: 'ITEM x1',
        amount: 2.5,
        ticket: null,
      })
    if (k % 2 === 0)
      db.activityLog.push({
        id: id('al_'),
        at: date,
        coll: 'items',
        area: 'Item',
        action: 'changed',
        recordId: lines[0].itemId,
        name: lines[0].name,
        storeId: null,
        by: emp,
        byName: 'STAFF',
        changes: [{ f: 'price', from: '2.50', to: '3.00' }],
      })
  }
  // tags waiting to be printed after a round of price changes (the queue holds the item's id and when it changed)
  db.tagQueue = Array.from({ length: 1250 }, (_, k) => ({ id: db.items[k].id, at: now - k * 1000 }))
  db.salePages = [
    {
      id: 'sp_1',
      name: 'FAST',
      cols: 7,
      rows: 5,
      storeId: null,
      tiles: Object.fromEntries(Array.from({ length: 30 }, (_, k) => [k, { kind: 'item', id: db.items[k * 150].id }])),
    },
  ]
  // promotions as a shop runs them: this week's price on some items, a percentage on two categories, a multi-buy,
  // and an old one that has ended. (With any promotion on the list the till asks for each tile's promotion price.)
  db.promotions = [
    {
      id: 'pr_1',
      name: 'HARGA MINGGU INI',
      type: 'price',
      price: 1.5,
      itemIds: db.items.slice(0, 40).map((i) => i.id),
      categoryIds: [],
    },
    { id: 'pr_2', name: 'JIMAT 10%', type: 'percent', percent: 10, itemIds: [], categoryIds: ['c_3', 'c_17'] },
    {
      id: 'pr_3',
      name: '2 FOR RM5',
      type: 'multibuy',
      qty: 2,
      price: 5,
      itemIds: db.items.slice(100, 160).map((i) => i.id),
      categoryIds: [],
    },
    {
      id: 'pr_4',
      name: 'RAYA LAMA',
      type: 'percent',
      percent: 20,
      itemIds: [],
      categoryIds: ['c_5'],
      start: '2026-10-01',
      end: '2026-10-31',
    },
  ]
  db.settings.demo = false
  db._stamp = 's_bench'
  return db
}
