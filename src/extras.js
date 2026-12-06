// ---------- More retail rules: extra barcodes, bundles, price levels, vouchers,
// exchanges, sales speed, shift summary, owner alerts, accounting export ----------
import { r2, uid, money, fmtDT, fmtDate, isoDay, startOfDay, addDays, toCsv } from './lib'
import { addStock, stockOf, storeName } from './model'
import { fetchT } from './net'
import { isCash, lowLevel } from './retail'
import { latestDb } from './live'
import { readJson, writeJson, savedNames, forget } from './device'

// ----- barcodes: main + extra barcodes (same product, different packaging / supplier) -----
export const codesOf = (item) => [item?.barcode, ...(item?.barcodes || [])].filter(Boolean)
export const parseCodes = (text) => [...new Set(String(text || '').split(/[\s,;|]+/).map((x) => x.trim()).filter(Boolean))]

// ----- bundles / hampers: selling one takes each component out of stock -----
export const isBundle = (item) => !!item?.bundle?.length
export function bundleAvail(db, item, storeId) {
  if (!isBundle(item)) return null
  let n = Infinity
  for (const c of item.bundle) {
    const ci = db.items.find((i) => i.id === c.itemId)
    if (!ci || !ci.trackStock) continue
    n = Math.min(n, Math.floor(stockOf(ci, storeId) / (Number(c.qty) || 1)))
  }
  return n === Infinity ? null : Math.max(0, n)
}
export function bundleCost(db, item) {
  return r2((item.bundle || []).reduce((a, c) => a + (db.items.find((i) => i.id === c.itemId)?.cost || 0) * (Number(c.qty) || 1), 0))
}
export const lineCost = (db, l) => {
  const it = db.items.find((i) => i.id === l.itemId)
  if (!it) return r2(l.cost || 0)
  return r2((isBundle(it) ? bundleCost(db, it) : it.cost || 0) * (l.unitQty || 1))
}
// Stock change for one sold / returned line. qty > 0 sold, qty < 0 returned.
// sign = -1 for a sale (stock goes down by qty), +1 for a refund of qty.
// Returns the ids of items whose stock changed.
export function stockForLine(d, l, storeId, { date = Date.now(), note = '', by = null, sign = -1, reason = 'Sale' } = {}) {
  const it = d.items.find((i) => i.id === l.itemId)
  if (!it) return []
  const base = r2(l.qty * (l.unitQty || 1))
  const out = []
  const move = (item, q, why) => {
    addStock(item, storeId, q)
    d.stockMoves.push({ id: uid('m_'), date, itemId: item.id, storeId, qty: q, reason: why, note, by })
    out.push(item.id)
  }
  const why = sign < 0 && base < 0 ? 'Exchange return' : reason
  if (isBundle(it)) {
    for (const c of it.bundle) {
      const ci = d.items.find((i) => i.id === c.itemId)
      if (ci?.trackStock) move(ci, r2(sign * base * (Number(c.qty) || 1)), why + ' (bundle)')
    }
  } else if (it.trackStock) move(it, r2(sign * base), why)
  return out
}

// ----- price levels (e.g. WHOLESALE): customers or a ticket can use their own price list -----
export const levelsOf = (db) => db.settings.priceLevels || []
export function levelPrice(item, levelId) {
  if (!levelId || !item) return null
  const v = item.levelPrices?.[levelId]
  return v === undefined || v === null || v === '' ? null : Number(v)
}

// ----- gift vouchers: balance = value + sum of the voucher ledger (redemptions are negative) -----
export const VOUCHER = 'Voucher'
export function voucherBalance(db, v) {
  if (!v) return 0
  return r2(Number(v.value) + (db.voucherTx || []).filter((t) => t.voucherId === v.id).reduce((a, t) => a + t.amount, 0))
}
export function findVoucher(db, code) {
  const c = String(code || '').trim().toUpperCase()
  return (db.vouchers || []).find((v) => v.code === c) || null
}
export function voucherState(db, v, now = Date.now()) {
  if (!v) return 'not found'
  if (v.void) return 'cancelled'
  if (v.expiry && isoDay(now) > v.expiry) return 'expired'
  if (voucherBalance(db, v) <= 0.004) return 'used up'
  return 'active'
}
export function newVoucherCode(db) {
  for (;;) {
    const c = 'GV' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
    if (!findVoucher(db, c)) return c
  }
}
export function addVoucherTx(d, tx) { d.voucherTx = d.voucherTx || []; d.voucherTx.push({ id: uid('vt_'), at: Date.now(), ...tx, amount: r2(tx.amount) }) }

// ----- sales speed (from the stock history, so bundles count too) -----
export function soldQty(db, itemId, storeId, days) {
  const since = Date.now() - days * 86400000
  let q = 0
  for (const m of db.stockMoves) {
    if (m.itemId !== itemId || m.date < since) continue
    if (storeId && storeId !== 'all' && m.storeId !== storeId) continue
    if (/^Sale|^Refund|^Exchange return/.test(m.reason || '')) q -= m.qty
  }
  return r2(Math.max(0, q))
}
export function lastSold(db, itemId, storeId) {
  let t = 0
  for (const m of db.stockMoves) if (m.itemId === itemId && m.qty < 0 && /^Sale/.test(m.reason || '') && (!storeId || storeId === 'all' || m.storeId === storeId) && m.date > t) t = m.date
  return t || null
}
// days of stock left at the current selling speed (null = not selling)
export function daysLeft(stock, sold, days) {
  const perDay = sold / days
  if (perDay <= 0) return null
  return Math.max(0, Math.round(stock / perDay))
}

// ----- shift summary (cash drawer) -----
export const DENOMS = [100, 50, 20, 10, 5, 1, 0.5, 0.2, 0.1, 0.05]
export function summarizeShift(db, sh) {
  const rec = db.receipts.filter((r) => r.shiftId === sh.id)
  const cashOf = (r) => r.payments.filter((p) => isCash(p.type)).reduce((a, p) => a + p.amount, 0)
  // cash in vs cash given back (a return without a receipt is a sale with negative cash: it is a refund)
  const cashSales = r2(rec.reduce((a, r) => a + Math.max(0, cashOf(r)), 0))
  const cashRefunds = r2(rec.reduce((a, r) => a + Math.max(0, -cashOf(r)), 0))
  const payIn = r2(sh.moves.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0))
  const payOut = r2(sh.moves.filter((x) => x.kind === 'out').reduce((a, x) => a + x.amount, 0))
  const expected = r2(sh.startCash + cashSales - cashRefunds + payIn - payOut)
  const byPay = {}
  for (const r of rec) for (const p of r.payments) byPay[p.type] = r2((byPay[p.type] || 0) + p.amount)
  const net = r2(rec.reduce((a, r) => a + r.subtotal - r.discountTotal, 0))
  const gross = r2(rec.filter((r) => r.type === 'sale').reduce((a, r) => a + r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0), 0))
  const returns = r2(-rec.reduce((a, r) => a + (r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0)), 0))
  const disc = r2(rec.reduce((a, r) => a + r.discountTotal, 0))
  const tax = r2(rec.reduce((a, r) => a + r.taxAdded + r.taxIncluded, 0))
  const rounding = r2(rec.reduce((a, r) => a + (Number(r.rounding) || 0), 0))
  return { cashSales, cashRefunds, payIn, payOut, expected, byPay, net, gross, returns, disc, tax, rounding, count: rec.filter((r) => r.type === 'sale').length }
}
export function shiftText(db, sh) {
  const s = db.settings, m = (n) => money(n, s), x = summarizeShift(db, sh)
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  const L = [`${storeName(db, sh.storeId)} — shift ${sh.closedAt ? 'closed' : 'report'}`, `${fmtDT(sh.openedAt)}${sh.closedAt ? ' → ' + fmtDT(sh.closedAt) : ''} · ${emp(sh.closedBy || sh.openedBy)}`, '',
    `Net sales: ${m(x.net)} (${x.count} receipts)`, ...Object.entries(x.byPay).map(([k, v]) => `  ${k}: ${m(v)}`), '',
    `Expected cash: ${m(x.expected)}`]
  if (sh.closedAt) { const diff = r2(sh.actualCash - x.expected); L.push(`Counted cash: ${m(sh.actualCash)}`, `Difference: ${diff > 0 ? '+' : ''}${m(diff)}${Math.abs(diff) >= 0.01 ? ' ⚠️' : ' ✅'}`) }
  return L.join('\n')
}

// ----- owner alerts by Telegram and/or WhatsApp (CallMeBot) -----
// settings.telegram = { token, chatId, shift, lowStock, refunds, noSale, crash }  (the on/off switches live here)
// settings.whatsapp = { phone, apikey }
const TGQ = 'sinimart-tg-queue'
const tgOn = (s) => !!(s?.telegram?.token && s?.telegram?.chatId)
const waOn = (s) => !!(s?.whatsapp?.phone && s?.whatsapp?.apikey)
export function alertsOn(db, kind) { const s = db?.settings; return !!((tgOn(s) || waOn(s)) && (kind === 'test' || s.telegram?.[kind] !== false)) }
export async function sendTelegram(token, chatId, text) {
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`
  const body = new URLSearchParams({ chat_id: String(chatId), text: String(text).slice(0, 4000), disable_web_page_preview: 'true' })
  try {
    const r = await fetchT(url, { method: 'POST', body })
    const j = await r.json().catch(() => null)
    if (j && j.ok === false) throw new Error(j.description || 'Telegram refused the message')
    return true
  } catch (e) {
    if (e.name === 'TimedOut' || /refused|chat not found|unauthorized|bot was blocked|Bad Request/i.test(e.message || '')) throw e
    // the browser may hide the answer; send anyway (fire and forget)
    await fetchT(url, { method: 'POST', body, mode: 'no-cors' })
    return true
  }
}
// CallMeBot (free, to your own number). The browser can't read its answer, so this is fire-and-forget.
export async function sendWhatsApp(phone, apikey, text) {
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(String(phone).replace(/[^+\d]/g, ''))}&apikey=${encodeURIComponent(apikey)}&text=${encodeURIComponent(String(text).slice(0, 1500))}`
  await fetchT(url, { mode: 'no-cors' })
  return true
}
async function sendOne(s, item) {
  const ch = typeof item === 'string' ? 'tg' : item.ch, msg = typeof item === 'string' ? item : item.msg
  if (ch === 'wa') { if (waOn(s)) await sendWhatsApp(s.whatsapp.phone, s.whatsapp.apikey, msg) } else if (tgOn(s)) await sendTelegram(s.telegram.token, s.telegram.chatId, msg)
}
const queue = () => readJson(TGQ, [])
const saveQueue = (q) => writeJson(TGQ, q.slice(-50))
let flushingAlerts = false
export async function flushAlerts(db) {
  const s = db?.settings; if (flushingAlerts || (!tgOn(s) && !waOn(s))) return
  const q = queue(); if (!q.length || navigator.onLine === false) return
  flushingAlerts = true
  try {
    for (const it of q) {
      try { await sendOne(s, it) } catch { continue } // stays queued for the next try
      // take out only what was sent: new alerts may have joined the queue meanwhile
      const now = queue(), sent = JSON.stringify(it), i = now.findIndex((x) => JSON.stringify(x) === sent)
      if (i >= 0) { now.splice(i, 1); saveQueue(now) }
    }
  } finally { flushingAlerts = false }
}
// the data store could not reach the cloud for a while
export function tellSyncStalled(app, { db, pending, minutes, why, device, shopId }) {
  const shop = app === 'pos' ? db?.stores?.find((s) => s.id === shopId)?.name : null
  notify(db, 'sync', `☁️ ${app === 'pos' ? 'Till' : 'Back Office'} ${device}${shop ? ' at ' + shop : ''}: ${pending} change${pending > 1 ? 's' : ''} not saved to the cloud for ${minutes} minutes${why ? ` (${why})` : ''}. They are safe on the device. Open it and check the internet, then Settings → Cloud sync.`)
}
export function notify(db, kind, text) {
  if (!alertsOn(db, kind)) return
  const s = db.settings
  const msg = `🟠 ${s.storeName || 'Sini Mart'}\n${text}`
  const items = [...(tgOn(s) ? [{ ch: 'tg', msg }] : []), ...(waOn(s) ? [{ ch: 'wa', msg }] : [])]
  if (navigator.onLine === false) { saveQueue([...queue(), ...items]); return }
  for (const it of items) sendOne(s, it).catch(() => saveQueue([...queue(), it]))
}
// retry waiting alerts when the internet returns, and every few minutes (a send can fail while "online")
if (typeof window !== 'undefined') {
  const retry = () => { try { const db = latestDb(); if (db) flushAlerts(db) } catch { /* */ } }
  window.addEventListener('online', retry)
  setInterval(retry, 5 * 60000)
}
// low stock: each item once a day per shop
export function lowStockAlert(db, itemIds, storeId) {
  if (!alertsOn(db, 'lowStock') || !itemIds.length) return
  const key = 'sinimart-low-sent-' + isoDay(Date.now())
  const sent = readJson(key, {})
  const rows = []
  for (const id of new Set(itemIds)) {
    const it = db.items.find((i) => i.id === id)
    if (!it?.trackStock) continue
    const q = stockOf(it, storeId)
    if (q > lowLevel(it, storeId) || sent[id + storeId]) continue
    sent[id + storeId] = 1
    rows.push(`• ${it.name}: ${q <= 0 ? 'OUT OF STOCK' : q + ' left'}`)
  }
  if (!rows.length) return
  writeJson(key, sent)
  for (const k of savedNames()) if (/low-sent-/.test(k) && !k.endsWith(isoDay(Date.now()))) forget(k) // earlier days
  notify(db, 'lowStock', `📦 Low stock at ${storeName(db, storeId)}\n${rows.join('\n')}`)
}
export function daySummaryText(db, storeIds, day = Date.now()) {
  const s = db.settings, m = (n) => money(n, s)
  const a = startOfDay(day).getTime(), b = addDays(a, 1).getTime()
  const L = [`📊 Sales ${fmtDate(a)}`]
  let tot = 0, totN = 0
  for (const id of storeIds) {
    const rec = db.receipts.filter((r) => r.storeId === id && r.date >= a && r.date < b)
    const net = r2(rec.reduce((x, r) => x + r.subtotal - r.discountTotal, 0))
    const n = rec.filter((r) => r.type === 'sale').length
    tot += net; totN += n
    L.push(`${storeName(db, id)}: ${m(net)} · ${n} receipts`)
  }
  if (storeIds.length > 1) L.push(`TOTAL: ${m(tot)} · ${totN} receipts`)
  return L.join('\n')
}

// ----- accounting export (monthly) -----
export function dailySalesRows(db, receipts, payTypes) {
  const by = {}
  for (const r of receipts) {
    const k = isoDay(r.date) + '|' + r.storeId
    const x = (by[k] ??= { day: isoDay(r.date), storeId: r.storeId, receipts: 0, gross: 0, returns: 0, disc: 0, net: 0, rounding: 0, total: 0, cost: 0, pay: {} })
    if (r.type === 'sale') x.receipts++
    for (const l of r.lines) { if (r.type === 'refund' || l.qty < 0) x.returns += -l.gross; else x.gross += l.gross }
    x.disc += r.discountTotal; x.net += r.subtotal - r.discountTotal; x.rounding += r.rounding || 0; x.total += r.total; x.cost += r.costTotal || 0
    for (const p of r.payments) x.pay[p.type] = (x.pay[p.type] || 0) + p.amount
  }
  return Object.values(by).sort((a, b) => (a.day + a.storeId > b.day + b.storeId ? 1 : -1)).map((x) => ({ ...x, payTypes }))
}
export function dailySalesCsv(db, rows) {
  const types = [...new Set([...(db.settings.paymentTypes || []), ...rows.flatMap((r) => Object.keys(r.pay))])]
  return toCsv([['Date', 'Shop', 'Receipts', 'Gross sales', 'Returns & refunds', 'Discounts', 'Net sales', 'Rounding', 'Total collected', ...types, 'Cost of goods', 'Gross profit'],
    ...rows.map((x) => [x.day, storeName(db, x.storeId), x.receipts, r2(x.gross), r2(x.returns), r2(x.disc), r2(x.net), r2(x.rounding), r2(x.total), ...types.map((t) => r2(x.pay[t] || 0)), r2(x.cost), r2(x.net - x.cost)])])
}
export function purchaseRows(db, a, b, storeId) {
  const rows = []
  const inShop = (id) => !storeId || storeId === 'all' || id === storeId
  for (const r of db.receivings || []) {
    if (r.status !== 'accepted' || !(r.acceptedAt >= a && r.acceptedAt < b) || !inShop(r.storeId)) continue
    const amt = r2((r.rows || []).filter((x) => x.include && x.itemId).reduce((s, x) => s + (Number(x.stockQty) || 0) * (Number(x.unitCost) || 0), 0))
    rows.push({ date: isoDay(r.acceptedAt), storeId: r.storeId, supplier: r.supplier || '', ref: r.invoiceNo || '', source: 'Invoice scan', amount: r.total ? r2(r.total) : amt })
  }
  for (const po of db.purchaseOrders || []) {
    if (!inShop(po.storeId)) continue
    for (const h of po.history || []) {
      if (!(h.at >= a && h.at < b) || /^Invoice/.test(h.note || '')) continue
      const amt = r2((h.lines || []).reduce((s, g) => { const l = po.lines.find((x) => x.itemId === g.itemId); return s + (l ? (g.qty / (l.unitQty || 1)) * (Number(l.cost) || 0) : 0) }, 0))
      rows.push({ date: isoDay(h.at), storeId: po.storeId, supplier: po.supplier, ref: po.no, source: 'Purchase order', amount: amt })
    }
  }
  return rows.sort((x, y) => (x.date > y.date ? 1 : -1))
}
