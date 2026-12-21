// Matches parsed invoice rows to items in the catalogue.
// Order of evidence: barcode > SKU/supplier code > learned alias > fuzzy name.
import { normText } from './parse'

const STOP = new Set([
  'fd',
  'new',
  'can',
  'the',
  'and',
  'of',
  'for',
  'with',
  'pcs',
  'pc',
  'ctn',
  'ctns',
  'carton',
  'box',
  'pkt',
  'pack',
  'bag',
  'x',
  'nos',
  'unit',
  'units',
])
// common Malay/English shorthand on supplier invoices
const SYN = {
  gula: 'sugar',
  pasir: 'sugar',
  susu: 'milk',
  segar: 'fresh',
  telur: 'eggs',
  beras: 'rice',
  minyak: 'oil',
  masak: 'cooking',
  roti: 'bread',
  air: 'water',
  mineral: 'water',
  kopi: 'coffee',
  teh: 'tea',
  inst: 'instant',
  noodle: 'noodles',
  mee: 'noodles',
  choc: 'chocolate',
  coklat: 'chocolate',
  biskut: 'crackers',
  sabun: 'soap',
  tisu: 'tissue',
  ubat: 'toothpaste',
  gigi: 'toothpaste',
  bwg: 'onions',
  bawang: 'onions',
  pisang: 'bananas',
  tepung: 'flour',
  kicap: 'soy',
  mentega: 'butter',
  kerepek: 'chips',
  crisps: 'chips',
}

// "24 x 250ml", "4x6x250ml" → "250ml": the carton multiplier is not part of the product name
const PACKMULT = /\b\d+\s*x\s*(?:\d+\s*x\s*)?(?=\d+(?:\.\d+)?\s*(?:ml|l|g|kg|gm)\b)/gi
function tokens(s) {
  return normText(String(s).replace(PACKMULT, ''))
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map((w) => SYN[w] || w)
}
function trigrams(s) {
  const t = '  ' + normText(s).replace(/ /g, '  ') + '  '
  const set = new Set()
  for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3))
  return set
}
function lev(a, b) {
  if (a === b) return 0
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j]
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = tmp
    }
  }
  return dp[b.length]
}
function tokSim(a, b) {
  if (a === b) return 1
  if (/^\d/.test(a) || /^\d/.test(b)) {
    // sizes like 320ml / 1 5l must match closely
    return a.replace(/[^0-9]/g, '') === b.replace(/[^0-9]/g, '') && a.replace(/[0-9]/g, '') === b.replace(/[0-9]/g, '')
      ? 1
      : 0
  }
  if (a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a))) return 0.85
  const d = lev(a, b)
  const r = 1 - d / Math.max(a.length, b.length)
  return r >= 0.75 ? r : 0
}
export function nameScore(a, b) {
  const A = tokens(a),
    B = tokens(b)
  if (!A.length || !B.length) return 0
  const best = (x, Y) => Math.max(0, ...Y.map((y) => tokSim(x, y)))
  const sa = A.reduce((s, x) => s + best(x, B), 0) / A.length
  const sb = B.reduce((s, y) => s + best(y, A), 0) / B.length
  const tokenScore = (2 * sa * sb) / (sa + sb || 1)
  const ta = trigrams(a),
    tb = trigrams(b)
  let inter = 0
  for (const g of ta) if (tb.has(g)) inter++
  const tri = (2 * inter) / (ta.size + tb.size || 1)
  return 0.65 * tokenScore + 0.35 * tri
}

// returns { itemId, score, how, candidates:[{itemId,score}] }
export function matchRow(row, db, supplierName = '') {
  const items = db.items
  if (row.barcode) {
    const it = items.find((i) => (i.barcode && i.barcode === row.barcode) || i.barcodes?.includes(row.barcode))
    if (it) return { itemId: it.id, score: 1, how: 'barcode', candidates: [{ itemId: it.id, score: 1 }] }
    // carton / pack barcode → that item, with the carton size as pack size
    for (const i of items) {
      const u = (i.units || []).find((x) => x.barcode && x.barcode === row.barcode)
      if (u)
        return { itemId: i.id, score: 1, how: 'barcode', packSize: u.qty, candidates: [{ itemId: i.id, score: 1 }] }
    }
  }
  if (row.code) {
    const c = row.code.toLowerCase()
    const it = items.find(
      (i) => (i.sku || '').toLowerCase() === c || (i.supplierCodes || []).some((x) => x.toLowerCase() === c),
    )
    if (it) return { itemId: it.id, score: 0.98, how: 'code', candidates: [{ itemId: it.id, score: 0.98 }] }
  }
  const key = normText(row.desc)
  const aliases = db.ocrAliases || {}
  const exact = aliases[normText(supplierName) + '|' + key] || aliases['*|' + key]
  if (exact && items.some((i) => i.id === exact.itemId))
    return {
      itemId: exact.itemId,
      score: 0.97,
      how: 'learned',
      packSize: exact.packSize,
      byPieces: !!exact.byPieces,
      candidates: [{ itemId: exact.itemId, score: 0.97 }],
    }
  // fuzzy against item names and previously learned supplier wordings
  const scores = new Map()
  for (const it of items)
    scores.set(it.id, Math.max(nameScore(row.desc, it.name), row.alt ? nameScore(row.alt, it.name) : 0))
  for (const [k, a] of Object.entries(aliases)) {
    const s = nameScore(row.desc, k.split('|')[1]) * 0.95
    if (s > (scores.get(a.itemId) || 0)) scores.set(a.itemId, s)
  }
  const candidates = [...scores.entries()]
    .map(([itemId, score]) => ({ itemId, score: Math.round(score * 100) / 100 }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
  const top = candidates[0]
  // ambiguous when the runner-up is nearly as good
  const margin = top && candidates[1] ? top.score - candidates[1].score : 1
  if (top && top.score >= 0.5)
    return { itemId: top.itemId, score: margin < 0.05 ? Math.min(top.score, 0.6) : top.score, how: 'name', candidates }
  return { itemId: null, score: top?.score || 0, how: 'none', candidates }
}

export const MATCH_OK = 0.8 // auto-accepted (green)

const COMMON_PACKS = [6, 10, 12, 20, 24, 30, 36, 48]
// Decide units-per-invoice-line using the item's current unit cost as a sanity check.
export function inferPack(row, item, learnedPack) {
  const base = learnedPack || row.packSize || 1
  if (!item || !row.unitPrice || !item.cost) return { packSize: base, priceOk: null }
  const options = [
    ...(learnedPack ? [[learnedPack, 0]] : []),
    ...(item.units || []).map((u) => [Number(u.qty), 0.005]),
    [row.packSize || 1, 0],
    [1, 0.02],
    ...(row.packHints || []).map((p) => [p, 0.01]),
    ...COMMON_PACKS.map((p) => [p, 0.12]),
  ]
  let best = null
  for (const [p, pen] of options) {
    const dev = Math.abs(row.unitPrice / p - item.cost) / item.cost
    if (dev <= 0.35 && (!best || dev + pen < best.s)) best = { p, s: dev + pen }
  }
  return best ? { packSize: best.p, priceOk: true } : { packSize: base, priceOk: false }
}

// header { supplier, invoiceNo, date, total } + rows { desc, code, barcode, qty, unitPrice, amount, packSize, packHints } → draft
export function draftFromRows(header, rows, db) {
  const known = (db.suppliers || []).find((s) => normText(s.name) === normText(header.supplier))
  const supplier = known ? known.name : header.supplier
  const out = rows.map((row, i) => {
    const r = fromTotal(row) // (the usual-cost check and the pack guess use the cost that comes to the total)
    const m = matchRow(r, db, supplier)
    const item = db.items.find((x) => x.id === m.itemId)
    const byPieces = !!m.byPieces
    const { packSize, priceOk } = byPieces ? { packSize: 1, priceOk: null } : inferPack(r, item, m.packSize)
    return makeRow({
      ...r,
      byPieces,
      pieces: '',
      key: 'r' + i + '_' + Date.now().toString(36),
      itemId: m.itemId,
      score: m.score,
      how: m.how,
      candidates: m.candidates,
      packSize,
      readPack: r.packSize || 1,
      priceOk,
      include: true,
    })
  })
  // two lines can't both be the same item by name alone — the weaker one is left for a person to choose
  const best = new Map()
  for (const r of out)
    if (r.itemId && r.how === 'name' && (!best.has(r.itemId) || r.score > best.get(r.itemId).score))
      best.set(r.itemId, r)
  const fixed = out.map((r) =>
    r.itemId && r.how === 'name' && best.get(r.itemId) !== r && out.some((o) => o !== r && o.itemId === r.itemId)
      ? makeRow({ ...r, itemId: null, score: 0, how: 'none', packSize: r.readPack || 1, priceOk: null })
      : r,
  )
  return { supplier, invoiceNo: header.invoiceNo, invoiceDate: header.date, invoiceTotal: header.total, rows: fixed }
}

// A line's total is what was paid, so qty × unit cost must come to it (to the sen). When they disagree, the unit cost
// is worked out from the total: a price per kg on a line counted in pieces, a list price before a discount, a price
// misread. Goods returned (a minus quantity) have a minus total. No quantity or no total read: left as it is.
export function fromTotal(r) {
  const qty = Number(r.qty) || 0
  if (r.amount == null || r.amount === '' || !qty) return r
  const amount = Math.abs(Number(r.amount)) * Math.sign(qty)
  const unitPrice = r.unitPrice == null || r.unitPrice === '' ? null : Number(r.unitPrice)
  if (unitPrice != null && Math.round(qty * unitPrice * 100) === Math.round(amount * 100))
    return amount === Number(r.amount) ? r : { ...r, amount }
  return { ...r, amount, unitPrice: Math.round((amount / qty) * 10000) / 10000, fromTotal: true }
}

// Recompute derived fields + review flags for a row
export function makeRow(r) {
  r = fromTotal(r)
  const pack = Number(r.packSize) || 1
  const qty = Number(r.qty) || 0
  const unitPrice = r.unitPrice == null || r.unitPrice === '' ? null : Number(r.unitPrice)
  const amount =
    r.amount == null || r.amount === ''
      ? unitPrice != null
        ? Math.round(qty * unitPrice * 100) / 100
        : null
      : Number(r.amount)
  // weighed on the invoice but counted in pieces (pisang): the person types how many pieces arrived
  const byPieces = !!r.byPieces,
    pieces = byPieces && Number(r.pieces) > 0 ? Number(r.pieces) : 0
  const flags = []
  if (!r.itemId) flags.push('unmatched')
  else if (r.score < MATCH_OK && !r.confirmed) flags.push('check')
  const adds = amount != null && unitPrice != null && Math.round(qty * unitPrice * 100) === Math.round(amount * 100)
  if (r.mathOk === false && !adds) flags.push('math')
  if (r.fromTotal) flags.push('fromTotal')
  if (r.repaired) flags.push('repaired')
  if (r.priceOk === false) flags.push('price')
  if (byPieces)
    return {
      ...r,
      qty,
      packSize: 1,
      unitPrice,
      amount,
      stockQty: pieces,
      unitCost: pieces > 0 && amount != null ? Math.round((amount / pieces) * 10000) / 10000 : null,
      flags,
    }
  return {
    ...r,
    qty,
    packSize: pack,
    unitPrice,
    amount,
    stockQty: Math.round(qty * pack * 1000) / 1000,
    unitCost: unitPrice != null ? Math.round((unitPrice / pack) * 10000) / 10000 : null,
    flags,
  }
}
