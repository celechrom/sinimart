// ---------- Data layer: persistence, seed data, calculations ----------
import { migrateMulti } from './model'
import { applyPromos } from './retail'
export const STORAGE_KEY = 'sinimart-pos-v1'

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3)

export const TILE_COLORS = ['#ff7518', '#e53935', '#d81b60', '#8e24aa', '#3949ab', '#1e88e5', '#00897b', '#43a047', '#7cb342', '#fdd835', '#6d4c41', '#757575']

export function loadDb() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return migrate(JSON.parse(raw))
  } catch { /* storage unavailable */ }
  return seedDb()
}
export function saveDb(db) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); return true } catch { return false }
}
// POS and Back Office are separate apps sharing one store. When the other app
// (another tab/window on this device) saves, reload our copy.
export function onExternalChange(cb) {
  const h = (e) => { if (e.key === STORAGE_KEY && e.newValue) { try { cb(migrate(JSON.parse(e.newValue))) } catch { /* ignore */ } } }
  window.addEventListener('storage', h)
  return () => window.removeEventListener('storage', h)
}
export function migrate(db) {
  const base = seedDb(true)
  for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k]
  const { demo: _demo, ...baseSettings } = base.settings // eslint-disable-line no-unused-vars
  db.settings = { ...baseSettings, ...db.settings }
  if (db.taxes.some((t) => t.id === 't_sst') && !db.items.some((i) => (i.taxIds || []).includes('t_sst'))) db.taxes = db.taxes.filter((t) => t.id !== 't_sst')
  return migrateMulti(db)
}

// ---------- Money ----------
export const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
export function money(n, settings) {
  const cur = settings?.currency ?? 'RM'
  const v = Number(n || 0)
  const s = Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (v < 0 ? '-' : '') + cur + ' ' + s
}
export function roundCash(amount, step) {
  if (!step) return r2(amount)
  return r2(Math.round(amount / step) * step)
}

// ---------- Ticket calculation ----------
// line: { key, itemId, name, price, qty, discountIds:[], taxIds:[], cost }
// ctx: { storeId, now } — promotions for that shop are applied automatically
export function calcTicket(ticket, db, ctx = {}) {
  const discMap = Object.fromEntries(db.discounts.map((d) => [d.id, d]))
  const taxMap = Object.fromEntries(db.taxes.map((t) => [t.id, t]))
  const promo = applyPromos(ticket.lines, db, { storeId: ctx.storeId ?? ticket.storeId, member: !!ticket.customerId, now: ctx.now })
  const lines = ticket.lines.map((l, k) => {
    const gross = r2(l.price * l.qty)
    const pd = promo.perLine[k]
    let net = gross - pd.amount
    let ld = pd.amount
    for (const id of l.discountIds || []) {
      const d = discMap[id]; if (!d) continue
      const v = d.type === 'percent' ? net * d.value / 100 : Math.min(net, d.value * l.qty)
      ld += v; net -= v
    }
    return { ...l, gross, lineDiscount: r2(ld), promoDiscount: pd.amount, promo: pd.promo, net1: net }
  })
  const subtotal = r2(lines.reduce((s, l) => s + l.gross, 0))
  const afterLine = lines.reduce((s, l) => s + l.net1, 0)
  let remaining = afterLine
  let ticketDisc = 0
  for (const id of ticket.discountIds || []) {
    const d = discMap[id]; if (!d) continue
    const v = d.type === 'percent' ? remaining * d.value / 100 : Math.min(remaining, d.value)
    ticketDisc += v; remaining -= v
  }
  const pts = Math.max(0, Math.min(remaining, ticket.pointsRedeemed || 0))
  ticketDisc += pts; remaining -= pts
  // exchanges can make the ticket negative (customer gets money back)
  const ratio = afterLine !== 0 ? remaining / afterLine : 1
  let taxIncluded = 0, taxAdded = 0
  const taxBreak = {}
  const out = lines.map((l) => {
    const net = l.net1 * ratio
    const taxes = (l.taxIds || []).map((id) => taxMap[id]).filter((t) => t && t.enabled !== false)
    const inclRate = taxes.filter((t) => t.inclusive).reduce((s, t) => s + t.rate, 0)
    const base = inclRate ? net / (1 + inclRate / 100) : net
    for (const t of taxes) {
      const v = base * t.rate / 100
      taxBreak[t.id] = (taxBreak[t.id] || 0) + v
      if (t.inclusive) taxIncluded += v; else taxAdded += v
    }
    return { ...l, net: r2(net), discountTotal: r2(l.gross - net) }
  })
  const discountTotal = r2(lines.reduce((s, l) => s + l.lineDiscount, 0) + ticketDisc)
  const total = r2(remaining + taxAdded)
  return {
    lines: out, subtotal, discountTotal, taxIncluded: r2(taxIncluded), taxAdded: r2(taxAdded),
    taxBreak: Object.entries(taxBreak).map(([id, v]) => ({ id, name: taxMap[id]?.name, rate: taxMap[id]?.rate, inclusive: taxMap[id]?.inclusive, amount: r2(v) })),
    total, qty: lines.reduce((s, l) => s + l.qty, 0), promos: promo.used,
  }
}

// ---------- Dates ----------
export const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const fmtDate = (d) => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
export const fmtTime = (d) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
export const fmtDT = (d) => fmtDate(d) + ', ' + fmtTime(d)
export const isoDay = (d) => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` }

// ---------- CSV ----------
export function downloadFile(name, text, type = 'text/csv') {
  // Inside the Sini Mart Android app: save straight to the device's Downloads folder
  try { if (window.SiniMartNative?.saveFile) { window.SiniMartNative.saveFile(name, String(text), type); return } } catch { /* fall back */ }
  const blob = new Blob([text], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
// WhatsApp link (Malaysian numbers: 012-345 6789 → 60123456789)
export const waNumber = (phone) => String(phone || '').replace(/\D/g, '').replace(/^0/, '60')
export const waLink = (phone, text) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`
// open WhatsApp / email / maps outside the app (Android app: in their own apps)
export function openExternal(url) {
  try { if (window.SiniMartNative?.openUrl) { window.SiniMartNative.openUrl(url); return } } catch { /* fall back */ }
  const w = window.open(url, '_blank', 'noopener')
  if (!w) location.href = url
}
export function toCsv(rows) {
  return rows.map((r) => r.map((c) => {
    const s = String(c ?? '')
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
  }).join(',')).join('\n')
}
// CSV or tab-separated (pasted from Excel / Google Sheets)
export function parseTable(text) {
  const t = String(text || '').replace(/^\ufeff/, '')
  const first = t.split(/\r?\n/)[0] || ''
  if (first.includes('\t')) return t.split(/\r?\n/).map((l) => l.split('\t').map((c) => c.replace(/^"(.*)"$/, '$1'))).filter((r) => r.some((c) => c.trim() !== ''))
  if (!first.includes(',') && first.includes(';')) return parseCsv(t.replace(/;/g, ','))
  return parseCsv(t)
}
export function parseCsv(text) {
  const rows = []; let row = []; let cur = ''; let q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++ }
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === ',') { row.push(cur); cur = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cur); rows.push(row); row = []; cur = ''
    } else cur += c
  }
  if (cur || row.length) { row.push(cur); rows.push(row) }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

// ---------- Seed ----------
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647 }

export function seedDb(empty = false) {
  const cats = [
    { id: 'c_drink', name: 'Drinks', color: '#1e88e5' },
    { id: 'c_snack', name: 'Snacks', color: '#ff7518' },
    { id: 'c_grocery', name: 'Groceries', color: '#43a047' },
    { id: 'c_dairy', name: 'Dairy & Bakery', color: '#fdd835' },
    { id: 'c_house', name: 'Household', color: '#8e24aa' },
    { id: 'c_care', name: 'Personal Care', color: '#d81b60' },
    { id: 'c_fresh', name: 'Fresh (by weight)', color: '#7cb342' },
  ]
  const I = (id, name, categoryId, price, cost, stock, barcode, extra = {}) => ({
    id, name, categoryId, price, cost, sku: id.toUpperCase().replace('I_', 'SM-'), barcode,
    trackStock: true, stock, lowStock: 10, soldBy: 'each', taxIds: [], color: null, available: true, ...extra,
  })
  const items = [
    I('i_1001', 'Mineral Water 1.5L', 'c_drink', 1.9, 1.1, 120, '9556001000011'),
    I('i_1002', 'Cola Can 320ml', 'c_drink', 2.5, 1.5, 96, '9556001000028'),
    I('i_1003', 'Isotonic Drink 500ml', 'c_drink', 2.8, 1.7, 80, '9556001000035'),
    I('i_1004', 'Iced Lemon Tea 450ml', 'c_drink', 2.6, 1.5, 60, '9556001000042'),
    I('i_1005', 'Chocolate Malt 1kg', 'c_drink', 21.9, 17.2, 24, '9556001000059'),
    I('i_1006', '3-in-1 Coffee 20s', 'c_drink', 13.5, 10.1, 30, '9556001000066'),
    I('i_1007', 'Instant Noodles Curry 5s', 'c_snack', 5.4, 4.0, 70, '9556001000073'),
    I('i_1008', 'Potato Chips 60g', 'c_snack', 3.5, 2.2, 55, '9556001000080'),
    I('i_1009', 'Chocolate Bar', 'c_snack', 2.9, 1.8, 8, '9556001000097'),
    I('i_1010', 'Cream Crackers 400g', 'c_snack', 6.2, 4.6, 40, '9556001000103'),
    I('i_1011', 'Peanuts 150g', 'c_snack', 4.5, 3.0, 35, '9556001000110'),
    I('i_1012', 'Rice 5kg', 'c_grocery', 18.9, 15.5, 25, '9556001000127'),
    I('i_1013', 'Cooking Oil 2kg', 'c_grocery', 13.4, 11.2, 18, '9556001000134'),
    I('i_1014', 'Sugar 1kg', 'c_grocery', 2.85, 2.5, 6, '9556001000141'),
    I('i_1015', 'Wheat Flour 1kg', 'c_grocery', 2.7, 2.1, 22, '9556001000158'),
    I('i_1016', 'Soy Sauce 640ml', 'c_grocery', 5.9, 4.1, 20, '9556001000165'),
    I('i_1017', 'Eggs Grade A (10s)', 'c_dairy', 5.2, 4.3, 30, '9556001000172'),
    I('i_1018', 'White Bread 600g', 'c_dairy', 4.4, 3.4, 15, '9556001000189'),
    I('i_1019', 'Fresh Milk 1L', 'c_dairy', 7.9, 6.0, 20, '9556001000196'),
    I('i_1020', 'Butter 250g', 'c_dairy', 11.5, 9.0, 4, '9556001000202'),
    I('i_1021', 'Dish Soap 900ml', 'c_house', 6.5, 4.4, 26, '9556001000219'),
    I('i_1022', 'Laundry Powder 2kg', 'c_house', 17.9, 13.5, 14, '9556001000226'),
    I('i_1023', 'Facial Tissue 4x', 'c_house', 9.9, 7.0, 28, '9556001000233'),
    I('i_1024', 'Toothpaste 175g', 'c_care', 7.2, 5.0, 22, '9556001000240'),
    I('i_1025', 'Shampoo 400ml', 'c_care', 14.9, 10.8, 12, '9556001000257'),
    I('i_1026', 'Bath Soap 3x', 'c_care', 5.5, 3.6, 18, '9556001000264'),
    I('i_1027', 'Bananas', 'c_fresh', 5.0, 3.2, 40, '2100001000003', { soldBy: 'weight' }),
    I('i_1028', 'Onions', 'c_fresh', 6.0, 4.0, 30, '2100002000002', { soldBy: 'weight' }),
    I('i_1029', 'Plastic Bag', 'c_house', 0.2, 0.05, 0, '', { trackStock: false }),
    I('i_1030', 'Top-up / Misc', 'c_house', null, 0, 0, '', { trackStock: false }),
  ]
  const taxes = []
  const suppliers = [
    { id: 'sp_1', name: 'Borneo Wholesale Sdn Bhd', phone: '', note: '' },
    { id: 'sp_2', name: 'Kedai Runcit Supplies', phone: '', note: '' },
  ]
  const discounts = [
    { id: 'd_5', name: 'Member 5%', type: 'percent', value: 5 },
    { id: 'd_10', name: 'Promo 10%', type: 'percent', value: 10 },
    { id: 'd_rm1', name: 'RM1 off', type: 'amount', value: 1 },
  ]
  const employees = [
    { id: 'e_owner', name: 'Owner', pin: '1234', role: 'owner' },
    { id: 'e_manager', name: 'Manager', pin: '2222', role: 'manager' },
    { id: 'e_cashier', name: 'Cashier 1', pin: '1111', role: 'cashier' },
  ]
  const customers = [
    { id: 'cu_1', name: 'Aisyah Rahman', phone: '012-3456789', email: '', points: 42, visits: 0, spent: 0, note: '', createdAt: Date.now() },
    { id: 'cu_2', name: 'Tan Wei Ming', phone: '017-2223344', email: '', points: 15, visits: 0, spent: 0, note: '', createdAt: Date.now() },
    { id: 'cu_3', name: 'Ravi Kumar', phone: '019-8877665', email: '', points: 0, visits: 0, spent: 0, note: '', createdAt: Date.now() },
  ]
  const db = {
    settings: {
      storeName: 'Sini Mart', address: 'Your store address here', phone: '', currency: 'RM',
      receiptHeader: 'Thank you for shopping with us!', receiptFooter: 'Goods sold are not returnable without receipt.',
      cashRounding: 0.05, loyaltyEnabled: true, loyaltyPercent: 1, pointValue: 0.01,
      paymentTypes: ['Cash', 'Card', 'DuitNow QR', 'E-wallet'], openTicketsEnabled: true,
      predefinedTickets: ['Counter 1', 'Counter 2', 'Delivery', 'Phone order'],
      requireShift: false, nextReceiptNo: 1, darkMode: false, demo: !empty,
    },
    categories: cats, items, taxes, discounts, employees, customers, suppliers,
    receipts: [], openTickets: [], shifts: [], stockMoves: [],
    receivings: [], ocrAliases: {},
  }
  migrateMulti(db)
  if (!empty) {
    // demo stock in the other two shops
    db.items.forEach((i, k) => { if (i.trackStock) { const s1 = i.stockBy.st_1; i.stockBy.st_2 = Math.round(s1 * (0.5 + (k % 5) / 10)); i.stockBy.st_3 = Math.round(s1 * (0.3 + (k % 3) / 10)) } })
    seedSales(db)
  }
  return db
}

function seedSales(db) {
  const rand = rng(20261129)
  const today = startOfDay(new Date())
  const sellable = db.items.filter((i) => i.price != null)
  let no = 1
  for (let d = 45; d >= 1; d--) {
    const day = addDays(today, -d)
    const weekend = [0, 6].includes(day.getDay())
    const n = Math.floor((weekend ? 22 : 14) + rand() * 12)
    for (let k = 0; k < n; k++) {
      const hour = 8 + Math.floor(Math.pow(rand(), 0.8) * 14)
      const when = new Date(day); when.setHours(hour, Math.floor(rand() * 60))
      const cnt = 1 + Math.floor(rand() * 4)
      const lines = []
      for (let j = 0; j < cnt; j++) {
        const it = sellable[Math.floor(rand() * sellable.length)]
        if (lines.find((l) => l.itemId === it.id)) continue
        const qty = it.soldBy === 'weight' ? r2(0.3 + rand() * 1.5) : 1 + Math.floor(rand() * 2)
        lines.push({ key: uid(), itemId: it.id, name: it.name, price: it.price, cost: it.cost, qty, discountIds: [], taxIds: [] })
      }
      const discountIds = rand() < 0.08 ? ['d_5'] : []
      const customerId = rand() < 0.15 ? db.customers[Math.floor(rand() * db.customers.length)].id : null
      const t = calcTicket({ lines, discountIds }, db)
      const type = rand() < 0.55 ? 'Cash' : rand() < 0.6 ? 'DuitNow QR' : 'Card'
      const total = type === 'Cash' ? roundCash(t.total, 0.05) : t.total
      db.receipts.push(buildReceipt({
        no: no++, date: when.getTime(), lines: t.lines, calc: t, discountIds, customerId,
        employeeId: rand() < 0.7 ? 'e_cashier' : 'e_owner', payments: [{ type, amount: total }],
        rounding: r2(total - t.total), change: 0, pointsEarned: 0, pointsRedeemed: 0,
        storeId: rand() < 0.45 ? 'st_1' : rand() < 0.6 ? 'st_2' : 'st_3',
      }))
      if (customerId) {
        const c = db.customers.find((x) => x.id === customerId); c.visits++; c.spent = r2(c.spent + total)
      }
    }
  }
  db.settings.nextReceiptNo = no
}

export function buildReceipt({ no, date, lines, calc, discountIds, customerId, employeeId, payments, rounding, change, pointsEarned, pointsRedeemed, ticketName, shiftId, storeId, type = 'sale', refundOf = null, note = '', extra = {} }) {
  const costTotal = r2(lines.reduce((s, l) => s + (l.cost || 0) * l.qty, 0))
  return {
    id: uid('r_'), no: String(no).padStart(5, '0'), date, type, refundOf,
    lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, price: l.price, qty: l.qty, cost: l.cost || 0, gross: l.gross, net: l.net, discountTotal: l.discountTotal || 0, ...(l.comment ? { comment: l.comment } : {}), ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}), ...(l.promo ? { promo: l.promo.name } : {}), ...(l.returnOf ? { returnOf: l.returnOf } : {}), ...(l.levelName ? { level: l.levelName } : {}), ...(l.addedBy ? { addedBy: l.addedBy, addedAt: l.addedAt } : {}) })),
    subtotal: calc.subtotal, discountTotal: calc.discountTotal, promos: calc.promos || [], taxIncluded: calc.taxIncluded, taxAdded: calc.taxAdded, taxBreak: calc.taxBreak,
    total: r2(calc.total + (rounding || 0)), rounding: rounding || 0, costTotal,
    discountIds: discountIds || [], customerId, employeeId, payments, change: change || 0,
    pointsEarned: pointsEarned || 0, pointsRedeemed: pointsRedeemed || 0, ticketName: ticketName || '', shiftId: shiftId || null,
    refunded: false, note, storeId: storeId || null, ...extra,
  }
}
