// Item import (CSV / paste from Excel / Loyverse export).
// - Columns are found by name (English, Malay, Loyverse).
// - Nothing is silently dropped or overwritten twice: unusable rows are skipped and listed (problems),
//   rows imported with something worth knowing are listed too (notes).
// - Stock is taken as it is in the file, negative included (Loyverse shops often sell before receiving).
// - Loyverse "options" that are pack sizes of one product (e.g. CHOKI CHOKI: 1 PCS / 1 BUNGKUS / 1 PKT)
//   become ONE item with the packs as sellable units, all sold from the same stock. The owner chooses
//   which size the stock is counted in (any size — the app doesn't assume which is smallest or biggest)
//   and how much every other size holds, in the import check. A "Holds" column (Sini Mart export, or a
//   converted Loyverse file) fills these in: 1 on the stock unit, then "72" or "12 BUNGKUS" on the other
//   sizes; the owner still sees and can change every answer. "Pack note" is shown beside the item.
import { autoSkus } from '../core/data'
import { r2, uid, TILE_COLORS } from '../core/format'
import { parseCodes, levelsOf } from './catalog'
import { stockOf, setStock } from '../stock/levels'
import { onTickets, leftOf } from '../stock/onTickets'
import { nameCase } from '../core/valid'

const SYN = {
  handle: ['handle'],
  name: [
    'name',
    'item name',
    'item',
    'product',
    'product name',
    'description',
    'item description',
    'nama',
    'nama barang',
    'nama produk',
    'barang',
  ],
  variant: ['variant', 'option 1 value'],
  variant2: ['option 2 value'],
  variant3: ['option 3 value'],
  desc: ['description', 'keterangan'],
  category: ['category', 'kategori', 'group', 'department', 'jenis'],
  sku: ['sku', 'code', 'item code', 'product code', 'kod', 'kod barang', 'kod produk'],
  barcode: ['barcode', 'ean', 'upc', 'bar code', 'kod bar', 'barkod'],
  barcodes: ['other barcodes', 'barcode 2', 'extra barcodes'],
  price: ['price', 'selling price', 'retail price', 'harga', 'harga jual', 'unit price', 'default price', 'rsp'],
  cost: ['cost', 'cost price', 'purchase price', 'harga kos', 'kos', 'modal', 'harga beli', 'harga modal'],
  stock: ['in stock', 'stock', 'qty', 'quantity', 'stok', 'on hand', 'kuantiti', 'baki'],
  low: ['low stock', 'reorder level', 'min stock', 'low stock alert', 'stok minimum'],
  weight: ['sold by weight', 'by weight'],
  track: ['track stock'],
  available: ['available for sale'],
  age: ['age check'],
  // pack sizes in Sini Mart files: how many of the stock unit this size holds ("72", or "12 BUNGKUS")
  holds: ['holds', 'pack holds', 'isi', 'isi pek'],
  packNote: ['pack note', 'nota pek'],
}
export function mapHeaders(h) {
  const norm = (x) =>
    String(x || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ')
  const out = {}
  h.forEach((raw, i) => {
    const x = norm(raw)
    for (const [k, list] of Object.entries(SYN)) if (out[k] === undefined && list.includes(x)) out[k] = i
    // Loyverse: "Price [Shop]" / "In stock [Shop]" / "Low stock [Shop]" / "Available for sale [Shop]"
    const m = x.match(/^(price|in stock|low stock|available for sale) \[(.+)\]$/)
    if (m) {
      out[m[1] + '@' + m[2]] = i
      const k = { price: 'price', 'in stock': 'stock', 'low stock': 'low', 'available for sale': 'available' }[m[1]]
      if (out[k] === undefined) out[k] = i
    }
  })
  return out
}

// Numbers as people type them: "RM 3.50", "3,50" (comma for decimals), "1,234.50". undefined = not a number
export function parseNum(v) {
  let x = String(v ?? '').replace(/rm|\s/gi, '')
  if (x === '') return undefined
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(x)) x = x.replace(/,/g, '')
  else if (/^-?\d+,\d{1,2}$/.test(x)) x = x.replace(',', '.')
  else if (x.includes(',')) return undefined
  // plain digits only: "1e3", "0x10" or "Infinity" are not prices or stock (Low)
  if (!/^-?(\d+(\.\d*)?|\.\d+)$/.test(x)) return undefined
  return Number(x)
}

// every stock change goes through the stock history (needed for multi-shop sync)
// stockMode for items that already exist: 'replace' (file = count), 'add' (file = delivery), 'keep' (stock untouched)
// The file's number is what is on the shelf: items on unpaid tickets are not in it (held: onTickets).
function importStock(d, it, storeId, qty, isNew, mode, held) {
  if (!isNew && mode === 'keep') return
  if (it.stockFrom) return // a variant of a shared stock has no number of its own
  const delta = !isNew && mode === 'add' ? r2(qty) : r2(qty - leftOf(it, storeId, held))
  if (!delta) return
  setStock(it, storeId, r2(stockOf(it, storeId) + delta))
  d.stockMoves.push({
    id: uid('m_'),
    date: Date.now(),
    itemId: it.id,
    storeId,
    qty: delta,
    reason: 'CSV import',
    note: '',
  })
}

const lc = (x) =>
  String(x || '')
    .trim()
    .toLowerCase()
const yes = (v, def) => (v === undefined || v === '' ? def : /^(y|yes|true|1|ya)$/i.test(String(v).trim()))
const isVar = (v) => /^(variable|var|open|ubah)$/i.test(String(v || '').trim())
const slug = (x) =>
  String(x)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
// "1 PCS" → { n: 1, word: 'PCS' }; "3 BIJI" → 3 BIJI; "1 PKT 5S" / "1 PKT 5PCS" → inner 5; "1" → n 1
export function parseOption(v) {
  const s = String(v || '')
    .trim()
    .toUpperCase()
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([A-Z][A-Z.]*)?(?:\s+(\d+)\s*([A-Z]+)?)?$/)
  if (!m) return { label: s, n: null, word: null, inner: null, innerWord: null }
  return { label: s, n: Number(m[1]), word: m[2] || null, inner: m[3] ? Number(m[3]) : null, innerWord: m[4] || null }
}
// name shown for a pack: "1 BUNGKUS" → "BUNGKUS", "3 PCS" stays "3 PCS"
const packName = (o) => (o.n === 1 && o.word ? o.word : o.label)

function reader(rows) {
  const [h, ...data] = rows
  const map = mapHeaders(h || [])
  const shopCol = (prefix, st) => {
    const i = h.findIndex((x) => lc(x) === (prefix + ': ' + st.name).toLowerCase())
    if (i >= 0) return i
    const k = Object.keys(map).find((x) => x.startsWith(prefix + '@') && x.split('@')[1] === lc(st.name))
    return k ? map[k] : -1
  }
  return { h, data, map, shopCol }
}

// Groups of rows that are options of one Loyverse item (same Handle). The owner picks the size the stock
// is counted in; nothing is guessed about which size is smallest or biggest.
export function packGroups(db, rows) {
  const { data, map } = reader(rows)
  if (map.handle === undefined || map.variant === undefined) return []
  const g = (r, k) => (map[k] !== undefined ? String(r[map[k]] ?? '').trim() : '')
  const groups = new Map()
  let last = null
  for (const r of data) {
    const handle = g(r, 'handle')
    if (!handle) continue
    if (g(r, 'name')) last = { handle, name: g(r, 'name') }
    const v = g(r, 'variant')
    if (!v) continue
    const x = groups.get(handle) || { handle, name: last?.handle === handle ? last.name : g(r, 'name'), options: [] }
    x.options.push({ ...parseOption(v), value: v, price: g(r, 'price'), holds: g(r, 'holds'), note: g(r, 'packNote') })
    groups.set(handle, x)
  }
  const out = []
  for (const x of groups.values()) {
    if (x.options.length < 2) continue
    const note = [...new Set(x.options.map((o) => o.note).filter(Boolean))].join(' · ')
    const answers = { base: '' }
    // sizes written in the file (Holds column): 1 = the stock unit
    const b0 = x.options.find((o) => o.holds && parseNum(o.holds) === 1)
    if (b0) {
      answers.base = b0.value
      for (const o of x.options) {
        if (o === b0 || !o.holds) continue
        const m = String(o.holds)
          .trim()
          .match(/^(\d+(?:[.,]\d+)?)\s*[x×]?\s*(.*)$/i)
        if (!m) continue
        const ref = m[2]
          ? x.options.find(
              (p) => p !== o && [p.value, p.label, packName(p), p.word].some((w) => w && lc(w) === lc(m[2])),
            )
          : null
        answers[o.value] = { n: parseNum(m[1]), of: ref && ref !== b0 ? ref.value : '' }
      }
    }
    // re-import: what the owner set up before (stock unit and pack sizes on the item)
    const existing = !b0 && db.items.find((i) => i.id === x.handle && i.units?.length)
    if (existing) {
      const b = x.options.find((o) => packName(o) === existing.unitName)
      if (b) {
        answers.base = b.value
        for (const o of x.options) {
          const u = existing.units.find((u0) => u0.name === packName(o))
          if (u) answers[o.value] = { n: u.qty, of: '' }
        }
      }
    }
    out.push({ ...x, note, answers })
  }
  return out
}
// When the owner has chosen the stock unit, sizes that are plain arithmetic on it are filled in:
// counting in "1 PCS" → "3 PCS" holds 3, "1 PKT 5PCS" holds 5. Nothing else is assumed.
export function sureSizes(group, base) {
  const b = group.options.find((o) => o.value === base)
  const out = {}
  if (!b || b.n == null) return out
  for (const o of group.options) {
    if (o.value === base) continue
    if (b.word && o.word === b.word && o.n) out[o.value] = r2(o.n / b.n)
    else if (b.word && o.inner && (o.innerWord === b.word || (o.innerWord === 'S' && b.n === 1)))
      out[o.value] = r2(o.inner / b.n)
    else if (!o.word && !b.word && o.n) out[o.value] = r2(o.n / b.n)
  }
  return out
}
// how many stock units each size holds, from the owner's answers; null while something is missing
export function packFactors(group, a) {
  if (!a?.base || !group.options.some((o) => o.value === a.base)) return null
  const res = { [a.base]: 1 }
  const f = (v, seen = new Set()) => {
    if (res[v] !== undefined) return res[v]
    const x = a[v]
    const n = Number(x?.n)
    if (!x || !(n > 0) || seen.has(v)) return null
    seen.add(v)
    const ref = x.of && x.of !== v ? f(x.of, seen) : 1
    res[v] = ref == null ? null : r2(n * ref * 10000) / 10000
    return res[v]
  }
  for (const o of group.options) if (f(o.value) == null) return null
  return res
}

// Runs the import on `d` (the real data, or a copy for the preview).
// packs: { [handle]: { base: 'PCS', factors: { [option value]: pieces } } } — groups merged into one item.
export function runItemImport(d, rows, target, packs = {}, opts = {}) {
  const mode = opts.stockMode || 'replace'
  const held = onTickets(d)
  const changes = [] // existing items: what changes (shown on the check screen)
  const snap = (it) => ({
    price: it.price,
    cost: it.cost,
    name: it.name,
    stock: Object.fromEntries(d.stores.map((x) => [x.id, leftOf(it, x.id, held)])),
  })
  const diff = (it, before, fileStock) => {
    const st = d.stores
      .map((x) => ({ shop: x.id, old: before.stock[x.id], file: fileStock[x.id], new: leftOf(it, x.id, held) }))
      .filter((x) => (x.file !== undefined && x.old !== x.new) || (x.file !== undefined && x.file !== x.old))
    const priceCh = before.price !== it.price,
      costCh = before.cost !== it.cost,
      nameCh = before.name !== it.name
    if (st.length || priceCh || costCh || nameCh)
      changes.push({
        id: it.id,
        name: it.name,
        oldName: nameCh ? before.name : null,
        oldPrice: before.price,
        newPrice: it.price,
        oldCost: before.cost,
        newCost: it.cost,
        stock: st,
      })
  }
  const { h, data, map, shopCol } = reader(rows)
  if (!h) return { error: 'Nothing to import' }
  if (map.name === undefined) return { error: 'Need a column called Name (or Nama / Item / Product)' }
  const problems = [],
    warnings = [],
    seen = {}
  const warn = (kind, name, detail) => warnings.push({ kind, name, detail })
  let added = 0,
    updated = 0,
    stockRows = 0,
    merged = 0
  const sharedRows = {} // item whose variants share its stock → shop → the rows' numbers added up
  const byId = new Map(d.items.map((x) => [x.id, x])),
    byBc = new Map(),
    bySku = new Map(),
    touched = new Set()
  for (const x of d.items) {
    if (x.barcode) byBc.set(x.barcode, x)
    for (const c of x.barcodes || []) if (!byBc.has(c)) byBc.set(c, x)
    if (x.sku) bySku.set(x.sku, x)
  }
  const hasHandle = map.handle !== undefined
  const category = (cn) => {
    if (!cn) return undefined
    let c = d.categories.find((x) => lc(x.name) === lc(cn))
    if (!c) {
      c = { id: uid('c_'), name: nameCase(d, cn), color: TILE_COLORS[d.categories.length % TILE_COLORS.length] }
      d.categories.push(c)
    }
    return c.id
  }
  const shopAvail = d.stores.map((x) => shopCol('available for sale', x)).filter((i) => i >= 0)
  const groupRows = {}
  let last = null // Loyverse: an option row repeats the Handle and leaves Name blank
  data.forEach((r, k) => {
    const rowNo = k + 2
    const bad = (msg) => problems.push({ row: rowNo, msg })
    const g = (key) =>
      map[key] !== undefined
        ? String(r[map[key]] ?? '')
            .trim()
            .replace(/^'(?=[=+\-@])/, '')
        : undefined
    const handle = g('handle')
    let name = g('name'),
      cn = g('category'),
      gw = g('weight'),
      gt = g('track')
    // option rows inherit name, category, sold by weight and track stock from the item's first row
    if (!name && handle && last && last.handle === handle) {
      name = last.name
      cn = cn || last.cat
      gw = gw || last.weight
      gt = gt || last.track
    }
    if (!name) {
      if (r.some((c) => String(c ?? '').trim())) bad('no name — skipped')
      return
    }
    if (handle && g('name')) last = { handle, name, cat: cn, weight: gw, track: gt }
    const vals = [g('variant'), g('variant2'), g('variant3')].filter(Boolean)
    const baseName = name
    if (vals.length) name = `${name} (${vals.join(' / ')})`
    const pr = g('price'),
      cs = g('cost')
    const price = pr === undefined ? undefined : pr === '' || isVar(pr) ? null : parseNum(pr)
    if (pr && !isVar(pr) && price === undefined) return bad(`${name}: price "${pr}" is not a number — skipped`)
    if (typeof price === 'number' && price < 0) return bad(`${name}: price can't be negative — skipped`)
    const cost = cs ? parseNum(cs) : undefined
    if (cs && (cost === undefined || cost < 0)) return bad(`${name}: cost "${cs}" is not valid — skipped`)
    const key = hasHandle && handle ? 'h:' + handle + '|' + vals.join('/') : null
    if (key) {
      if (seen[key]) return bad(`${name}: same Handle as row ${seen[key]} — skipped`)
      seen[key] = rowNo
    }
    const sku = g('sku'),
      bc = g('barcode')
    if (!hasHandle) {
      for (const [kind, v] of [
        ['barcode', bc],
        ['SKU', sku],
      ])
        if (v) {
          const kk = kind + ':' + v
          if (seen[kk]) return bad(`${name}: same ${kind} ${v} as row ${seen[kk]} — skipped`)
          seen[kk] = rowNo
        }
    }
    // the same name twice in one file (without a Handle to tell them apart) would make two items
    if (!key) {
      const kn = 'name:' + lc(name)
      if (seen[kn]) return bad(`${name}: same name as row ${seen[kn]} — skipped`)
      seen[kn] = rowNo
    } else if (bc) {
      const kk = 'barcode:' + bc
      if (seen[kk]) warn('dupBarcode', name, `barcode ${bc} is also on row ${seen[kk]}`)
      else seen[kk] = rowNo
    }
    const weight = yes(gw, false)
    const stocks = []
    const takeStock = (raw, shopId, shopLabel) => {
      const v = String(raw ?? '').trim()
      if (v === '') return
      const q = parseNum(v)
      if (q === undefined) return warn('badStock', name, `stock "${v}"${shopLabel} is not a number — stock not changed`)
      if (q < 0) warn('negStock', name, `${r2(q)}${shopLabel}`)
      else if (!weight && !Number.isInteger(q)) warn('fracStock', name, `${r2(q)}${shopLabel}`)
      stocks.push([shopId, q])
    }
    let anyShopCol = false
    for (const x of d.stores) {
      const si = shopCol('in stock', x) >= 0 ? shopCol('in stock', x) : shopCol('stock', x)
      if (si >= 0) {
        anyShopCol = true
        takeStock(r[si], x.id, ' at ' + x.name)
      }
    }
    if (!anyShopCol && g('stock') !== undefined) takeStock(g('stock'), target, '')
    const shopPrice = {},
      shopLow = {}
    for (const x of d.stores) {
      const pi = shopCol('price', x)
      if (pi >= 0 && pi !== map.price) {
        const pv = String(r[pi] ?? '').trim()
        const n = parseNum(pv)
        if (pv !== '' && !isVar(pv) && n !== undefined && n >= 0) shopPrice[x.id] = r2(n)
      }
      const li = shopCol('low stock', x)
      if (li >= 0) {
        const lv = parseNum(String(r[li] ?? '').trim())
        if (lv !== undefined && lv >= 0) shopLow[x.id] = lv
      }
    }
    const available = shopAvail.length
      ? shopAvail.some((i) => yes(String(r[i] ?? ''), true))
      : yes(g('available'), true)
    const rec = {
      rowNo,
      handle,
      name,
      baseName,
      vals,
      cn,
      price,
      cost,
      sku,
      bc,
      gw,
      gt,
      weight,
      stocks,
      shopPrice,
      shopLow,
      available,
      desc: map.desc !== map.name ? g('desc') : undefined,
      barcodes: g('barcodes'),
      low: g('low'),
      age: g('age'),
      r,
    }
    // pack sizes of one product: collected, merged after all rows are read
    if (handle && packs[handle] && vals.length) {
      ;(groupRows[handle] ||= []).push(rec)
      return
    }
    const id = handle ? (vals.length ? `${handle}~${slug(vals.join('-'))}` : handle) : null
    let it =
      (id && byId.get(id)) ||
      (bc && !touched.has(byBc.get(bc)?.id) && byBc.get(bc)) ||
      (sku && !touched.has(bySku.get(sku)?.id) && bySku.get(sku)) ||
      null
    if (it && touched.has(it.id)) it = null
    const catId = category(cn)
    const patch = {
      name: nameCase(d, name),
      categoryId: catId ?? it?.categoryId ?? null,
      sku: sku ?? it?.sku ?? '',
      barcode: bc ?? it?.barcode ?? '',
      price: price === undefined ? (it?.price ?? null) : price === null ? null : r2(price),
      cost: cost !== undefined ? r2(cost) : (it?.cost ?? 0),
      soldBy: yes(gw, it?.soldBy === 'weight') ? 'weight' : 'each',
      trackStock: yes(gt, it?.trackStock ?? true),
      lowStock: parseNum(rec.low) ?? it?.lowStock ?? 5,
      available,
      ageCheck: yes(rec.age, it?.ageCheck ?? false),
    }
    if (rec.desc !== undefined) patch.description = rec.desc
    if (rec.barcodes !== undefined) patch.barcodes = parseCodes(rec.barcodes)
    const isNew = !it,
      before = it ? snap(it) : null
    if (!it) {
      it = {
        id: id && !byId.has(id) ? id : uid('i_'),
        addedAt: Date.now(),
        taxIds: [],
        color: null,
        stockBy: {},
        priceBy: {},
        ...patch,
      }
      d.items.push(it)
      byId.set(it.id, it)
      added++
    } else {
      Object.assign(it, patch)
      updated++
    }
    touched.add(it.id)
    if (it.barcode && !byBc.has(it.barcode)) byBc.set(it.barcode, it)
    if (it.sku && !bySku.has(it.sku)) bySku.set(it.sku, it)
    if (it.stockFrom) {
      // a variant of a shared stock: its numbers go into the item's stock, all its variants' rows added up (below)
      const sum = (sharedRows[it.stockFrom] ??= {})
      for (const [shopId, q] of stocks) sum[shopId] = r2((sum[shopId] || 0) + q)
    } else
      for (const [shopId, q] of stocks) {
        importStock(d, it, shopId, q, isNew, mode, held)
        stockRows++
      }
    if (!isNew) diff(it, before, it.stockFrom ? {} : Object.fromEntries(stocks))
    it.priceBy = it.priceBy || {}
    for (const x of d.stores) {
      if (shopPrice[x.id] != null && shopPrice[x.id] !== it.price) it.priceBy[x.id] = shopPrice[x.id]
      else if (map[`price@${lc(x.name)}`] !== undefined || shopCol('price', x) >= 0) delete it.priceBy[x.id]
    }
    if (Object.keys(shopLow).length) it.lowBy = { ...(it.lowBy || {}), ...shopLow }
    for (const lv of levelsOf(d)) {
      const i = h.findIndex((x) => lc(x) === ('price level: ' + lv.name).toLowerCase())
      if (i >= 0) {
        const v = parseNum(r[i])
        it.levelPrices = { ...(it.levelPrices || {}) }
        if (v === undefined || v < 0) delete it.levelPrices[lv.id]
        else it.levelPrices[lv.id] = r2(v)
      }
    }
  })

  for (const [holder, sum] of Object.entries(sharedRows)) {
    const it = byId.get(holder)
    if (!it) continue
    const before = snap(it)
    for (const [shopId, q] of Object.entries(sum)) {
      importStock(d, it, shopId, q, false, mode, held)
      stockRows++
    }
    diff(it, before, sum)
  }

  // one item per pack group: stock in the smallest unit, every pack sold from it
  for (const [handle, recs] of Object.entries(groupRows)) {
    const cfg = packs[handle],
      f = (rec) => cfg.factors[rec.vals[0]]
    const one = recs.find((x) => x.vals[0] === cfg.base)
    const first = recs[0]
    let it = byId.get(handle)
    const baseCost = one?.cost ?? (first.cost != null ? first.cost / f(first) : undefined)
    const patch = {
      name: nameCase(d, first.baseName),
      categoryId: category(first.cn) ?? it?.categoryId ?? null,
      sku: one?.sku || first.sku || it?.sku || '',
      barcode: one?.bc || '',
      price: one ? (one.price == null ? null : r2(one.price)) : null,
      cost: baseCost !== undefined ? r2(baseCost * 10000) / 10000 : (it?.cost ?? 0),
      unitName: packName(parseOption(cfg.base)),
      soldBy: 'each',
      trackStock: yes(first.gt, true),
      lowStock: parseNum(first.low) ?? it?.lowStock ?? 5,
      available: recs.some((x) => x.available),
      ageCheck: yes(first.age, it?.ageCheck ?? false),
      ...(one?.barcodes !== undefined ? { barcodes: parseCodes(one.barcodes).filter((c) => c !== one.bc) } : {}),
      units: recs
        .filter((x) => x !== one)
        .map((x) => ({
          id: `${handle}~${slug(x.vals.join('-'))}`,
          name: packName(parseOption(x.vals[0])),
          qty: f(x),
          price: x.price == null ? '' : r2(x.price),
          cost: x.cost != null ? r2(x.cost) : '',
          barcode: x.bc || '',
          ...(Object.keys(x.shopPrice).some((s) => x.shopPrice[s] !== x.price)
            ? { priceBy: Object.fromEntries(Object.entries(x.shopPrice).filter(([, v]) => v !== x.price)) }
            : {}),
        })),
    }
    const isNew = !it,
      before = it ? snap(it) : null
    if (!it) {
      it = {
        id: byId.has(handle) ? uid('i_') : handle,
        addedAt: Date.now(),
        taxIds: [],
        color: null,
        stockBy: {},
        priceBy: {},
        ...patch,
      }
      d.items.push(it)
      byId.set(it.id, it)
      added++
    } else {
      Object.assign(it, patch)
      updated++
    }
    touched.add(it.id)
    merged++
    // stock: each option's stock × pieces in it, added up per shop (negative stock included)
    const total = {}
    for (const x of recs) for (const [shopId, q] of x.stocks) total[shopId] = r2((total[shopId] || 0) + q * f(x))
    for (const [shopId, q] of Object.entries(total)) {
      importStock(d, it, shopId, q, isNew, mode, held)
      stockRows++
    }
    if (!isNew) diff(it, before, total)
    it.priceBy = {}
    if (one) for (const [s, v] of Object.entries(one.shopPrice)) if (v !== it.price) it.priceBy[s] = v
    if (Object.keys(first.shopLow).length) it.lowBy = { ...first.shopLow }
    // items from an earlier import of the separate options are no longer needed
    for (const x of recs) {
      const old = byId.get(`${handle}~${slug(x.vals.join('-'))}`)
      if (!old || old === it) continue
      if ((d.receipts || []).some((r0) => r0.lines.some((l) => l.itemId === old.id))) old.available = false
      else {
        d.items = d.items.filter((i) => i.id !== old.id)
        byId.delete(old.id)
      }
    }
  }
  autoSkus(d)
  return { added, updated, merged, problems, warnings, stockRows, rows: data.length, changes }
}

const WARN_TEXT = {
  negStock: 'negative stock — kept as in the file',
  fracStock: 'stock that is not a whole number for an item sold by the piece — kept as in the file',
  badStock: 'stock that is not a number — stock left as it was',
  dupBarcode: 'share a barcode with another item — scanning picks the first one',
}
export function warningGroups(warnings) {
  const g = {}
  for (const w of warnings) (g[w.kind] ??= []).push(w)
  return Object.entries(g).map(([kind, list]) => ({ kind, text: WARN_TEXT[kind] || kind, list }))
}
// what the import would do, without saving anything
export function previewItemImport(db, rows, target, packs, opts) {
  const copy = {
    ...db,
    items: JSON.parse(JSON.stringify(db.items)),
    categories: JSON.parse(JSON.stringify(db.categories)),
    stockMoves: [],
    receipts: db.receipts,
  }
  return runItemImport(copy, rows, target, packs, opts)
}
export function importItemRows(db, setDb, rows, target, packs, opts) {
  const pre = previewItemImport(db, rows, target, packs, opts)
  if (pre.error) return pre
  setDb((d) => {
    runItemImport(d, rows, target, packs, opts)
    return d
  })
  return pre
}
