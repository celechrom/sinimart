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
  const base = seedDb()
  for (const k of Object.keys(base)) if (db[k] === undefined) db[k] = base[k]
  const { demo: _demo, ...baseSettings } = base.settings // eslint-disable-line no-unused-vars
  db.settings = { ...baseSettings, ...db.settings }
  if (db.taxes.some((t) => t.id === 't_sst') && !db.items.some((i) => (i.taxIds || []).includes('t_sst'))) db.taxes = db.taxes.filter((t) => t.id !== 't_sst')
  return migrateMulti(db)
}

// ---------- Money ----------
// Round to sen the way people do: half a sen goes away from zero for refunds too (-17.595 → -17.60),
// and 1.005 → 1.01 even though the computer stores it as 1.00499999…
// Every item gets an automatic SKU: yymmdd (the day it was added) + a 6-digit running number — e.g. 261201000042.
// Items that already have a SKU keep it. The running number carries on from the highest one in use.
export function autoSkus(d) {
  const items = d?.items
  if (!items || !items.some((i) => !i.sku)) return false
  let max = 0
  for (const i of items) if (/^\d{12}$/.test(String(i.sku || ''))) max = Math.max(max, Number(String(i.sku).slice(6)))
  const now = new Date(), p = (n) => String(n).padStart(2, '0')
  const ymd = p(now.getFullYear() % 100) + p(now.getMonth() + 1) + p(now.getDate())
  for (const i of items) if (!i.sku) i.sku = ymd + String(++max).padStart(6, '0')
  return true
}
export const r2 = (n) => { const v = Number(n) || 0; const a = Math.round(parseFloat((Math.abs(v) * 100).toPrecision(12))) / 100; return v < 0 && a ? -a : a }
export function money(n, settings) {
  const cur = settings?.currency ?? 'RM'
  const v = Number(n || 0)
  const s = Math.abs(v).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (v < 0 ? '-' : '') + cur + ' ' + s
}
// Contact checks (bug report M15): a phone needs 7–15 digits and only + - ( ) and spaces; email needs name@domain.tld
export const phoneOk = (v) => !String(v || '').trim() || (/^[+\d\s()-]+$/.test(String(v).trim()) && (String(v).replace(/\D/g, '').length >= 7) && String(v).replace(/\D/g, '').length <= 15)
// L6: say what is wrong with a phone number (letters vs too short / too long)
export const phoneMsg = (v) => { const t = String(v || '').trim(); const n = t.replace(/\D/g, '').length; return !/^[+\d\s()-]+$/.test(t) ? 'Use digits only, e.g. 012-345 6789' : n < 7 ? 'Too short — a phone number has at least 7 digits' : 'Too long — at most 15 digits' }
export const emailOk = (v) => !String(v || '').trim() || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim())

// Limits for prices typed at the counter (bug report M7): above BIG_AMOUNT the cashier confirms
export const MAX_PRICE = 99999.99
export const BIG_AMOUNT = 5000
// Prices are stored in sen (2 decimals); null/'' stays null (variable price)
export const cleanPrice = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : r2(Number(v)))

export function roundCash(amount, step) {
  if (!step) return r2(amount)
  const a = Math.abs(r2(amount)), v = r2(Math.round(parseFloat((a / step).toPrecision(12))) * step)
  return amount < 0 && v ? -v : v
}

// ---------- Ticket calculation ----------
// line: { key, itemId, name, price, qty, discountIds:[], taxIds:[], cost }
// ctx: { storeId, now } — promotions for that shop are applied automatically
export function calcTicket(ticket, db, ctx = {}) {
  const discMap = Object.fromEntries(db.discounts.map((d) => [d.id, d]))
  const taxMap = Object.fromEntries(db.taxes.map((t) => [t.id, t]))
  const promo = applyPromos(ticket.lines, db, { storeId: ctx.storeId ?? ticket.storeId, member: !!ticket.customerId, now: ctx.now })
  // Discounts never make a line or the ticket go below zero (H4): percentages stop at 100%,
  // and returned items (negative lines, exchanges) are never discounted again (M16).
  const pct = (d) => Math.min(100, Math.max(0, Number(d.value) || 0))
  const amt = (d) => Math.max(0, Number(d.value) || 0)
  const lines = ticket.lines.map((l, k) => {
    const gross = r2(l.price * l.qty)
    const pd = promo.perLine[k]
    let net = gross - pd.amount
    let ld = pd.amount
    if (l.qty > 0) for (const id of l.discountIds || []) {
      const d = discMap[id]; if (!d || net <= 0) continue
      const v = d.type === 'percent' ? net * pct(d) / 100 : Math.min(net, amt(d) * l.qty)
      ld += v; net -= v
    }
    return { ...l, gross, lineDiscount: r2(ld), promoDiscount: pd.amount, promo: pd.promo, net1: net }
  })
  const subtotal = r2(lines.reduce((s, l) => s + l.gross, 0))
  const saleBase = lines.reduce((s, l) => s + (l.qty > 0 ? Math.max(0, l.net1) : 0), 0)
  const returned = lines.reduce((s, l) => s + (l.qty > 0 ? 0 : l.net1), 0)
  let remaining = saleBase
  let ticketDisc = 0
  for (const id of ticket.discountIds || []) {
    const d = discMap[id]; if (!d || remaining <= 0) continue
    const v = d.type === 'percent' ? remaining * pct(d) / 100 : Math.min(remaining, amt(d))
    ticketDisc += v; remaining -= v
  }
  const pts = Math.max(0, Math.min(remaining, ticket.pointsRedeemed || 0))
  ticketDisc += pts; remaining -= pts
  // ticket discounts are shared over the items being bought; returned items keep their value
  const ratio = saleBase > 0 ? remaining / saleBase : 1
  let taxIncluded = 0, taxAdded = 0
  const taxBreak = {}
  const out = lines.map((l) => {
    const net = l.qty > 0 ? Math.max(0, l.net1) * ratio : l.net1
    // M3 (round 4): only valid taxes (0–100 %), and never more than 100 % on one item in total
    let room = 100
    const taxes = (l.taxIds || []).map((id) => taxMap[id]).filter((t) => t && t.enabled !== false && Number(t.rate) >= 0 && Number(t.rate) <= 100).filter((t) => { if (t.rate > room) return false; room -= t.rate; return true })
    const inclRate = taxes.filter((t) => t.inclusive).reduce((s, t) => s + t.rate, 0)
    const base = inclRate ? net / (1 + inclRate / 100) : net
    for (const t of taxes) {
      const v = base * t.rate / 100
      taxBreak[t.id] = (taxBreak[t.id] || 0) + v
      if (t.inclusive) taxIncluded += v; else taxAdded += v
    }
    return { ...l, net: r2(net), discountTotal: r2(l.gross - r2(net)) }
  })
  remaining += returned
  // M9: every figure is rounded once and adds up exactly: the lines' nets sum to the ticket,
  // and subtotal − discounts = ticket (any leftover sen goes on the biggest line being bought)
  const exact = r2(remaining)
  const diff = r2(exact - out.reduce((s, l) => s + l.net, 0))
  if (diff) { const big = out.filter((l) => l.qty > 0).sort((x, y) => y.net - x.net)[0] || out[0]; if (big) { big.net = r2(big.net + diff); big.discountTotal = r2(big.gross - big.net) } }
  const discountTotal = r2(subtotal - exact)
  const total = r2(exact + taxAdded)
  return {
    lines: out, subtotal, discountTotal, taxIncluded: r2(taxIncluded), taxAdded: r2(taxAdded),
    taxBreak: Object.entries(taxBreak).map(([id, v]) => ({ id, name: taxMap[id]?.name, rate: taxMap[id]?.rate, inclusive: taxMap[id]?.inclusive, amount: r2(v) })),
    total, qty: lines.reduce((s, l) => s + l.qty, 0), promos: promo.used, pointsUsed: r2(pts),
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
    let s = String(c ?? '')
    // a typed name like =HYPERLINK(...) must not run as a formula in Excel (L15); numbers stay numbers
    if (typeof c === 'string' && /^[=+\-@\t\r]/.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = "'" + s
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

// ---------- A new, empty shop ----------
// No made-up items, customers or sales: the owner sets a PIN on first start (Login),
// then adds items, staff and customers — or downloads them from the cloud.
export function seedDb() {
  const db = {
    settings: {
      storeName: 'Sini Mart', address: '', phone: '', currency: 'RM',
      receiptHeader: 'Thank you for shopping with us!', receiptFooter: 'Goods sold are not returnable without receipt.',
      cashRounding: 0.05, loyaltyEnabled: true, loyaltyPercent: 1, pointValue: 0.01,
      paymentTypes: ['Cash', 'Card', 'DuitNow QR', 'E-wallet'], openTicketsEnabled: true,
      predefinedTickets: ['Counter 1', 'Counter 2', 'Delivery', 'Phone order'],
      requireShift: true, nextReceiptNo: 1, darkMode: false, demo: false,
    },
    categories: [], items: [], taxes: [], discounts: [], customers: [], suppliers: [],
    employees: [{ id: 'e_owner', name: 'Owner', pin: '', role: 'owner' }],
    receipts: [], openTickets: [], shifts: [], stockMoves: [], receivings: [], ocrAliases: {},
  }
  return migrateMulti(db)
}
export const needsSetup = (db) => !db.employees.some((e) => e.pin || e.pinHash)

// H1: the next local receipt number, read from the freshest data and never one that is already used
export function takeReceiptNo(d) {
  const used = new Set((d.receipts || []).map((r) => String(r.no)))
  let n = Math.max(1, Math.floor(Number(d.settings.nextReceiptNo) || 1))
  while (used.has(String(n).padStart(5, '0')) || used.has(String(n))) n++
  d.settings.nextReceiptNo = n + 1
  return String(n).padStart(5, '0')
}

export function buildReceipt({ no, date, lines, calc, discountIds, customerId, employeeId, payments, rounding, change, pointsEarned, pointsRedeemed, ticketName, shiftId, storeId, type = 'sale', refundOf = null, note = '', extra = {} }) {
  const costTotal = r2(lines.reduce((s, l) => s + (l.cost || 0) * l.qty, 0))
  return {
    id: uid('r_'), no: String(no).padStart(5, '0'), date, type, refundOf,
    lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, price: l.price, qty: l.qty, cost: l.cost || 0, gross: l.gross, net: l.net, discountTotal: l.discountTotal || 0, ...(l.comment ? { comment: l.comment } : {}), ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}), ...(l.promo ? { promo: l.promo.name } : {}), ...(l.returnOf ? { returnOf: l.returnOf } : {}), ...(l.levelName ? { level: l.levelName } : {}), ...(l.addedBy ? { addedBy: l.addedBy, addedAt: l.addedAt } : {}), ...(l.key ? { key: l.key } : {}) })),
    subtotal: calc.subtotal, discountTotal: calc.discountTotal, promos: calc.promos || [], taxIncluded: calc.taxIncluded, taxAdded: calc.taxAdded, taxBreak: calc.taxBreak,
    total: r2(calc.total + (rounding || 0)), rounding: rounding || 0, costTotal,
    discountIds: discountIds || [], customerId, employeeId, payments, change: change || 0,
    pointsEarned: pointsEarned || 0, pointsRedeemed: pointsRedeemed || 0, ticketName: ticketName || '', shiftId: shiftId || null,
    refunded: false, note, storeId: storeId || null, ...extra,
  }
}

// '2027-12-01' (stored dates) shown like every other date: '01 Dec 2027' (L14)
export const fmtIso = (iso) => (iso ? fmtDate(new Date(String(iso).slice(0, 10) + 'T12:00:00')) : '')
