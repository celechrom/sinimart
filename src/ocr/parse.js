// Turns OCR text lines from a supplier invoice / delivery order into
// structured header + item rows. Pure functions, no UI.

const SKIP = /\b(sub\s*-?total|grand\s*total|total|amount\s*due|balance|rounding|discount|tax|sst|gst|service\s*charge|tel|fax|phone|e-?mail|www|http|page\s*\d|terms|bank|acc(ount)?\s*no|signature|received\s*by|thank|returnable|deposit|cash|cheque|change)\b/i
const HEADER_ROW = /\b(description|item|particulars|product)\b.*\b(qty|quantity|price|amount|total)\b|\b(qty|quantity)\b.*\b(price|amount|u\/?p)\b/i
const UOM = /\b(ctn|ctns|carton|cartons|box|boxes|case|cases|pkt|pkts|pack|packs|bag|bags|doz|dozen|bdl|bundle)\b/i

// Fix typical OCR digit confusions inside tokens that are mostly numeric.
function fixNumToken(t) {
  const digits = (t.match(/\d/g) || []).length
  if (digits < Math.max(1, t.replace(/[.,]/g, '').length - 1)) return t
  return t.replace(/[oO]/g, '0').replace(/[lI|]/g, '1').replace(/[sS]/g, '5').replace(/[B]/g, '8')
}

// Parse a numeric token. Returns { v, dec } or null.
function num(tok) {
  if (/[()]/.test(tok) || /^\d+'?s$/i.test(tok)) return null // "(24S)", "5S" are pack notations, not numbers
  let t = fixNumToken(tok.replace(/^(rm|myr|\$)/i, ''))
  if (!/^-?\d[\d,]*(\.\d+)?$/.test(t)) return null
  if (/,\d{3}(\D|$)/.test(t)) t = t.replace(/,/g, '')
  else t = t.replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')
  const v = Number(t)
  if (!isFinite(v)) return null
  return { v, dec: (t.split('.')[1] || '').length, raw: tok }
}

const close = (a, b) => Math.abs(a - b) <= Math.max(0.03, Math.abs(b) * 0.012)

export function normText(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim()
}

// One OCR line → row or null
export function parseLine(text) {
  const raw = text.replace(/[|_]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!/[a-z]{2,}/i.test(raw)) return null
  if (SKIP.test(raw) || HEADER_ROW.test(raw)) return null
  let toks = raw.split(' ')
  // leading row number "1." "01)" "1"
  if (toks.length > 2 && /^\d{1,3}[.)]?$/.test(toks[0]) && /[a-z]/i.test(toks[1])) toks = toks.slice(1)
  let barcode = '', code = ''
  const parsed = toks.map((t, i) => ({ t, i, n: num(t) }))
  for (const p of parsed) {
    const digitsOnly = p.t.replace(/\D/g, '')
    if (!barcode && /^\d{8,14}$/.test(fixNumToken(p.t)) && digitsOnly.length >= 8) { barcode = fixNumToken(p.t); p.n = null; p.used = true }
  }
  // supplier item code: first token with letters+digits (e.g. BW-5521, A1023)
  const first = parsed.find((p) => !p.used)
  if (first && /^[a-z]{1,4}[-/]?\d{2,}[a-z0-9-]*$/i.test(first.t)) { code = first.t; first.used = true; first.n = null }
  // numeric tokens after the description start
  const descStart = parsed.findIndex((p) => !p.used && /[a-z]{2,}/i.test(p.t))
  const nums = parsed.filter((p) => p.n && p.i > descStart && !p.used)
  // description ends where the trailing run of numbers begins
  let tail = nums.slice(-4)
  // keep only the contiguous trailing numeric run (ignore numbers inside names like "320ML", "1.5L", "5S")
  const trailing = []
  for (let i = parsed.length - 1; i > descStart; i--) {
    const p = parsed[i]
    if (p.n && !p.used) trailing.unshift(p)
    else if (/^(x|@|rm|myr|pcs|pc|unit|units|ea|each|ctn|ctns|box|pkt|kg|g)$/i.test(p.t)) continue
    else break
  }
  if (trailing.length) tail = trailing.slice(-4)
  let qty = null, unitPrice = null, amount = null, mathOk = false, repaired = false
  const ns = tail.map((p) => p.n)
  // variants of a number: as read, or with a decimal point OCR dropped ("170" -> 1.70)
  const vars = (n) => (n.dec === 0 && n.v >= 10 ? [{ ...n, fix: 0 }, { v: n.v / 100, dec: 2, fix: 1 }, { v: n.v / 10, dec: 1, fix: 1 }] : [{ ...n, fix: 0 }])
  let best = null
  for (let k = ns.length - 1; k >= 2 && !best; k--) {
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
      if (i === j) continue
      for (const q of vars(ns[i])) for (const pr of vars(ns[j])) {
        const am = ns[k]
        if (!(q.v > 0 && pr.v > 0 && close(q.v * pr.v, am.v))) continue
        if (q.dec > 3 || (q.dec > 0 && pr.dec === 0)) continue
        const cost = q.fix + pr.fix + (i > j ? 0.5 : 0) // prefer as-read numbers, qty before price
        if (!best || cost < best.cost) best = { q: q.v, p: pr.v, a: am.v, cost }
      }
    }
  }
  if (best) { qty = best.q; unitPrice = best.p; amount = best.a; mathOk = true; repaired = best.cost >= 1 }
  if (qty == null) {
    if (ns.length >= 2) {
      const a = ns[ns.length - 2], b = ns[ns.length - 1]
      if (a.dec === 0 && a.v > 0 && a.v < 1000) { qty = a.v; amount = b.v; unitPrice = b.v / a.v }
      else { qty = 1; unitPrice = a.v; amount = b.v }
    } else if (ns.length === 1) {
      if (ns[0].dec === 0 && ns[0].v < 1000) qty = ns[0].v
      else { qty = 1; amount = ns[0].v; unitPrice = ns[0].v }
    }
  }
  const usedIdx = new Set(tail.map((p) => p.i))
  const endIdx = tail.length ? tail[0].i : parsed.length
  const desc = parsed.filter((p) => p.i >= Math.max(0, descStart) && p.i < endIdx && !p.used && !usedIdx.has(p.i)).map((p) => p.t).join(' ')
    .replace(/\s+(x|@|rm)$/i, '').trim()
  if (!desc || desc.replace(/[^a-z]/gi, '').length < 2) return null
  if (qty == null && !barcode && !code) return null
  // pack size hints: "X12", "(24S)", "24'S", "CTN x 24". Final pack is confirmed in the
  // matching step by comparing the invoice price with the item's current unit cost.
  const packHints = []
  for (const m of raw.matchAll(/[x×]\s*(\d{1,3})\b(?!\s*(ml|l|g|kg|gm|cm|mm)\b)|\((\d{1,3})\s*'?s\)|\b(\d{1,3})\s*'s\b|\b(\d{1,3})\s*(?:pcs|pc|units)\s*\/?\s*(?:ctn|box|pkt|pack)\b/gi)) {
    const v = Number(m[1] || m[3] || m[4] || m[5]); if (v > 1 && !packHints.includes(v)) packHints.push(v)
  }
  const packSize = packHints.length && (UOM.test(raw) || /[x×]\s*\d/i.test(raw) || /\(\d+\s*'?s\)/i.test(raw)) ? packHints[0] : 1
  return {
    desc, code, barcode,
    qty: qty == null ? 1 : round(qty, 3), unitPrice: unitPrice == null ? null : round(unitPrice, 4), amount: amount == null ? null : round(amount, 2),
    packSize, packHints, mathOk, repaired,
  }
}
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d

export function parseHeader(lines, suppliers = []) {
  const all = lines.map((l) => l.text)
  const text = all.join('\n')
  let invM = null
  for (const m of text.matchAll(/(?:invoice|inv|bill|d\/?o|delivery\s*order|receipt|ref)\.?\s*(?:no|number|num|#)\.?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-/]{2,})/gi)) if (/\d/.test(m[1])) { invM = m; break }
  const dateM = text.match(/\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b/)
  let date = ''
  if (dateM) {
    const [, d, m, y] = dateM
    const yy = y.length === 2 ? '20' + y : y
    if (+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31) date = `${yy}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`
  }
  let total = null
  for (const l of all) {
    if (/(grand\s*total|total\s*(rm|amount|payable)?|amount\s*due|nett?\s*total)/i.test(l) && !/sub\s*-?total/i.test(l)) {
      const ns = l.split(/\s+/).map(num).filter((n) => n && n.dec >= 1)
      if (ns.length) total = ns[ns.length - 1].v
    }
  }
  if (total == null) for (const l of all) if (/sub\s*-?total/i.test(l)) { const ns = l.split(/\s+/).map(num).filter((n) => n && n.dec >= 1); if (ns.length) total = ns[ns.length - 1].v }
  // supplier: known supplier mentioned near top, else company-looking line, else first text line
  const top = all.slice(0, 10)
  let supplier = ''
  for (const s of suppliers) {
    const key = normText(s.name).split(' ').filter((w) => w.length > 2 && !['sdn', 'bhd', 'enterprise', 'trading'].includes(w))
    if (key.length && top.some((l) => { const n = normText(l); return key.filter((w) => n.includes(w)).length >= Math.min(2, key.length) })) { supplier = s.name; break }
  }
  if (!supplier) supplier = top.find((l) => /\b(sdn\.?\s*bhd|bhd|enterprise|trading|ent\.?|plt|co\.|company|supplies|wholesale|distributor|marketing)\b/i.test(l)) || ''
  if (!supplier) supplier = top.find((l) => /[a-z]{3,}/i.test(l) && !/invoice|receipt|tax/i.test(l)) || ''
  return { supplier: supplier.replace(/\s{2,}.*/, '').trim(), invoiceNo: invM ? invM[1] : '', date, total }
}

export function parseInvoice(pages, suppliers) {
  const lines = pages.flatMap((p, pi) => p.lines.map((l) => ({ ...l, page: pi })))
  const header = parseHeader(lines, suppliers)
  const rows = []
  for (const l of lines) {
    const r = parseLine(l.text)
    if (r) rows.push({ ...r, raw: l.text, ocrConf: l.conf, bbox: l.bbox, page: l.page })
  }
  return { header, rows }
}
