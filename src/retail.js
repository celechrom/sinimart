// ---------- Retail rules: units, promotions, credit, expiry, audit, price history ----------
import { r2, uid, isoDay } from './lib'
import { stockOf } from './model'

// ----- units of measure (pieces, cartons, packs) -----
// Stock is always counted in the base unit (PCS). Extra units: { id, name, qty, price, cost, barcode }
export const baseUnit = (item) => item?.unitName || 'PCS'
export function unitsOf(item) {
  return [{ id: 'base', name: baseUnit(item), qty: 1, price: item.price, barcode: item.barcode }, ...(item.units || [])]
}
export function fmtQty(item, qty) {
  const q = Number(qty) || 0
  const big = [...(item?.units || [])].filter((u) => u.qty > 1).sort((a, b) => b.qty - a.qty)[0]
  if (!big || Math.abs(q) < big.qty) return `${r2(q)} ${baseUnit(item)}`
  const sign = q < 0 ? '-' : ''
  const a = Math.abs(q), n = Math.floor(a / big.qty), rest = r2(a - n * big.qty)
  return `${sign}${n} ${big.name}${rest ? ` + ${rest} ${baseUnit(item)}` : ''}`
}
// barcode / SKU lookup across items and their carton/pack units
export function findCode(items, code) {
  const c = String(code || '').trim(); if (!c) return null
  for (const it of items) {
    if ((it.barcode && it.barcode === c) || it.barcodes?.includes(c)) return { item: it, unit: null }
    for (const u of it.units || []) if (u.barcode && u.barcode === c) return { item: it, unit: u }
  }
  const lc = c.toLowerCase()
  const bySku = items.find((i) => i.sku && i.sku.toLowerCase() === lc)
  return bySku ? { item: bySku, unit: null } : null
}

// ----- low stock per shop -----
export const lowLevel = (item, storeId) => (item.lowBy?.[storeId] ?? '') !== '' && item.lowBy?.[storeId] != null ? Number(item.lowBy[storeId]) : Number(item.lowStock) || 0

// ----- cash detection (any payment type named cash / tunai) -----
export const isCash = (t) => /cash|tunai/i.test(String(t || ''))

// ----- promotions -----
// { id, name, type: 'multibuy'|'price'|'percent', itemIds, categoryIds, qty, price, percent,
//   start, end (YYYY-MM-DD), days [0-6], storeIds, memberOnly, active }
export function promoState(p, now = new Date()) {
  if (p.active === false) return 'off'
  const today = isoDay(now)
  if (p.start && today < p.start) return 'scheduled'
  if (p.end && today > p.end) return 'ended'
  if (p.days?.length && !p.days.includes(now.getDay())) return 'not today'
  return 'active'
}
export function activePromos(db, { storeId, member, now = new Date() } = {}) {
  return (db.promotions || []).filter((p) => promoState(p, now) === 'active' && (!p.storeIds?.length || p.storeIds.includes(storeId)) && (!p.memberOnly || member))
}
function eligible(p, item, items) {
  if (!item) return false
  const parent = item.parentId ? items[item.parentId] : null
  if (p.itemIds?.includes(item.id) || (parent && p.itemIds?.includes(parent.id))) return true
  const cat = (parent || item).categoryId
  return !!(cat && p.categoryIds?.includes(cat))
}
// Returns per-line promo discount + the promotions used
export function applyPromos(lines, db, ctx) {
  const promos = activePromos(db, ctx)
  const res = lines.map(() => ({ amount: 0, promo: null }))
  if (!promos.length) return { perLine: res, used: [] }
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  // 1) promo price / percent — best one per line
  lines.forEach((l, k) => {
    if (l.noPromo) return
    const it = items[l.itemId]
    const gross = l.price * l.qty
    for (const p of promos) {
      if (p.type === 'multibuy' || !eligible(p, it, items)) continue
      let d = 0
      if (p.type === 'percent') d = gross * (Number(p.percent) || 0) / 100
      else if (p.type === 'price' && (l.unitQty || 1) === 1 && Number(p.price) < l.price) d = (l.price - Number(p.price)) * l.qty
      if (d > res[k].amount) res[k] = { amount: d, promo: p }
    }
  })
  // 2) multi-buy (e.g. 2 FOR RM5), on piece lines without another promo; items can be mixed
  for (const p of promos.filter((x) => x.type === 'multibuy')) {
    const n = Math.max(1, Math.floor(Number(p.qty) || 0)), X = Number(p.price) || 0
    const units = []
    lines.forEach((l, k) => { if (!l.noPromo && !res[k].promo && (l.unitQty || 1) === 1 && eligible(p, items[l.itemId], items)) for (let i = 0; i < Math.floor(l.qty); i++) units.push({ k, price: l.price }) })
    const sets = Math.floor(units.length / n)
    if (!sets) continue
    const used = units.slice(0, sets * n)
    const full = used.reduce((a, u) => a + u.price, 0)
    const disc = full - sets * X
    if (disc <= 0) continue
    for (const u of used) { res[u.k].amount += disc * (u.price / full); res[u.k].promo = p }
  }
  const usedMap = {}
  res.forEach((r) => { if (r.promo && r.amount > 0) { usedMap[r.promo.id] ??= { id: r.promo.id, name: r.promo.name, amount: 0 }; usedMap[r.promo.id].amount += r.amount } })
  return { perLine: res.map((r) => ({ amount: r2(r.amount), promo: r.promo ? { id: r.promo.id, name: r.promo.name } : null })), used: Object.values(usedMap).map((u) => ({ ...u, amount: r2(u.amount) })) }
}
export function promoPriceFor(db, item, storeId, price) {
  const items = Object.fromEntries(db.items.map((i) => [i.id, i]))
  let best = null
  for (const p of activePromos(db, { storeId, member: false })) {
    if (!eligible(p, item, items)) continue
    if (p.type === 'price' && Number(p.price) < price) best = { label: p.name, price: Number(p.price) }
    if (p.type === 'percent') { const v = r2(price * (1 - p.percent / 100)); if (!best || v < best.price) best = { label: p.name, price: v } }
    if (p.type === 'multibuy') best = best || { label: `${p.qty} FOR RM${Number(p.price).toFixed(2)}`, multi: true }
  }
  return best
}

// ----- customer credit (hutang): balance = sum of the credit ledger -----
export function balanceOf(db, customerId) {
  return r2((db.creditTx || []).filter((t) => t.customerId === customerId).reduce((a, t) => a + (t.type === 'payment' ? -t.amount : t.amount), 0))
}
export function addCredit(d, tx) { d.creditTx = d.creditTx || []; d.creditTx.push({ id: uid('ct_'), at: Date.now(), ...tx, amount: r2(tx.amount) }) }

// ----- expiry dates: received batches; what is left is worked out first-expiry-first-out -----
export function batchesLeft(db, itemId, storeId) {
  const item = db.items.find((i) => i.id === itemId)
  let left = Math.max(0, stockOf(item, storeId))
  const all = (db.batches || []).filter((b) => b.itemId === itemId && b.storeId === storeId).sort((a, b) => (b.expiry > a.expiry ? 1 : -1))
  const out = []
  for (const b of all) { if (left <= 0) break; const q = Math.min(left, b.qty); left -= q; out.push({ ...b, left: r2(q) }) }
  return out.sort((a, b) => (a.expiry > b.expiry ? 1 : -1))
}
export function addBatch(d, { itemId, storeId, expiry, qty, source }) {
  if (!expiry || !(qty > 0)) return
  d.batches = d.batches || []
  d.batches.push({ id: uid('b_'), itemId, storeId, expiry, qty: r2(qty), receivedAt: Date.now(), source: source || '' })
}
export const daysTo = (iso) => Math.ceil((new Date(iso + 'T23:59:59') - Date.now()) / 86400000)

// ----- audit log (voids, deletions, overrides, no-sale) -----
// Every entry is stamped with the shift that was open at its shop, so running totals can count one shift only (round 5)
export function logAudit(d, e) {
  d.auditLog = d.auditLog || []
  const sh = e.storeId ? (d.shifts || []).find((x) => !x.closedAt && x.storeId === e.storeId) : null
  d.auditLog.push({ id: uid('au_'), at: Date.now(), ...(sh ? { shiftId: sh.id } : {}), ...e })
}

// ----- price & cost history + "print new tags" queue -----
export function recordPrice(d, { itemId, field, old, value, by, source, storeId }) {
  if (old === value || (old == null && value == null)) return
  d.priceHistory = d.priceHistory || []
  d.priceHistory.push({ id: uid('ph_'), at: Date.now(), itemId, field, old: old ?? null, value: value ?? null, by: by || null, source: source || '', storeId: storeId || null })
  if (field === 'price') queueTag(d, itemId)
}
export function queueTag(d, itemId) {
  d.tagQueue = d.tagQueue || []
  const i = d.tagQueue.findIndex((t) => t.id === itemId)
  if (i >= 0) d.tagQueue[i] = { ...d.tagQueue[i], at: Date.now() }
  else d.tagQueue.push({ id: itemId, at: Date.now() })
}
// After receiving at a new cost: alert when margin falls under target, with a price that keeps the old margin
export function costAlert(d, item, oldCost, newCost) {
  if (!(newCost > oldCost * 1.02) || !item.price) return
  const target = Number(d.settings.targetMargin) || 20
  const oldMargin = oldCost && item.price ? 1 - oldCost / item.price : target / 100
  const margin = Math.max(oldMargin, target / 100)
  const suggested = roundPrice(newCost / (1 - margin), d.settings.priceRounding || '0.10')
  d.priceAlerts = (d.priceAlerts || []).filter((a) => a.id !== item.id)
  d.priceAlerts.push({ id: item.id, at: Date.now(), oldCost, newCost, price: item.price, suggested })
}
export function roundPrice(v, mode = '0.10') {
  if (mode === 'none') return r2(v)
  if (mode === '.90' || mode === '.99' || mode === '.50') { const f = Number('0' + mode); const n = Math.floor(v); const c = n + f; return r2(c >= v ? c : c + 1) }
  const step = Number(mode) || 0.1
  return r2(Math.ceil(v / step - 1e-9) * step)
}
