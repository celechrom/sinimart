import { useRef, useState } from 'react'
import { Plus, Download, Upload, Trash2, Search, AlertTriangle, ChevronRight, ChevronDown, ImagePlus, X, ClipboardPaste } from 'lucide-react'
import { money, r2, uid, fmtDT, toCsv, parseCsv, parseTable, downloadFile, TILE_COLORS, migrate, phoneOk, emailOk } from './lib'
import { Modal, Field, SwitchRow, toast, initials, askConfirm } from './ui'
import { stockOf, setStock, addStock, priceOf, storeName, nameCase, can, ALL } from './model'
import { useStore } from './store'
import { useImage, putImage, deleteImage, photoToDataUrl } from './images'
import { recordPrice, queueTag, fmtQty, lowLevel, addBatch, findCode } from './retail'
import { codesOf, parseCodes, bundleCost, levelsOf } from './extras'
import { CloudSync } from './Cloud'
import { hashPin, hasPin, pinInUse, WEAK_PINS } from './pins'
import { DeviceSettings } from './Devices'
import { DuitNowCard, PriceLevelsCard, AlertsCard, PosOptionsCard } from './Setup'

const Toolbar = ({ children }) => <div className="toolbar">{children}</div>
const SearchBox = ({ value, onChange, ph = 'Search' }) => (
  <div className="row" style={{ position: 'relative' }}><Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
    <input className="input" style={{ paddingLeft: 32 }} placeholder={ph} value={value} onChange={(e) => onChange(e.target.value)} /></div>
)
const ColorPick = ({ value, onChange, allowNone }) => (
  <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
    {allowNone && <button type="button" onClick={() => onChange(null)} className="dot" style={{ width: 30, height: 30, border: value == null ? '3px solid var(--text)' : '1px solid var(--line)', background: 'linear-gradient(135deg,#fff 45%,#d32f2f 47%,#d32f2f 53%,#fff 55%)' }} title="Category colour" />}
    {TILE_COLORS.map((c) => <button type="button" key={c} onClick={() => onChange(c)} className="dot" style={{ width: 30, height: 30, background: c, border: value === c ? '3px solid var(--text)' : '0' }} />)}
  </div>
)

export function ItemThumb({ db, item, size = 32 }) {
  const img = useImage(item.image)
  if (img) return <img src={img} alt="" className="thumb" style={{ width: size, height: size }} />
  const color = item.color || db.categories.find((c) => c.id === item.categoryId)?.color || '#9e9e9e'
  return <span className="dot" style={{ width: size, height: size, borderRadius: 6, background: color, color: '#fff', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{initials(item.name)}</span>
}

// every stock change goes through the stock history (needed for multi-shop sync)
function importStock(d, it, storeId, qty) {
  const delta = r2(qty - stockOf(it, storeId)); if (!delta) return
  setStock(it, storeId, qty)
  d.stockMoves.push({ id: uid('m_'), date: Date.now(), itemId: it.id, storeId, qty: delta, reason: 'CSV import', note: '' })
}

// ---------- item import: flexible column names (English / Malay / Loyverse export) ----------
const SYN = {
  handle: ['handle'],
  name: ['name', 'item name', 'item', 'product', 'product name', 'description', 'item description', 'nama', 'nama barang', 'nama produk', 'barang'],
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
}
export function mapHeaders(h) {
  const norm = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ')
  const out = {}
  h.forEach((raw, i) => {
    const x = norm(raw)
    for (const [k, list] of Object.entries(SYN)) if (out[k] === undefined && list.includes(x)) out[k] = i
    // Loyverse: "Price [Shop]" / "In stock [Shop]" / "Low stock [Shop]"
    const m = x.match(/^(price|in stock|low stock|available for sale) \[(.+)\]$/)
    if (m) { out[m[1] + '@' + m[2]] = i; const k = { price: 'price', 'in stock': 'stock', 'low stock': 'low', 'available for sale': 'available' }[m[1]]; if (out[k] === undefined) out[k] = i }
  })
  return out
}
// Numbers as people type them: "RM 3.50", "3,50" (comma for decimals), "1,234.50". undefined = not a number (M4)
export function parseNum(v) {
  let x = String(v ?? '').replace(/rm|\s/gi, '')
  if (x === '') return undefined
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(x)) x = x.replace(/,/g, '')
  else if (/^-?\d+,\d{1,2}$/.test(x)) x = x.replace(',', '.')
  else if (x.includes(',')) return undefined
  return isNaN(Number(x)) ? undefined : Number(x)
}

// Runs the import on `d` (the real data, or a copy for the preview). Nothing is silently dropped,
// overwritten twice, or turned into 0 (M5): rows that can't be used are skipped and listed (problems);
// rows imported with a change are listed too (warnings) — e.g. negative stock set to 0.
// Loyverse exports work as they are: variant rows (same Handle, blank Name), "variable" prices,
// per-shop columns "Price / In stock / Low stock / Available for sale [shop]".
export function runItemImport(d, rows, target) {
  const [h, ...data] = rows
  if (!h) return { error: 'Nothing to import' }
  const map = mapHeaders(h)
  if (map.name === undefined) return { error: 'Need a column called Name (or Nama / Item / Product)' }
  const lc = (x) => String(x || '').trim().toLowerCase()
  const shopCol = (prefix, st) => { const i = h.findIndex((x) => lc(x) === (prefix + ': ' + st.name).toLowerCase()); if (i >= 0) return i; const k = Object.keys(map).find((x) => x.startsWith(prefix + '@') && x.split('@')[1] === lc(st.name)); return k ? map[k] : -1 }
  const yes = (v, def) => (v === undefined || v === '' ? def : /^(y|yes|true|1|ya)$/i.test(String(v).trim()))
  const isVar = (v) => /^(variable|var|open|ubah)$/i.test(String(v || '').trim())
  const slug = (x) => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const problems = [], warnings = [], seen = {}
  const warn = (kind, name, detail) => warnings.push({ kind, name, detail })
  let added = 0, updated = 0, stockRows = 0
  // quick lookups; items written by this import are never matched again by barcode / SKU
  const byId = new Map(d.items.map((x) => [x.id, x])), byBc = new Map(), bySku = new Map(), touched = new Set()
  for (const x of d.items) { if (x.barcode) byBc.set(x.barcode, x); for (const c of x.barcodes || []) if (!byBc.has(c)) byBc.set(c, x); if (x.sku) bySku.set(x.sku, x) }
  const hasHandle = map.handle !== undefined
  let last = null // Loyverse: a variant row repeats the Handle and leaves Name blank
  data.forEach((r, k) => {
    const rowNo = k + 2
    const bad = (msg) => problems.push({ row: rowNo, msg })
    const g = (key) => (map[key] !== undefined ? String(r[map[key]] ?? '').trim() : undefined)
    const handle = g('handle')
    let name = g('name'), cn = g('category'), gw = g('weight'), gt = g('track')
    // variant rows inherit name, category, sold by weight and track stock from the first row of the item
    if (!name && handle && last && last.handle === handle) { name = last.name; cn = cn || last.cat; gw = gw || last.weight; gt = gt || last.track }
    if (!name) { if (r.some((c) => String(c ?? '').trim())) bad('no name — skipped'); return }
    if (handle && g('name')) last = { handle, name, cat: cn, weight: gw, track: gt }
    const vals = [g('variant'), g('variant2'), g('variant3')].filter(Boolean)
    if (vals.length) name = `${name} (${vals.join(' / ')})`
    const pr = g('price'), cs = g('cost')
    const price = pr === undefined ? undefined : pr === '' || isVar(pr) ? null : parseNum(pr)
    if (pr && !isVar(pr) && price === undefined) return bad(`${name}: price "${pr}" is not a number — skipped`)
    if (typeof price === 'number' && price < 0) return bad(`${name}: price can't be negative — skipped`)
    const cost = cs ? parseNum(cs) : undefined
    if (cs && (cost === undefined || cost < 0)) return bad(`${name}: cost "${cs}" is not valid — skipped`)
    // the same item twice in this file: keep the first
    const key = hasHandle && handle ? 'h:' + handle + '|' + vals.join('/') : null
    if (key) { if (seen[key]) return bad(`${name}: same Handle as row ${seen[key]} — skipped`); seen[key] = rowNo }
    const sku = g('sku'), bc = g('barcode')
    if (!hasHandle) for (const [kind, v] of [['barcode', bc], ['SKU', sku]]) if (v) { const kk = kind + ':' + v; if (seen[kk]) return bad(`${name}: same ${kind} ${v} as row ${seen[kk]} — skipped`); seen[kk] = rowNo }
    else if (bc) { const kk = 'barcode:' + bc; if (seen[kk]) warn('dupBarcode', name, `barcode ${bc} is also on row ${seen[kk]} — scanning it picks the first`); else seen[kk] = rowNo }
    const weight = yes(gw, false)
    const stocks = []
    const takeStock = (raw, shopId, shopLabel) => {
      const v = String(raw ?? '').trim(); if (v === '') return
      let q = parseNum(v)
      if (q === undefined) return warn('badStock', name, `stock "${v}"${shopLabel} is not a number — stock not changed`)
      if (q < 0) { warn('negStock', name, `${v}${shopLabel} → 0`); q = 0 }
      if (!weight && !Number.isInteger(q)) { warn('fracStock', name, `${v}${shopLabel} → ${Math.floor(q)} (sold by the piece)`); q = Math.floor(q) }
      stocks.push([shopId, q])
    }
    let anyShopCol = false
    for (const x of d.stores) { const si = shopCol('in stock', x) >= 0 ? shopCol('in stock', x) : shopCol('stock', x); if (si >= 0) { anyShopCol = true; takeStock(r[si], x.id, ' at ' + x.name) } }
    if (!anyShopCol && g('stock') !== undefined) takeStock(g('stock'), target, '')
    name = nameCase(d, name)
    let catId
    if (cn) { let c = d.categories.find((x) => lc(x.name) === lc(cn)); if (!c) { c = { id: uid('c_'), name: nameCase(d, cn), color: TILE_COLORS[d.categories.length % TILE_COLORS.length] }; d.categories.push(c) } catId = c.id }
    const id = handle ? (vals.length ? `${handle}~${slug(vals.join('-'))}` : handle) : null
    let it = (id && byId.get(id)) || (!touched.has(byBc.get(bc)?.id) && bc && byBc.get(bc)) || (!touched.has(bySku.get(sku)?.id) && sku && bySku.get(sku)) || null
    if (it && touched.has(it.id)) it = null
    const shopAvail = d.stores.map((x) => shopCol('available for sale', x)).filter((i) => i >= 0)
    const available = shopAvail.length ? shopAvail.some((i) => yes(String(r[i] ?? ''), true)) : yes(g('available'), it?.available ?? true)
    const patch = { name, categoryId: catId ?? it?.categoryId ?? null, sku: sku ?? it?.sku ?? '', barcode: bc ?? it?.barcode ?? '',
      price: price === undefined ? it?.price ?? null : price === null ? null : r2(price), cost: cost !== undefined ? r2(cost) : it?.cost ?? 0,
      soldBy: yes(gw, it?.soldBy === 'weight') ? 'weight' : 'each', trackStock: yes(gt, it?.trackStock ?? true),
      lowStock: parseNum(g('low')) ?? it?.lowStock ?? 5, available, ageCheck: yes(g('age'), it?.ageCheck ?? false) }
    if (g('desc') !== undefined && map.desc !== map.name) patch.description = g('desc')
    if (g('barcodes') !== undefined) patch.barcodes = parseCodes(g('barcodes'))
    if (!it) { it = { id: id && !byId.has(id) ? id : uid('i_'), taxIds: [], color: null, stockBy: {}, priceBy: {}, ...patch }; d.items.push(it); byId.set(it.id, it); added++ } else { Object.assign(it, patch); updated++ }
    touched.add(it.id)
    if (it.barcode && !byBc.has(it.barcode)) byBc.set(it.barcode, it)
    if (it.sku && !bySku.has(it.sku)) bySku.set(it.sku, it)
    for (const [shopId, q] of stocks) { importStock(d, it, shopId, q); stockRows++ }
    for (const x of d.stores) {
      const pi = shopCol('price', x)
      if (pi >= 0 && pi !== map.price) { const pv = String(r[pi] ?? '').trim(); const n = parseNum(pv); it.priceBy = it.priceBy || {}; if (pv === '' || isVar(pv) || n === undefined || n < 0 || r2(n) === it.price) delete it.priceBy[x.id]; else it.priceBy[x.id] = r2(n) }
      const li = shopCol('low stock', x)
      if (li >= 0) { const lv = parseNum(String(r[li] ?? '').trim()); it.lowBy = it.lowBy || {}; if (lv === undefined || lv < 0) delete it.lowBy[x.id]; else it.lowBy[x.id] = lv }
    }
    for (const lv of levelsOf(d)) { const i = h.findIndex((x) => lc(x) === ('price level: ' + lv.name).toLowerCase()); if (i >= 0) { const v = parseNum(r[i]); it.levelPrices = { ...(it.levelPrices || {}) }; if (v === undefined || v < 0) delete it.levelPrices[lv.id]; else it.levelPrices[lv.id] = r2(v) } }
  })
  return { added, updated, problems, warnings, stockRows, rows: data.length }
}
const WARN_TEXT = { negStock: 'negative stock in the file — set to 0 (count them later in Stock & valuation)', fracStock: 'stock that is not a whole number for an item sold by the piece — rounded down', badStock: 'stock that is not a number — stock left as it was', dupBarcode: 'share a barcode with another item — scanning picks the first one' }
export function warningGroups(warnings) {
  const g = {}
  for (const w of warnings) (g[w.kind] ??= []).push(w)
  return Object.entries(g).map(([kind, list]) => ({ kind, text: WARN_TEXT[kind] || kind, list }))
}
// what the import would do, without saving anything
export function previewItemImport(db, rows, target) {
  const copy = { ...db, items: JSON.parse(JSON.stringify(db.items)), categories: JSON.parse(JSON.stringify(db.categories)), stockMoves: [] }
  return runItemImport(copy, rows, target)
}
export function importItemRows(db, setDb, rows, target) {
  const pre = previewItemImport(db, rows, target)
  if (pre.error) return pre
  setDb((d) => { runItemImport(d, rows, target); return d })
  return pre
}

// ---------------- Items ----------------
export function Items({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const canEdit = can(db, user, 'bo.items')
  const showCost = can(db, user, 'bo.viewCost')
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [stock, setStockF] = useState('all')
  const [edit, setEdit] = useState(null)
  const [open, setOpen] = useState({})
  const fileRef = useRef()
  const st = (i) => stockOf(i, storeId)
  const kids = (id) => db.items.filter((x) => x.parentId === id)
  const matchQ = (i) => !q || (i.name + ' ' + (i.sku || '') + ' ' + codesOf(i).join(' ')).toLowerCase().includes(q.toLowerCase())
  const lowOf = (i) => i.trackStock && st(i) <= (storeId === ALL ? i.lowStock : lowLevel(i, storeId)) && st(i) > 0
  const outOf = (i) => i.trackStock && st(i) <= 0
  const rows = db.items.filter((i) => !i.parentId).filter((i) => {
    const group = i.hasVariants ? kids(i.id) : [i]
    if (cat !== 'all' && i.categoryId !== cat) return false
    if (stock === 'low' && !group.some(lowOf)) return false
    if (stock === 'out' && !group.some(outOf)) return false
    return matchQ(i) || group.some(matchQ)
  })
  const catName = (id) => db.categories.find((c) => c.id === id)?.name || '—'

  const exportCsv = () => downloadFile('items.csv', toCsv([
    ['Handle', 'Name', 'Variant', 'Category', 'SKU', 'Barcode', 'Other barcodes', 'Price', 'Cost', 'Sold by weight', 'Track stock', 'Low stock', 'Available for sale', 'Age check',
      ...db.stores.flatMap((x) => [`Stock: ${x.name}`, `Price: ${x.name}`]), ...levelsOf(db).map((lv) => `Price level: ${lv.name}`)],
    ...db.items.filter((i) => !i.hasVariants).map((i) => {
      const p = i.parentId ? db.items.find((x) => x.id === i.parentId) : null
      return [i.id, p ? p.name : i.name, i.variantName || '', catName((p || i).categoryId), i.sku, i.barcode, (i.barcodes || []).join(' '), i.price ?? '', i.cost, i.soldBy === 'weight' ? 'Y' : 'N', i.trackStock ? 'Y' : 'N', i.lowStock, i.available === false ? 'N' : 'Y', i.ageCheck ? 'Y' : 'N',
        ...db.stores.flatMap((x) => [stockOf(i, x.id), i.priceBy?.[x.id] ?? '']), ...levelsOf(db).map((lv) => i.levelPrices?.[lv.id] ?? '')]
    }),
  ]))
  const importCsv = async (file) => importRows(parseTable(await file.text()))
  // every import is shown first: what will be added/updated, which rows are skipped and why, which shop gets the stock
  const [preview, setPreview] = useState(null)
  const runImport = ({ rows, target }) => {
    const res = importItemRows(db, setDb, rows, target)
    if (res.error) return toast(res.error)
    toast(`Import done: ${res.added} added, ${res.updated} updated${res.problems.length ? `, ${res.problems.length} skipped` : ''}${res.warnings.length ? `, ${res.warnings.length} changed (see the check)` : ''}`)
  }
  const importRows = (rows) => {
    const target = storeId === ALL ? db.stores[0].id : storeId
    const res = previewItemImport(db, rows, target)
    if (res.error) return toast(res.error)
    setPreview({ rows, target, res })
  }
  const [paste, setPaste] = useState(null)
  const newItem = () => ({ id: null, name: '', categoryId: db.categories[0]?.id || null, description: '', price: '', cost: '', sku: '', barcode: '', trackStock: true, lowStock: 5, soldBy: 'each', taxIds: [], color: null, available: true, stockBy: {}, priceBy: {}, image: null })

  const save = (it, variants) => {
    setDb((d) => {
      const now = Date.now()
      const writeStock = (target, newBy) => {
        for (const x of d.stores) {
          const before = stockOf(target, x.id), after = Number(newBy?.[x.id] ?? before) || 0
          if (target.trackStock && after !== before) d.stockMoves.push({ id: uid('m_'), date: now, itemId: target.id, storeId: x.id, qty: r2(after - before), reason: 'Item edit', note: '' })
          setStock(target, x.id, after)
        }
      }
      const num = (v) => (v === '' || v == null ? null : r2(Number(v)))
      const clean = (x) => ({ ...x, price: num(x.price), cost: r2(Number(x.cost) || 0), lowStock: Number(x.lowStock) || 0,
        priceBy: Object.fromEntries(Object.entries(x.priceBy || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, r2(Number(v))])),
        lowBy: Object.fromEntries(Object.entries(x.lowBy || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, Number(v)])),
        levelPrices: Object.fromEntries(Object.entries(x.levelPrices || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, r2(Number(v))])),
        units: (x.units || []).filter((u) => u.name && Number(u.qty) > 1).map((u) => ({ ...u, qty: Number(u.qty), price: num(u.price), cost: num(u.cost) })) })
      const history = (before, after) => {
        if (!before) return
        recordPrice(d, { itemId: after.id, field: 'price', old: before.price, value: after.price, by: user.id, source: 'Item edit' })
        recordPrice(d, { itemId: after.id, field: 'cost', old: before.cost, value: after.cost, by: user.id, source: 'Item edit' })
        for (const st of d.stores) if ((before.priceBy?.[st.id] ?? null) !== (after.priceBy?.[st.id] ?? null)) recordPrice(d, { itemId: after.id, field: 'price', old: before.priceBy?.[st.id] ?? before.price, value: after.priceBy?.[st.id] ?? after.price, by: user.id, source: 'Shop price', storeId: st.id })
      }
      let parent = d.items.find((x) => x.id === it.id)
      const base = clean({ ...it, hasVariants: !!variants })
      const newBy = base.stockBy; delete base.stockBy
      if (parent) { const old = { ...parent }; Object.assign(parent, base); parent.stockBy = old.stockBy || {}; if (!variants) history(old, parent) } else { parent = { ...base, stockBy: {} }; d.items.push(parent); queueTag(d, parent.id) }
      if (!variants) writeStock(parent, newBy)
      else {
        parent.stockBy = {}; parent.trackStock = it.trackStock
        const keep = new Set()
        for (const v of variants) {
          let vi = d.items.find((x) => x.id === v.id)
          const vb = clean({ ...v, parentId: parent.id, name: `${parent.name} (${v.variantName})`, categoryId: parent.categoryId, soldBy: parent.soldBy, trackStock: parent.trackStock, lowStock: parent.lowStock, available: parent.available, taxIds: parent.taxIds, color: parent.color, image: v.image || null })
          const vBy = vb.stockBy; delete vb.stockBy
          if (vi) { const before = { ...vi }; Object.assign(vi, vb); history(before, vi) } else { vi = { ...vb, stockBy: {} }; d.items.push(vi); queueTag(d, vi.id) }
          writeStock(vi, vBy); keep.add(vi.id)
        }
        d.items = d.items.filter((x) => x.parentId !== parent.id || keep.has(x.id))
      }
      return d
    })
    setEdit(null); toast('Item saved')
  }
  const remove = async (it) => {
    if (!(await askConfirm(`Delete ${it.name}${it.hasVariants ? ' and all its variants' : ''}?`))) return
    setDb((d) => { d.items = d.items.filter((x) => x.id !== it.id && x.parentId !== it.id); return d })
    if (it.image) deleteImage(it.image)
    setEdit(null)
  }
  const ItemRow = ({ i, child }) => {
    const margin = i.price ? Math.round((1 - i.cost / priceOf(i, storeId)) * 100) + '%' : '—'
    const sv = st(i), low = lowOf(i), out = outOf(i)
    const vs = i.hasVariants ? kids(i.id) : null
    const total = vs ? r2(vs.reduce((a, v) => a + st(v), 0)) : sv
    const prices = vs ? vs.map((v) => (storeId === ALL ? v.price : priceOf(v, storeId))).filter((x) => x != null) : null
    return (
      <tr className={canEdit ? 'click' : ''} onClick={() => { if (!canEdit) return; const p = child ? db.items.find((x) => x.id === i.parentId) : i; setEdit({ ...p, price: p.price ?? '' }) }}>
        <td><div className="row" style={{ gap: 10, paddingLeft: child ? 34 : 0 }}>
          {vs ? <button className="iconbtn" style={{ padding: 2 }} onClick={(e) => { e.stopPropagation(); setOpen({ ...open, [i.id]: !open[i.id] }) }}>{open[i.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button> : !child && <span style={{ width: 20 }} />}
          <ItemThumb db={db} item={i} />
          <div>{child ? i.variantName : i.name}{vs && <span className="badge gray" style={{ marginLeft: 6 }}>{vs.length} variants</span>}{i.available === false && <span className="badge gray" style={{ marginLeft: 6 }}>hidden</span>}
            {!vs && <div className="small muted">{i.sku}{i.barcode ? ' · ' + i.barcode : ''}</div>}</div></div></td>
        <td className="hide-sm">{child ? '' : catName(i.categoryId)}</td>
        <td className="num">{vs ? (prices.length ? (Math.min(...prices) === Math.max(...prices) ? m(prices[0]) : `${m(Math.min(...prices))} – ${m(Math.max(...prices))}`) : '—') : i.price == null ? 'Variable' : m(storeId === ALL ? i.price : priceOf(i, storeId))}{i.soldBy === 'weight' ? '/kg' : ''}{!vs && storeId !== ALL && i.priceBy?.[storeId] != null && <span className="badge" style={{ marginLeft: 4 }}>shop price</span>}</td>
        {showCost && <td className="num hide-sm">{vs ? '' : m(i.cost)}</td>}
        {showCost && <td className="num hide-sm">{vs ? '' : margin}</td>}
        <td className="num">{i.trackStock ? <><span style={{ color: !vs && out ? 'var(--danger)' : !vs && low ? 'var(--warn)' : undefined, fontWeight: !vs && (low || out) ? 700 : 400 }}>{total}</span>{!vs && i.units?.length > 0 && Math.abs(total) >= Math.min(...i.units.map((u) => u.qty)) && <div className="small muted">{fmtQty(i, total)}</div>}</> : '—'}</td>
      </tr>
    )
  }

  return (
    <>
      <Toolbar>
        {canEdit && <button className="btn primary" onClick={() => setEdit(newItem())}><Plus size={16} />ADD ITEM</button>}
        <select className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select className="input" value={stock} onChange={(e) => setStockF(e.target.value)}><option value="all">All stock</option><option value="low">Low stock</option><option value="out">Out of stock</option></select>
        <SearchBox value={q} onChange={setQ} ph="Name, SKU, barcode" />
        <div style={{ flex: 1 }} />
        {canEdit && <><input ref={fileRef} type="file" accept=".csv,.txt,.tsv" hidden onChange={(e) => { if (e.target.files[0]) importCsv(e.target.files[0]); e.target.value = '' }} />
          <button className="btn" onClick={() => fileRef.current.click()}><Upload size={16} />Import CSV</button>
          <button className="btn" onClick={() => setPaste('')}><ClipboardPaste size={16} />Paste from Excel</button></>}
        <button className="btn" onClick={exportCsv}><Download size={16} />Export</button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead><tr><th>Item name</th><th className="hide-sm">Category</th><th className="num">Price</th>{showCost && <th className="num hide-sm">Cost</th>}{showCost && <th className="num hide-sm">Margin</th>}<th className="num">Stock · {storeName(db, storeId)}</th></tr></thead>
          <tbody>{rows.map((i) => [<ItemRow key={i.id} i={i} />, ...(i.hasVariants && open[i.id] ? kids(i.id).map((v) => <ItemRow key={v.id} i={v} child />) : [])])}
            {!rows.length && <tr><td colSpan={6} className="muted">No items</td></tr>}</tbody>
        </table>
      </div>
      <div className="muted small">{rows.length} items · Import reads columns such as Name, Category, SKU, Barcode, Price, Cost, Stock (English or Malay headings, Loyverse exports too), plus "Stock: &lt;shop name&gt;" and "Price: &lt;shop name&gt;"</div>
      {paste != null && <Modal wide title="Paste items from Excel or Google Sheets" onClose={() => setPaste(null)} footer={<button className="btn primary" disabled={!paste.trim()} onClick={() => { importRows(parseTable(paste)); setPaste(null) }}>CHECK & IMPORT</button>}>
        <div className="muted small" style={{ marginBottom: 8 }}>In Excel, select your item list <b>including the heading row</b> (e.g. Name, Barcode, Price, Cost, Category, Stock), copy, and paste here. Existing items are matched by barcode or SKU and updated. You see a check of every row before anything is saved.</div>
        <textarea className="input" rows={12} style={{ fontFamily: 'monospace', fontSize: 12 }} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'Name\tBarcode\tPrice\tCost\tCategory\tStock\nMILO 1KG\t9556001000059\t21.90\t17.20\tDRINKS\t24'} />
        {paste.trim() && (() => { const t = parseTable(paste); const map = mapHeaders(t[0] || []); return <div className="small" style={{ marginTop: 8 }}>{t.length - 1} rows · columns found: {Object.keys(map).length ? Object.entries(map).map(([k]) => k).join(', ') : <span style={{ color: 'var(--danger)' }}>none — the first row must be the headings</span>}</div> })()}
      </Modal>}
      {preview && (() => {
        const res = preview.res
        const hasStock = res.stockRows > 0
        return <Modal wide title="Check the import" onClose={() => setPreview(null)} footer={<><div className="grow small muted">{res.problems.length ? `${res.problems.length} row${res.problems.length > 1 ? 's are' : ' is'} skipped — fix them and import again later.` : 'No problems found.'}</div>
          <button className="btn primary" disabled={!(res.added + res.updated)} onClick={() => { runImport(preview); setPreview(null) }}>IMPORT {res.added + res.updated} ITEM{res.added + res.updated === 1 ? '' : 'S'}</button></>}>
          <div className="kpis-row"><b>{res.added}</b> new · <b>{res.updated}</b> updated · <b>{res.problems.length}</b> skipped · {res.rows} rows</div>
          {hasStock && <Field label="Stock in the file goes to">{storeId === ALL ? <select className="input" value={preview.target} onChange={(e) => setPreview({ ...preview, target: e.target.value, res: previewItemImport(db, preview.rows, e.target.value) })}>{db.stores.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select> : <b>{storeName(db, preview.target)}</b>}<span className="small muted">Columns named "Stock: shop name" go to that shop.</span></Field>}
          {res.problems.length > 0 && <div className="pay-card"><b>Skipped rows</b><ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{res.problems.slice(0, 100).map((p, i) => <li key={i}>Row {p.row}: {p.msg}</li>)}</ul></div>}
          {res.warnings.length > 0 && <div className="pay-card"><b>Imported with a change</b><ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>{warningGroups(res.warnings).map((g) => <li key={g.kind}><b>{g.list.length}</b> item{g.list.length > 1 ? 's' : ''} with {g.text} — e.g. {g.list.slice(0, 3).map((w) => `${w.name} (${w.detail})`).join('; ')}</li>)}</ul></div>}
        </Modal>
      })()}
      {edit && <ItemModal db={db} item={edit} onClose={() => setEdit(null)} onSave={save} onDelete={() => remove(edit)} showCost={showCost} />}
    </>
  )
}

// ---------- Item editor: per-shop stock & price, variants, photo ----------
const comb = (opts) => opts.filter((o) => o.name.trim() && o.values.length).reduce((acc, o) => acc.flatMap((a) => o.values.map((v) => [...a, v])), [[]]).filter((x) => x.length)
export function ItemModal({ db, item, onClose, onSave, onDelete, showCost = true, allowVariants = true }) {
  const [id] = useState(() => item.id || uid('i_'))
  const [f, setF] = useState(() => ({ ...item, id, stockBy: { ...(item.stockBy || {}) }, priceBy: { ...(item.priceBy || {}) }, lowBy: { ...(item.lowBy || {}) }, levelPrices: { ...(item.levelPrices || {}) }, units: (item.units || []).map((u) => ({ ...u })), unitName: item.unitName || 'PCS', barcodesText: (item.barcodes || []).join(', '), bundle: (item.bundle || []).map((c) => ({ ...c })) }))
  const [bq, setBq] = useState('')
  const levels = levelsOf(db)
  const bundleOn = f.bundle?.length > 0 || f.isBundle
  const [vOn, setVOn] = useState(!!item.hasVariants)
  const [opts, setOpts] = useState(() => item.options?.length ? item.options : [{ name: 'SIZE', values: [] }])
  const [vars, setVars] = useState(() => db.items.filter((x) => x.parentId === item.id).map((v) => ({ ...v, stockBy: { ...(v.stockBy || {}) }, price: v.price ?? '' })))
  const photoRef = useRef()
  const img = useImage(f.image)
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })
  const genBarcode = (prefix = '200') => {
    const base = prefix + String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)
    let sum = 0; for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 ? 3 : 1)
    return base + ((10 - (sum % 10)) % 10)
  }
  const syncVariants = (o) => {
    const combos = comb(o).map((c) => c.join(' / '))
    setVars((cur) => combos.map((name) => cur.find((v) => v.variantName === name) || { id: uid('i_'), variantName: name, price: f.price, cost: f.cost, sku: '', barcode: '', stockBy: {} }))
  }
  const setOpt = (k, patch) => { const o = opts.map((x, j) => (j === k ? { ...x, ...patch } : x)); setOpts(o); syncVariants(o) }
  const pickPhoto = async (file) => { try { const url = await photoToDataUrl(file); const key = 'img_' + id + '_' + Date.now().toString(36); await putImage(key, url); setF({ ...f, image: key }) } catch { toast('Could not read that photo') } }
  const neg = (v) => v !== '' && v != null && Number(v) < 0
  const priceErr = [f.price, f.cost, ...Object.values(f.priceBy || {}), ...Object.values(f.levelPrices || {}), ...(f.units || []).flatMap((u) => [u.price, u.cost]), ...(vOn ? vars.flatMap((v) => [v.price, v.cost]) : [])].some(neg) ? 'Prices and costs can\'t be negative' : Number(f.price) > 99999.99 ? 'Price is too high' : ''
  const valid = f.name.trim() && (!vOn || vars.length) && !priceErr
  return (
    <Modal wide title={item.id ? 'Edit item' : 'Create item'} onClose={onClose} footer={<>
      {item.id && onDelete && <button className="btn danger" onClick={onDelete}><Trash2 size={16} />Delete</button>}
      <div style={{ flex: 1 }} /><button className="btn" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!valid} onClick={() => { const { barcodesText, isBundle: _b, ...rest } = f; const bundle = bundleOn ? f.bundle.filter((c) => c.itemId && Number(c.qty) > 0).map((c) => ({ itemId: c.itemId, qty: Number(c.qty) })) : []; onSave({ ...rest, name: nameCase(db, f.name.trim()), options: vOn ? opts : [], barcodes: parseCodes(barcodesText).filter((c) => c !== f.barcode), bundle, ...(bundle.length ? { trackStock: false, cost: bundleCost(db, { bundle }) } : {}) }, vOn ? vars.map((v) => ({ ...v, variantName: nameCase(db, v.variantName) })) : null) }}>SAVE</button></>}>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18 }}>
        <div style={{ flex: 1 }}>
          <div className="grid2">
            <Field label="Name"><input autoFocus className="input caps" value={f.name} onChange={(e) => setF({ ...f, name: nameCase(db, e.target.value) })} /></Field>
            <Field label="Category"><select className="input" value={f.categoryId || ''} onChange={set('categoryId')}><option value="">No category</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          </div>
          <Field label="Description (optional)"><input className="input" value={f.description || ''} onChange={set('description')} /></Field>
        </div>
        <div style={{ width: 120, textAlign: 'center' }}>
          <div style={{ width: 120, height: 120, borderRadius: 10, border: '1px dashed var(--line)', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface-2)', cursor: 'pointer' }} onClick={() => photoRef.current.click()}>
            {img ? <img src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <div className="muted small"><ImagePlus size={28} /><br />Add photo</div>}
          </div>
          <input ref={photoRef} type="file" accept="image/*" hidden onChange={(e) => { if (e.target.files[0]) pickPhoto(e.target.files[0]); e.target.value = '' }} />
          {img && <button className="btn sm ghost" onClick={() => setF({ ...f, image: null })}><X size={12} />Remove</button>}
        </div>
      </div>
      <Field label="Sold by"><div className="seg" style={{ alignSelf: 'flex-start' }}>{[['each', 'Each'], ['weight', 'Weight / volume']].map(([k, l]) => <button key={k} className={f.soldBy === k ? 'on' : ''} onClick={() => setF({ ...f, soldBy: k })}>{l}</button>)}</div></Field>
      <SwitchRow label="Available for sale" hint="Hidden items don't show on the sales screen" checked={f.available !== false} onChange={(v) => setF({ ...f, available: v })} />
      {!bundleOn && <SwitchRow label="Track stock" checked={f.trackStock} onChange={(v) => setF({ ...f, trackStock: v })} />}
      <SwitchRow label="Age check (18+)" hint="The cashier must confirm the customer is 18 or older — cigarettes, vape, lighters" checked={!!f.ageCheck} onChange={(v) => setF({ ...f, ageCheck: v })} />
      {!vOn && allowVariants && <SwitchRow label="Bundle / hamper" hint="Made of other items — selling one takes each item inside out of stock" checked={bundleOn} onChange={(v) => setF({ ...f, isBundle: v, bundle: v ? (f.bundle.length ? f.bundle : []) : [], trackStock: v ? false : f.trackStock })} />}
      {allowVariants && !bundleOn && <SwitchRow label="This item has variants" hint="Different sizes, flavours or colours — each with its own price, barcode and stock" checked={vOn} onChange={(v) => { setVOn(v); if (v) syncVariants(opts) }} />}

      {!vOn ? <>
        <div className="grid2" style={{ marginTop: 14 }}>
          <Field label={`Price (${db.settings.currency}) — empty = ask at sale`}><input className="input" type="number" step="0.01" min="0" value={f.price ?? ''} onChange={set('price')} placeholder="Variable" />{priceErr && <span className="small" style={{ color: 'var(--danger)' }}>{priceErr}</span>}</Field>
          {showCost && <Field label="Cost"><input className="input" type="number" step="0.01" value={f.cost} onChange={set('cost')} /></Field>}
          <Field label="SKU"><input className="input" value={f.sku} onChange={set('sku')} /></Field>
          <Field label="Barcode"><div className="row"><input className="input grow" value={f.barcode} onChange={set('barcode')} /><button className="btn sm" onClick={() => setF({ ...f, barcode: genBarcode() })}>Generate</button></div></Field>
          <Field label="Other barcodes (same product, other packaging) — separate with commas"><input className="input" value={f.barcodesText} onChange={set('barcodesText')} placeholder="e.g. 9556001000011, 9300601000011" /></Field>
          {f.trackStock && <Field label="Low stock alert at"><input className="input" type="number" step="any" value={f.lowStock} onChange={set('lowStock')} /></Field>}
        </div>
        {bundleOn && <Field label="Items inside this bundle / hamper">
          <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th>{showCost && <th className="num">Cost</th>}{db.stores.map((x) => <th key={x.id} className="num hide-sm" title={x.name}>Stock {x.name.replace(/^sini mart /i, '')}</th>)}<th /></tr></thead>
            <tbody>{f.bundle.map((c, k) => { const ci = db.items.find((i) => i.id === c.itemId); return (
              <tr key={c.itemId}><td>{ci?.name || '?'}</td>
                <td className="num"><input className="input rv-n" type="number" min="1" step="any" value={c.qty} onChange={(e) => setF({ ...f, bundle: f.bundle.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)) })} /></td>
                {showCost && <td className="num">{money((ci?.cost || 0) * (Number(c.qty) || 0), db.settings)}</td>}
                {db.stores.map((x) => <td key={x.id} className="num hide-sm">{ci ? stockOf(ci, x.id) : '—'}</td>)}
                <td><button className="iconbtn" aria-label="Remove" onClick={() => setF({ ...f, bundle: f.bundle.filter((_, j) => j !== k) })}><Trash2 size={16} /></button></td></tr>) })}
              {!f.bundle.length && <tr><td colSpan={8} className="muted">Add the items that go inside</td></tr>}</tbody></table>
          <div style={{ position: 'relative', marginTop: 8 }}>
            <input className="input" placeholder="Add item — search or scan barcode" value={bq} onChange={(e) => setBq(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const hit = findCode(db.items.filter((i) => !i.hasVariants && !i.bundle?.length), bq); if (hit) { setF({ ...f, bundle: [...f.bundle.filter((c) => c.itemId !== hit.item.id), { itemId: hit.item.id, qty: hit.unit?.qty || 1 }] }); setBq('') } } }} />
            {bq && <div className="card" style={{ position: 'absolute', left: 0, right: 0, top: 46, zIndex: 5, padding: '4px 0' }}>{db.items.filter((i) => !i.hasVariants && !i.bundle?.length && i.id !== id && (i.name + ' ' + codesOf(i).join(' ')).toLowerCase().includes(bq.toLowerCase())).slice(0, 8).map((i) => <div key={i.id} className="list-item" style={{ padding: '10px 12px' }} onClick={() => { setF({ ...f, bundle: [...f.bundle.filter((c) => c.itemId !== i.id), { itemId: i.id, qty: 1 }] }); setBq('') }}><span className="grow">{i.name}</span><span className="muted small">{money(i.price, db.settings)}</span></div>)}</div>}
          </div>
          {showCost && <div className="muted small" style={{ marginTop: 6 }}>Cost of the bundle: <b>{money(bundleCost(db, f), db.settings)}</b> · items bought separately: {money(f.bundle.reduce((a, c) => a + (db.items.find((i) => i.id === c.itemId)?.price || 0) * (Number(c.qty) || 0), 0), db.settings)}</div>}
        </Field>}
        {levels.length > 0 && <Field label="Price levels (e.g. wholesale) — empty = normal price">
          <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>{levels.map((lv) => <label key={lv.id} className="small" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>{lv.name}<input className="input rv-n" style={{ width: 120 }} type="number" step="0.01" placeholder={f.price === '' || f.price == null ? '' : String(f.price)} value={f.levelPrices[lv.id] ?? ''} onChange={(e) => setF({ ...f, levelPrices: { ...f.levelPrices, [lv.id]: e.target.value } })} /></label>)}</div>
        </Field>}
        <Field label="Per shop">
          <table className="tbl"><thead><tr><th>Shop</th>{f.trackStock && <th className="num">In stock ({f.unitName})</th>}<th className="num">Price at this shop</th>{f.trackStock && <th className="num">Low stock alert</th>}</tr></thead>
            <tbody>{db.stores.map((x) => <tr key={x.id}><td>{x.name}</td>
              {f.trackStock && <td className="num"><input className="input rv-n" type="number" step="any" value={f.stockBy[x.id] ?? 0} onChange={(e) => setF({ ...f, stockBy: { ...f.stockBy, [x.id]: e.target.value } })} /></td>}
              <td className="num"><input className="input rv-n" style={{ width: 110 }} type="number" step="0.01" placeholder={f.price === '' || f.price == null ? 'Variable' : String(f.price)} value={f.priceBy[x.id] ?? ''} onChange={(e) => setF({ ...f, priceBy: { ...f.priceBy, [x.id]: e.target.value } })} /></td>
              {f.trackStock && <td className="num"><input className="input rv-n" type="number" step="any" placeholder={String(f.lowStock)} value={f.lowBy[x.id] ?? ''} onChange={(e) => setF({ ...f, lowBy: { ...f.lowBy, [x.id]: e.target.value } })} /></td>}</tr>)}</tbody></table>
          <div className="muted small">Leave a shop's price or alert empty to use the normal one.</div>
        </Field>
        <Field label="Cartons & packs (sell or buy in bigger units)">
          <div className="row" style={{ marginBottom: 8 }}><span className="small muted">Base unit</span><input className="input caps" style={{ width: 100 }} value={f.unitName} onChange={(e) => setF({ ...f, unitName: nameCase(db, e.target.value) || 'PCS' })} /><span className="small muted">— stock is counted in this unit</span></div>
          {f.units.length > 0 && <table className="tbl"><thead><tr><th>Unit</th><th className="num">{f.unitName} inside</th><th className="num">Selling price</th>{showCost && <th className="num">Purchase cost</th>}<th>Barcode</th><th /></tr></thead>
            <tbody>{f.units.map((u, k) => { const up = (p) => setF({ ...f, units: f.units.map((x, j) => (j === k ? { ...x, ...p } : x)) }); const each = Number(u.price) / (Number(u.qty) || 1); return (
              <tr key={u.id}><td><input className="input caps" style={{ width: 100 }} value={u.name} onChange={(e) => up({ name: nameCase(db, e.target.value) })} /></td>
                <td className="num"><input className="input rv-n" type="number" min="2" step="1" value={u.qty} onChange={(e) => up({ qty: e.target.value })} /></td>
                <td className="num"><input className="input rv-n" style={{ width: 96 }} type="number" step="0.01" placeholder="not sold" value={u.price ?? ''} onChange={(e) => up({ price: e.target.value })} />{u.price !== '' && u.price != null && f.price ? <div className="small muted">{each.toFixed(2)}/{f.unitName} · {Math.round((1 - each / f.price) * 100)}% off</div> : null}</td>
                {showCost && <td className="num"><input className="input rv-n" style={{ width: 96 }} type="number" step="0.01" placeholder={f.cost ? (f.cost * (Number(u.qty) || 1)).toFixed(2) : ''} value={u.cost ?? ''} onChange={(e) => up({ cost: e.target.value })} /></td>}
                <td><div className="row" style={{ gap: 4 }}><input className="input" style={{ width: 140 }} value={u.barcode || ''} onChange={(e) => up({ barcode: e.target.value })} /><button className="btn sm" title="Generate" onClick={() => up({ barcode: genBarcode() })}>#</button></div></td>
                <td><button className="iconbtn" aria-label="Remove" onClick={() => setF({ ...f, units: f.units.filter((_, j) => j !== k) })}><Trash2 size={16} /></button></td></tr>) })}</tbody></table>}
          <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
            {[['CARTON', 24], ['CARTON', 12], ['PACK', 6], ['DOZEN', 12], ['BOX', 10]].map(([n, q]) => <button key={n + q} className="btn sm" onClick={() => setF({ ...f, units: [...f.units, { id: uid('u_'), name: n, qty: q, price: '', cost: '', barcode: '' }] })}><Plus size={12} />{n} {q}</button>)}
            <button className="btn sm" onClick={() => setF({ ...f, units: [...f.units, { id: uid('u_'), name: '', qty: 2, price: '', cost: '', barcode: '' }] })}><Plus size={12} />Other</button>
          </div>
          <div className="muted small">Scanning a carton's barcode at the POS sells the whole carton; stock goes down by the {f.unitName} inside. Purchase orders and invoices can use cartons too.</div>
        </Field>
      </> : <>
        <div className="grid2" style={{ marginTop: 14 }}>
          {f.trackStock && <Field label="Low stock alert at (each variant)"><input className="input" type="number" step="any" value={f.lowStock} onChange={set('lowStock')} /></Field>}
        </div>
        <Field label="Options (e.g. SIZE: 250ML, 500ML · FLAVOUR: ORIGINAL, CHOCOLATE)">
          {opts.map((o, k) => (
            <div key={k} className="row" style={{ marginBottom: 8 }}>
              <input className="input caps" style={{ width: 150 }} placeholder="Option" value={o.name} onChange={(e) => setOpt(k, { name: nameCase(db, e.target.value) })} />
              <input className="input grow caps" placeholder="Values, separated by commas" defaultValue={o.values.join(', ')} onBlur={(e) => setOpt(k, { values: [...new Set(e.target.value.split(',').map((x) => nameCase(db, x.trim())).filter(Boolean))] })} />
              {opts.length > 1 && <button className="iconbtn" aria-label="Remove" onClick={() => { const o2 = opts.filter((_, j) => j !== k); setOpts(o2); syncVariants(o2) }}><Trash2 size={16} /></button>}
            </div>
          ))}
          {opts.length < 3 && <button className="btn sm" onClick={() => setOpts([...opts, { name: '', values: [] }])}><Plus size={14} />Add option</button>}
        </Field>
        <div className="tbl-wrap">
          <table className="tbl"><thead><tr><th>Variant</th><th className="num">Price</th>{showCost && <th className="num">Cost</th>}<th>SKU</th><th>Barcode</th>{f.trackStock && db.stores.map((x) => <th key={x.id} className="num" title={x.name}>Stock {x.name.replace(/^sini mart /i, '')}</th>)}</tr></thead>
            <tbody>{vars.map((v, k) => {
              const up = (p) => setVars(vars.map((x, j) => (j === k ? { ...x, ...p } : x)))
              return <tr key={v.id}><td><b style={{ fontWeight: 600 }}>{v.variantName}</b></td>
                <td className="num"><input className="input rv-n" type="number" step="0.01" value={v.price ?? ''} onChange={(e) => up({ price: e.target.value })} /></td>
                {showCost && <td className="num"><input className="input rv-n" type="number" step="0.01" value={v.cost ?? ''} onChange={(e) => up({ cost: e.target.value })} /></td>}
                <td><input className="input" style={{ width: 100 }} value={v.sku || ''} onChange={(e) => up({ sku: e.target.value })} /></td>
                <td><div className="row" style={{ gap: 4 }}><input className="input" style={{ width: 140 }} value={v.barcode || ''} onChange={(e) => up({ barcode: e.target.value })} /><button className="btn sm" title="Generate" onClick={() => up({ barcode: genBarcode() })}>#</button></div></td>
                {f.trackStock && db.stores.map((x) => <td key={x.id} className="num"><input className="input rv-n" type="number" step="any" value={v.stockBy?.[x.id] ?? 0} onChange={(e) => up({ stockBy: { ...v.stockBy, [x.id]: e.target.value } })} /></td>)}
              </tr>
            })}
              {!vars.length && <tr><td colSpan={9} className="muted">Type option values above to create variants</td></tr>}</tbody></table>
        </div>
      </>}
      <div className="grid2" style={{ marginTop: 6 }}>
        <Field label="Main supplier"><select className="input" value={f.supplierId || ''} onChange={(e) => setF({ ...f, supplierId: e.target.value || null })}><option value="">—</option>{db.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <div style={{ paddingTop: 18 }}><SwitchRow label="Track expiry dates" hint="Ask for the expiry date when this item is received" checked={!!f.trackExpiry} onChange={(v) => setF({ ...f, trackExpiry: v })} /></div>
      </div>
      {item.id && (db.priceHistory || []).some((h) => h.itemId === item.id) && <Field label="Price & cost history">
        <div className="tbl-wrap" style={{ maxHeight: 160 }}><table className="tbl"><tbody>{db.priceHistory.filter((h) => h.itemId === item.id).slice(-12).reverse().map((h) => <tr key={h.id}><td className="small">{fmtDT(h.at)}</td><td className="small">{h.field === 'price' ? 'Price' : 'Cost'}{h.storeId ? ' · ' + storeName(db, h.storeId) : ''}</td><td className="num small">{h.old == null ? '—' : Number(h.old).toFixed(2)} → <b>{h.value == null ? '—' : Number(h.value).toFixed(2)}</b></td><td className="small muted">{h.source}</td></tr>)}</tbody></table></div>
      </Field>}
      <Field label="Tile colour on sales screen (used when there is no photo)"><ColorPick value={f.color} onChange={(c) => setF({ ...f, color: c })} allowNone /></Field>
    </Modal>
  )
}

export function Categories({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => setEdit({ id: null, name: '', color: TILE_COLORS[0] })}><Plus size={16} />ADD CATEGORY</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Category</th><th className="num">Items</th></tr></thead>
        <tbody>{db.categories.map((c) => <tr key={c.id} className="click" onClick={() => setEdit(c)}><td><div className="row" style={{ gap: 10 }}><span className="dot" style={{ background: c.color, width: 18, height: 18 }} />{c.name}</div></td><td className="num">{db.items.filter((i) => i.categoryId === c.id).length}</td></tr>)}</tbody></table></div>
      {edit && <Modal title={edit.id ? 'Edit category' : 'Create category'} onClose={() => setEdit(null)} footer={<>
        {edit.id && <button className="btn danger" onClick={() => { setDb((d) => { d.categories = d.categories.filter((c) => c.id !== edit.id); d.items.forEach((i) => { if (i.categoryId === edit.id) i.categoryId = null }); return d }); setEdit(null) }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!edit.name.trim()} onClick={() => { setDb((d) => { if (edit.id) Object.assign(d.categories.find((c) => c.id === edit.id), edit); else d.categories.push({ ...edit, id: uid('c_') }); return d }); setEdit(null) }}>SAVE</button></>}>
        <Field label="Name"><input autoFocus className="input caps" value={edit.name} onChange={(e) => setEdit({ ...edit, name: nameCase(db, e.target.value) })} /></Field>
        <Field label="Colour"><ColorPick value={edit.color} onChange={(c) => setEdit({ ...edit, color: c })} /></Field>
        <SwitchRow label="Age check (18+) for every item in this category" hint="e.g. CIGARETTES — the cashier confirms the customer is 18 or older" checked={!!edit.ageCheck} onChange={(v) => setEdit({ ...edit, ageCheck: v })} />
      </Modal>}
    </>
  )
}

// ---------------- Discounts ----------------
export function Discounts({ db, setDb }) {
  const [edit, setEdit] = useState(null)
  const s = db.settings
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => setEdit({ id: null, name: '', type: 'percent', value: '' })}><Plus size={16} />ADD DISCOUNT</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Name</th><th className="num">Value</th></tr></thead>
        <tbody>{db.discounts.map((d) => <tr key={d.id} className="click" onClick={() => setEdit(d)}><td>{d.name}{d.restricted && <span className="badge" style={{ marginLeft: 6 }}>restricted</span>}</td><td className="num">{d.type === 'percent' ? d.value + '%' : money(d.value, s)}</td></tr>)}
          {!db.discounts.length && <tr><td colSpan={2} className="muted">No discounts</td></tr>}</tbody></table></div>
      {edit && <Modal title={edit.id ? 'Edit discount' : 'Create discount'} onClose={() => setEdit(null)} footer={<>
        {edit.id && <button className="btn danger" onClick={() => { setDb((d) => { d.discounts = d.discounts.filter((x) => x.id !== edit.id); return d }); setEdit(null) }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!edit.name.trim() || !(Number(edit.value) > 0) || (edit.type === 'percent' && Number(edit.value) > 100)} onClick={() => { const v = { ...edit, value: r2(Number(edit.value)) }; setDb((d) => { if (v.id) Object.assign(d.discounts.find((x) => x.id === v.id), v); else d.discounts.push({ ...v, id: uid('d_') }); return d }); setEdit(null) }}>SAVE</button></>}>
        <Field label="Name"><input autoFocus className="input caps" value={edit.name} onChange={(e) => setEdit({ ...edit, name: nameCase(db, e.target.value) })} /></Field>
        <Field label="Type"><div className="seg" style={{ alignSelf: 'flex-start' }}><button className={edit.type === 'percent' ? 'on' : ''} onClick={() => setEdit({ ...edit, type: 'percent' })}>%</button><button className={edit.type === 'amount' ? 'on' : ''} onClick={() => setEdit({ ...edit, type: 'amount' })}>{s.currency}</button></div></Field>
        <Field label="Value"><input className="input" type="number" step="0.01" min="0.01" max={edit.type === 'percent' ? 100 : undefined} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} />
          {edit.type === 'percent' && Number(edit.value) > 100 && <span className="small" style={{ color: 'var(--danger)' }}>A percentage discount can be at most 100%</span>}
          {edit.value !== '' && !(Number(edit.value) > 0) && <span className="small" style={{ color: 'var(--danger)' }}>Enter a value above 0</span>}</Field>
        <SwitchRow label="Restricted" hint="Only staff whose role allows manager-only discounts can apply it" checked={!!edit.restricted} onChange={(v) => setEdit({ ...edit, restricted: v })} />
      </Modal>}
    </>
  )
}

// ---------------- Inventory (per shop) ----------------
const REASONS = ['Receive items', 'Inventory count', 'Loss', 'Damage', 'Expired', 'Return to supplier']
export function Inventory({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const showCost = can(db, user, 'bo.viewCost')
  const [tab, setTab] = useState('valuation')
  const [adj, setAdj] = useState(null)
  const one = storeId !== ALL
  const tracked = db.items.filter((i) => i.trackStock && !i.hasVariants).map((i) => ({ ...i, stock: stockOf(i, storeId), price: storeId === ALL ? i.price : priceOf(i, storeId) }))
  const low = tracked.filter((i) => i.stock <= (one ? lowLevel(i, storeId) : i.lowStock)).sort((a, b) => a.stock - b.stock)
  const val = r2(tracked.reduce((a, i) => a + Math.max(0, i.stock) * i.cost, 0))
  const retail = r2(tracked.reduce((a, i) => a + Math.max(0, i.stock) * (i.price || 0), 0))
  const moves = db.stockMoves.filter((x) => storeId === ALL || x.storeId === storeId)
  return (
    <>
      <Toolbar>
        <div className="seg">{[['valuation', 'Valuation'], ['low', `Low stock (${low.length})`], ['history', 'History']].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <div style={{ flex: 1 }} />
        {one ? <>
          <button className="btn" onClick={() => setAdj({ reason: 'Inventory count', note: '', lines: tracked.map((i) => ({ itemId: i.id, qty: '' })) })}>FULL STOCK COUNT</button>
          <button className="btn primary" onClick={() => setAdj({ reason: REASONS[0], note: '', lines: [] })}><Plus size={16} />STOCK ADJUSTMENT</button>
        </> : <span className="muted small">Choose a shop at the top to adjust or count stock</span>}
      </Toolbar>
      {tab === 'valuation' && <>
        {showCost && <div className="card kpis">
          <div className="kpi"><div className="l">Inventory value (cost) · {storeName(db, storeId)}</div><div className="v">{m(val)}</div></div>
          <div className="kpi"><div className="l">Retail value</div><div className="v">{m(retail)}</div></div>
          <div className="kpi"><div className="l">Potential profit</div><div className="v">{m(retail - val)}</div></div>
          <div className="kpi"><div className="l">Margin</div><div className="v">{retail ? Math.round((1 - val / retail) * 100) : 0}%</div></div>
        </div>}
        <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Item</th>{!one && db.stores.map((x) => <th key={x.id} className="num hide-sm">{x.name.replace(/^sini mart /i, '')}</th>)}<th className="num">In stock</th>{showCost && <><th className="num">Cost</th><th className="num">Inventory value</th></>}<th className="num hide-sm">Retail value</th></tr></thead>
          <tbody>{tracked.map((i) => <tr key={i.id}><td>{i.name}</td>{!one && db.stores.map((x) => <td key={x.id} className="num hide-sm">{stockOf(db.items.find((y) => y.id === i.id), x.id)}</td>)}<td className="num"><b>{i.stock}</b></td>{showCost && <><td className="num">{m(i.cost)}</td><td className="num">{m(Math.max(0, i.stock) * i.cost)}</td></>}<td className="num hide-sm">{m(Math.max(0, i.stock) * (i.price || 0))}</td></tr>)}</tbody></table></div>
      </>}
      {tab === 'low' && <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Item</th><th className="num">In stock</th><th className="num">Alert at</th><th /></tr></thead>
        <tbody>{low.map((i) => <tr key={i.id}><td><AlertTriangle size={14} color={i.stock <= 0 ? 'var(--danger)' : 'var(--warn)'} /> {i.name}</td><td className="num" style={{ color: i.stock <= 0 ? 'var(--danger)' : 'var(--warn)', fontWeight: 700 }}>{i.stock}</td><td className="num">{i.lowStock}</td>
          <td className="right">{one && <button className="btn sm" onClick={() => setAdj({ reason: 'Receive items', note: '', lines: [{ itemId: i.id, qty: '' }] })}>Receive</button>}</td></tr>)}
          {!low.length && <tr><td colSpan={4} className="muted">All good — nothing is low on stock</td></tr>}</tbody></table></div>}
      {tab === 'history' && <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Date</th>{!one && <th className="hide-sm">Shop</th>}<th>Item</th><th>Reason</th><th className="num">Change</th><th className="hide-sm">Note</th></tr></thead>
        <tbody>{[...moves].reverse().slice(0, 400).map((x) => <tr key={x.id}><td>{fmtDT(x.date)}</td>{!one && <td className="hide-sm">{storeName(db, x.storeId)}</td>}<td>{db.items.find((i) => i.id === x.itemId)?.name || '—'}</td><td>{x.reason}</td><td className="num" style={{ color: x.qty < 0 ? 'var(--danger)' : 'var(--ok)' }}>{x.qty > 0 ? '+' : ''}{x.qty}</td><td className="hide-sm muted">{x.note}</td></tr>)}
          {!moves.length && <tr><td colSpan={6} className="muted">No stock movements yet</td></tr>}</tbody></table></div>}
      {adj && <AdjustModal db={db} storeId={storeId} adj={adj} showCost={showCost} onClose={() => setAdj(null)} onSave={(a) => {
        let changed = 0
        setDb((d) => {
          for (const l of a.lines) {
            const it = d.items.find((i) => i.id === l.itemId); const q = Number(l.qty); if (!it || isNaN(q) || l.qty === '') continue
            const cur = stockOf(it, storeId)
            const delta = a.reason === 'Inventory count' ? r2(q - cur) : a.reason === 'Receive items' ? q : -Math.abs(q)
            if (!delta) continue
            if (a.reason === 'Receive items' && Number(l.cost) > 0) {
              const have = Math.max(0, stockOf(it, ALL)); it.cost = have + q > 0 ? r2((have * it.cost + q * Number(l.cost)) / (have + q)) : Number(l.cost)
            }
            addStock(it, storeId, delta); changed++
            if (a.reason === 'Receive items' && l.expiry) addBatch(d, { itemId: it.id, storeId, expiry: l.expiry, qty: q, source: a.note })
            d.stockMoves.push({ id: uid('m_'), date: Date.now(), itemId: it.id, storeId, qty: delta, reason: a.reason, note: a.note, by: user.id })
          }
          return d
        }); setAdj(null); toast(changed ? `Stock updated (${changed} items)` : 'No changes')
      }} />}
    </>
  )
}

function AdjustModal({ db, storeId, adj, showCost, onClose, onSave }) {
  const [a, setA] = useState(adj)
  const [q, setQ] = useState('')
  const tracked = db.items.filter((i) => i.trackStock && !i.hasVariants)
  const matches = q ? tracked.filter((i) => (i.name + i.sku + codesOf(i).join(' ')).toLowerCase().includes(q.toLowerCase()) && !a.lines.some((l) => l.itemId === i.id)).slice(0, 6) : []
  const add = (i) => { setA({ ...a, lines: [...a.lines, { itemId: i.id, qty: '', cost: '' }] }); setQ('') }
  const count = a.reason === 'Inventory count'
  const qtyLabel = count ? 'Counted' : a.reason === 'Receive items' ? 'Add qty' : 'Remove qty'
  return (
    <Modal wide title={`${count ? 'Stock count' : 'Stock adjustment'} · ${storeName(db, storeId)}`} onClose={onClose} footer={<button className="btn primary" disabled={!a.lines.length} onClick={() => onSave(a)}>{count ? 'SAVE COUNT' : 'ADJUST'}</button>}>
      <div className="grid2">
        <Field label="Reason"><select className="input" value={a.reason} onChange={(e) => setA({ ...a, reason: e.target.value })}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select></Field>
        <Field label="Note"><input className="input" value={a.note} onChange={(e) => setA({ ...a, note: e.target.value })} placeholder="Supplier, invoice no…" /></Field>
      </div>
      <Field label="Add item (search or scan barcode)"><input className="input" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const ex = findCode(tracked, q)?.item || matches[0]; if (ex) add(ex) } }} />
        {matches.map((i) => <div key={i.id} className="list-item" onClick={() => add(i)}><span className="grow">{i.name}</span><span className="muted small">in stock {stockOf(i, storeId)}</span></div>)}</Field>
      {count && <div className="muted small" style={{ marginBottom: 6 }}>Leave a line empty to skip it. Only counted items change.</div>}
      <table className="tbl"><thead><tr><th>Item</th><th className="num">Expected</th><th>{qtyLabel}</th>{count && <th className="num">Difference</th>}{a.reason === 'Receive items' && showCost && <th>Unit cost</th>}{a.reason === 'Receive items' && <th>Expiry</th>}<th /></tr></thead>
        <tbody>{a.lines.map((l, k) => { const it = db.items.find((i) => i.id === l.itemId); const exp = stockOf(it, storeId); const upd = (p) => setA({ ...a, lines: a.lines.map((x, j) => (j === k ? { ...x, ...p } : x)) }); const diff = l.qty === '' ? null : r2(Number(l.qty) - exp); return (
          <tr key={l.itemId}><td>{it?.name}</td><td className="num">{exp}</td>
            <td><input className="input" style={{ width: 100 }} type="number" step="any" value={l.qty} onChange={(e) => upd({ qty: e.target.value })} /></td>
            {count && <td className="num" style={{ color: diff == null ? undefined : diff < 0 ? 'var(--danger)' : diff > 0 ? 'var(--ok)' : undefined }}>{diff == null ? '' : (diff > 0 ? '+' : '') + diff}</td>}
            {a.reason === 'Receive items' && showCost && <td><input className="input" style={{ width: 100 }} type="number" step="0.01" placeholder={String(it?.cost)} value={l.cost} onChange={(e) => upd({ cost: e.target.value })} /></td>}
            {a.reason === 'Receive items' && <td>{it?.trackExpiry ? <input className="input" style={{ width: 140, padding: 7 }} type="date" value={l.expiry || ''} onChange={(e) => upd({ expiry: e.target.value })} /> : <span className="muted small">—</span>}</td>}
            <td><button className="iconbtn" aria-label="Remove" onClick={() => setA({ ...a, lines: a.lines.filter((_, j) => j !== k) })}><Trash2 size={16} /></button></td></tr>) })}
          {!a.lines.length && <tr><td colSpan={5} className="muted">No items added</td></tr>}</tbody></table>
    </Modal>
  )
}

// ---------------- Customers ----------------
export function Customers({ db, setDb }) {
  const custFile = useRef()
  const s = db.settings
  const m = (n) => money(n, s)
  const [q, setQ] = useState('')
  const [edit, setEdit] = useState(null)
  const list = db.customers.filter((c) => !q || (c.name + ' ' + c.phone + ' ' + c.email).toLowerCase().includes(q.toLowerCase()))
  return (
    <>
      <Toolbar>
        <button className="btn primary" onClick={() => setEdit({ id: null, name: '', phone: '', email: '', note: '', points: 0, creditLimit: 0 })}><Plus size={16} />ADD CUSTOMER</button>
        <SearchBox value={q} onChange={setQ} />
        <div style={{ flex: 1 }} />
        <input ref={custFile} type="file" accept=".csv" hidden onChange={async (e) => {
          const fl = e.target.files[0]; e.target.value = ''; if (!fl) return
          const [h, ...rows] = parseCsv(await fl.text()); const ix = (n) => h.findIndex((x) => x.trim().toLowerCase() === n)
          const iN = ix('name') >= 0 ? ix('name') : ix('customer name'), iP = ix('phone'), iE = ix('email'), iPt = ix('points') >= 0 ? ix('points') : ix('points balance'), iNote = ix('note')
          if (iN < 0) return toast('CSV needs a "Name" column')
          let add = 0, upd = 0
          setDb((d) => { for (const r of rows) { const name = (r[iN] || '').trim(); if (!name) continue; const phone = iP >= 0 ? (r[iP] || '').trim() : ''
            const ex = d.customers.find((c) => (phone && c.phone === phone) || c.name.toLowerCase() === name.toLowerCase())
            const patch = { name, phone: phone || ex?.phone || '', email: iE >= 0 ? (r[iE] || '').trim() : ex?.email || '', note: iNote >= 0 ? r[iNote] || '' : ex?.note || '' }
            if (iPt >= 0 && r[iPt] !== '') patch.points = Math.max(0, Math.floor(Number(r[iPt]) || 0))
            if (ex) { Object.assign(ex, patch); upd++ } else { d.customers.push({ id: uid('cu_'), points: 0, visits: 0, spent: 0, createdAt: Date.now(), ...patch }); add++ } } return d })
          toast(`Customers: ${add} added, ${upd} updated`)
        }} />
        <button className="btn" onClick={() => custFile.current.click()}><Upload size={16} />Import</button>
        <button className="btn" onClick={() => downloadFile('customers.csv', toCsv([['Name', 'Phone', 'Email', 'Points', 'Visits', 'Total spent', 'Note'], ...db.customers.map((c) => [c.name, c.phone, c.email, c.points, c.visits, c.spent, c.note])]))}><Download size={16} />Export</button>
      </Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Customer</th><th className="hide-sm">Contacts</th><th className="num">Visits</th><th className="num hide-sm">Last visit</th><th className="num">Total spent</th><th className="num">Points</th></tr></thead>
        <tbody>{list.map((c) => <tr key={c.id} className="click" onClick={() => setEdit(c)}><td>{c.name}</td><td className="hide-sm muted">{[c.phone, c.email].filter(Boolean).join(' · ') || '—'}</td><td className="num">{c.visits}</td><td className="num hide-sm">{c.lastVisit ? fmtDT(c.lastVisit) : '—'}</td><td className="num">{m(c.spent)}</td><td className="num">{c.points}</td></tr>)}
          {!list.length && <tr><td colSpan={6} className="muted">No customers</td></tr>}</tbody></table></div>
      {edit && <Modal title={edit.id ? edit.name : 'New customer'} onClose={() => setEdit(null)} footer={<>
        {edit.id && <button className="btn danger" onClick={async () => { if (await askConfirm('Delete customer?')) { setDb((d) => { d.customers = d.customers.filter((c) => c.id !== edit.id); return d }); setEdit(null) } }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!edit.name.trim() || !phoneOk(edit.phone) || !emailOk(edit.email)} onClick={() => { const v = { ...edit, phone: String(edit.phone || '').trim(), email: String(edit.email || '').trim(), points: Math.max(0, Math.floor(Number(edit.points) || 0)), creditLimit: Math.max(0, Number(edit.creditLimit) || 0) }; setDb((d) => { if (v.id) Object.assign(d.customers.find((c) => c.id === v.id), v); else d.customers.push({ ...v, id: uid('cu_'), visits: 0, spent: 0, createdAt: Date.now() }); return d }); setEdit(null) }}>SAVE</button></>}>
        <Field label="Name"><input autoFocus className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Phone"><input className="input" type="tel" value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />{!phoneOk(edit.phone) && <span className="small" style={{ color: 'var(--danger)' }}>Use digits only, e.g. 012-345 6789</span>}</Field>
          <Field label="Email"><input className="input" type="email" value={edit.email || ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} />{!emailOk(edit.email) && <span className="small" style={{ color: 'var(--danger)' }}>Not a valid email, e.g. name@gmail.com</span>}</Field>
        </div>
        <Field label="Member card / code (optional — scan it at the POS to add the customer)"><input className="input" value={edit.code || ''} onChange={(e) => setEdit({ ...edit, code: e.target.value.trim() })} placeholder="Scan the card barcode" /></Field>
        <div className="grid2">
          <Field label="Points balance"><input className="input" type="number" value={edit.points} onChange={(e) => setEdit({ ...edit, points: e.target.value })} /></Field>
          <Field label={`Credit limit (hutang), ${db.settings.currency}`}><input className="input" type="number" step="1" value={edit.creditLimit ?? 0} onChange={(e) => setEdit({ ...edit, creditLimit: e.target.value })} /></Field>
        </div>
        {levelsOf(db).length > 0 && <Field label="Price level"><select className="input" value={edit.priceLevelId || ''} onChange={(e) => setEdit({ ...edit, priceLevelId: e.target.value || null })}><option value="">Normal prices</option>{levelsOf(db).map((lv) => <option key={lv.id} value={lv.id}>{lv.name}</option>)}</select></Field>}
        <Field label="Note"><textarea className="input" rows={2} value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
        {edit.id && <>
          <h4>Recent purchases</h4>
          {db.receipts.filter((r) => r.customerId === edit.id).slice(-8).reverse().map((r) => <div key={r.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}><span className="grow">#{r.no} · {fmtDT(r.date)}</span><b>{m(r.total)}</b></div>)}
        </>}
      </Modal>}
    </>
  )
}

// ---------------- Employees ----------------
export function Employees({ db, setDb, user }) {
  const [edit, setEdit] = useState(null)
  const [pinErr, setPinErr] = useState('')
  const [saving, setSaving] = useState(false)
  // PINs are stored scrambled: an existing PIN can't be shown, only replaced
  const open = (e) => { setPinErr(''); setEdit(e) }
  const pinOk = edit && (edit.newPin ? /^\d{4}$/.test(edit.newPin) : !!edit.id && hasPin(db.employees.find((x) => x.id === edit.id)))
  const save = async () => {
    if (saving) return
    const id = edit.id || uid('e_')
    const { newPin, ...rest } = edit
    let pinHash = null
    if (newPin) {
      if (WEAK_PINS.includes(newPin)) return setPinErr('Too easy to guess — choose another PIN')
      setSaving(true)
      try {
        if (await pinInUse(db.employees, newPin, edit.id)) { setSaving(false); return setPinErr('PIN already used') }
        pinHash = await hashPin(newPin, id)
      } catch (e) { setSaving(false); return setPinErr(e.message) }
      setSaving(false)
    }
    setDb((d) => {
      const x = edit.id ? d.employees.find((y) => y.id === edit.id) : null
      if (x) { Object.assign(x, rest); if (pinHash) { x.pinHash = pinHash; delete x.pin } } else d.employees.push({ ...rest, id, pinHash })
      return d
    })
    setEdit(null); toast('Employee saved')
  }
  const roleName = (id) => db.roles.find((r) => r.id === id)?.name || '—'
  const shops = (e) => (!e.storeIds?.length ? 'All shops' : e.storeIds.map((id) => storeName(db, id).replace(/^sini mart /i, '')).join(', '))
  const owners = db.employees.filter((e) => e.roleId === 'r_owner').length
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => open({ id: null, name: '', newPin: '', roleId: 'r_cashier', storeIds: [], phone: '' })}><Plus size={16} />ADD EMPLOYEE</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Name</th><th>Role</th><th className="hide-sm">Shops</th><th className="num">Sales (30 days)</th></tr></thead>
        <tbody>{db.employees.map((e) => { const since = Date.now() - 30 * 86400000; const v = db.receipts.filter((r) => r.employeeId === e.id && r.date >= since).reduce((a, r) => a + r.subtotal - r.discountTotal, 0); return (
          <tr key={e.id} className="click" onClick={() => { const { pin: _p, pinHash: _h, ...rest } = e; open({ ...rest, newPin: '', storeIds: e.storeIds || [] }) }}><td>{e.name}</td><td><span className="badge">{roleName(e.roleId)}</span></td><td className="hide-sm muted">{shops(e)}</td><td className="num">{money(v, db.settings)}</td></tr>) })}</tbody></table></div>
      {edit && <Modal title={edit.id ? 'Edit employee' : 'Add employee'} onClose={() => setEdit(null)} footer={<>
        {edit.id && edit.id !== user.id && <button className="btn danger" onClick={() => { setDb((d) => { d.employees = d.employees.filter((x) => x.id !== edit.id); return d }); setEdit(null) }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!edit.name.trim() || !pinOk || saving} onClick={save}>SAVE</button></>}>
        <Field label="Name"><input autoFocus className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label={edit.id ? 'New 4-digit PIN' : '4-digit PIN'}><input className="input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} placeholder={edit.id ? 'Leave empty to keep' : ''} value={edit.newPin} onChange={(e) => { setPinErr(''); setEdit({ ...edit, newPin: e.target.value.replace(/\D/g, '') }) }} />{pinErr && <span className="small" style={{ color: 'var(--danger)' }}>{pinErr}</span>}</Field>
          <Field label="Phone (optional)"><input className="input" value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
        </div>
        <Field label="Role"><select className="input" value={edit.roleId} disabled={edit.id === user.id || (edit.roleId === 'r_owner' && owners <= 1)} onChange={(e) => setEdit({ ...edit, roleId: e.target.value })}>{db.roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></Field>
        <Field label="Works at">
          <label className="check"><input type="checkbox" checked={!edit.storeIds.length} onChange={(e) => setEdit({ ...edit, storeIds: e.target.checked ? [] : [db.stores[0].id] })} />All shops</label>
          {edit.storeIds.length > 0 && db.stores.map((x) => <label key={x.id} className="check" style={{ paddingLeft: 24 }}><input type="checkbox" checked={edit.storeIds.includes(x.id)} onChange={(e) => { const ids = e.target.checked ? [...edit.storeIds, x.id] : edit.storeIds.filter((y) => y !== x.id); setEdit({ ...edit, storeIds: ids.length ? ids : [] }) }} />{x.name}</label>)}
        </Field>
      </Modal>}
    </>
  )
}

// ---------------- Settings ----------------
export function SettingsPage({ db, setDb, cloud }) {

  const s = db.settings
  const [f, setF] = useState(s)
  const [tax, setTax] = useState(null)
  const fileRef = useRef()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const save = () => { setDb((d) => { d.settings = { ...d.settings, ...f, cashRounding: Number(f.cashRounding) || 0, loyaltyPercent: Number(f.loyaltyPercent) || 0, pointValue: Number(f.pointValue) || 0.01, targetMargin: Number(f.targetMargin) || 20, expiryWarnDays: Number(f.expiryWarnDays) || 30 }; return d }); toast('Settings saved') }
  const live = (k, v) => { setF({ ...f, [k]: v }); setDb((d) => { d.settings[k] = v; return d }) }
  return (
    <div style={{ maxWidth: 760 }}>
      {cloud && <div className="card card-pad"><h4>Cloud sync — all shops & devices</h4><CloudSync db={db} cloud={cloud} app="bo" /></div>}
      <div className="card card-pad">
        <h4>Store & receipt</h4>
        <div className="grid2">
          <Field label="Business name"><input className="input" value={f.storeName} onChange={set('storeName')} /></Field>
          <Field label="Phone"><input className="input" value={f.phone} onChange={set('phone')} /></Field>
        </div>
        <div className="muted small" style={{ marginBottom: 12 }}>Each shop's own name, address and phone are set in Shops and printed on its receipts.</div>
        <Field label="Receipt header"><input className="input" value={f.receiptHeader} onChange={set('receiptHeader')} /></Field>
        <Field label="Receipt footer"><input className="input" value={f.receiptFooter} onChange={set('receiptFooter')} /></Field>
        <div className="grid2">
          <Field label="Currency symbol"><input className="input" value={f.currency} onChange={set('currency')} /></Field>
          <Field label="Cash rounding"><select className="input" value={f.cashRounding} onChange={set('cashRounding')}><option value={0}>None</option><option value={0.05}>0.05</option><option value={0.1}>0.10</option><option value={0.5}>0.50</option><option value={1}>1.00</option></select></Field>
        </div>
        <Field label="Payment types (comma separated)"><input className="input" value={f.paymentTypes.join(', ')} onChange={(e) => setF({ ...f, paymentTypes: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
        <Field label="Predefined ticket names (comma separated)"><input className="input" value={(f.predefinedTickets || []).join(', ')} onChange={(e) => setF({ ...f, predefinedTickets: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} /></Field>
        <h4 style={{ marginTop: 10 }}>Loyalty</h4>
        <SwitchRow label="Loyalty points" hint="Customers earn points on every purchase and can redeem them as a discount" checked={f.loyaltyEnabled} onChange={(v) => setF({ ...f, loyaltyEnabled: v })} />
        <div className="grid2" style={{ marginTop: 12 }}>
          <Field label="Points earned (% of sale value)"><input className="input" type="number" step="0.1" value={f.loyaltyPercent} onChange={set('loyaltyPercent')} /></Field>
          <Field label={`Value of 1 point (${f.currency})`}><input className="input" type="number" step="0.01" value={f.pointValue} onChange={set('pointValue')} /></Field>
        </div>
        <h4 style={{ marginTop: 10 }}>Pricing, credit & expiry</h4>
        <div className="grid2">
          <Field label="Target margin % (price suggestions)"><input className="input" type="number" value={f.targetMargin} onChange={set('targetMargin')} /></Field>
          <Field label="Round suggested prices"><select className="input" value={f.priceRounding} onChange={set('priceRounding')}><option value="none">No rounding</option><option value="0.05">Up to 0.05</option><option value="0.10">Up to 0.10</option><option value="0.50">Up to 0.50</option><option value=".90">End in .90</option><option value=".99">End in .99</option></select></Field>
          <Field label="Warn about expiry (days before)"><input className="input" type="number" value={f.expiryWarnDays} onChange={set('expiryWarnDays')} /></Field>
        </div>
        <SwitchRow label="Allow credit (hutang)" hint="Customers with a credit limit can pay later at the POS" checked={f.creditEnabled !== false} onChange={(v) => setF({ ...f, creditEnabled: v })} />
        <button className="btn primary" onClick={save}>SAVE SETTINGS</button>
      </div>

      <div className="card card-pad"><DeviceSettings db={db} />
        <DuitNowCard db={db} setDb={setDb} />
      </div>

      <PosOptionsCard db={db} setDb={setDb} />
      <PriceLevelsCard db={db} setDb={setDb} />
      <AlertsCard db={db} setDb={setDb} />

      <div className="card card-pad">
        <h4>Features</h4>
        <SwitchRow label="Open tickets" hint="Save orders and finish them later" checked={f.openTicketsEnabled} onChange={(v) => live('openTicketsEnabled', v)} />
        <SwitchRow label="Require open shift to sell" hint="Track cash drawer per shift" checked={f.requireShift} onChange={(v) => live('requireShift', v)} />
        <SwitchRow label="Time clock" hint="Staff clock in and out with their PIN on the POS; hours show in Timecards" checked={f.timeClockEnabled} onChange={(v) => live('timeClockEnabled', v)} />
        <SwitchRow label="Block selling when out of stock" hint="Off: the cashier only gets a warning" checked={f.blockNegativeStock} onChange={(v) => live('blockNegativeStock', v)} />
        <SwitchRow label="Names in CAPITAL letters" hint="Item, category and discount names are saved in capitals however they are typed" checked={f.upperNames !== false} onChange={(v) => live('upperNames', v)} />
        <SwitchRow label="Show customer name on receipt" checked={f.receiptShowCustomer !== false} onChange={(v) => live('receiptShowCustomer', v)} />
        <SwitchRow label="Show item comments on receipt" checked={f.receiptShowComments !== false} onChange={(v) => live('receiptShowComments', v)} />
        <SwitchRow label="Dark mode" checked={f.darkMode} onChange={(v) => live('darkMode', v)} />
      </div>

      <div className="card card-pad">
        <div className="row" style={{ marginBottom: 8 }}><h4 className="grow" style={{ margin: 0 }}>Taxes</h4><button className="btn sm" onClick={() => setTax({ id: null, name: '', rate: '', inclusive: false, enabled: true })}><Plus size={14} />Add tax</button></div>
        {db.taxes.map((t) => <div key={t.id} className="list-item" onClick={() => setTax(t)}><span className="grow">{t.name}</span><span className="muted">{t.rate}% · {t.inclusive ? 'included in price' : 'added to price'} · {db.items.filter((i) => i.taxIds.includes(t.id)).length} items</span></div>)}
        {!db.taxes.length && <div className="muted">No taxes</div>}
      </div>

      <div className="card card-pad">
        <h4>Data</h4>
        <div className="muted small" style={{ marginBottom: 12 }}>{cloud?.cfg?.orgId ? 'Everything is saved in the cloud. A backup file is still handy before big changes.' : 'All data is stored in this browser on this device. Back it up regularly — or turn on cloud sync.'}{db.settings.demo ? ' This device still has demo data — remove it in Settings → Go live.' : ''}</div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => downloadFile(`sinimart-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(db), 'application/json')}><Download size={16} />Backup</button>
          <input ref={fileRef} type="file" accept=".json" hidden onChange={async (e) => { const fl = e.target.files[0]; if (!fl) return; try { const d = JSON.parse(await fl.text()); if (!d.items || !d.settings) throw 0; const md = migrate(d); setDb(() => md); setF(md.settings); toast('Backup restored') } catch { toast('Not a valid backup file') } e.target.value = '' }} />
          <button className="btn" onClick={() => fileRef.current.click()}><Upload size={16} />Restore</button>
          <button className="btn danger" onClick={async () => { if (await askConfirm('Delete all receipts, shifts and stock history? Items and customers stay.')) { setDb((d) => { d.receipts = []; d.shifts = []; d.stockMoves = []; d.openTickets = []; d.settings.nextReceiptNo = 1; d.customers.forEach((c) => { c.visits = 0; c.spent = 0 }); return d }); toast('Sales data cleared') } }}>Clear sales data</button>
        </div>
      </div>

      {tax && <Modal title={tax.id ? 'Edit tax' : 'Create tax'} onClose={() => setTax(null)} footer={<>
        {tax.id && <button className="btn danger" onClick={() => { setDb((d) => { d.taxes = d.taxes.filter((t) => t.id !== tax.id); d.items.forEach((i) => { i.taxIds = i.taxIds.filter((x) => x !== tax.id) }); return d }); setTax(null) }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!tax.name.trim() || tax.rate === ''} onClick={() => { const v = { ...tax, rate: Number(tax.rate) }; const applyAll = v.applyAll; delete v.applyAll; setDb((d) => { let id = v.id; if (id) Object.assign(d.taxes.find((t) => t.id === id), v); else { id = uid('t_'); d.taxes.push({ ...v, id }) } if (applyAll) d.items.forEach((i) => { if (!i.taxIds.includes(id)) i.taxIds.push(id) }); return d }); setTax(null) }}>SAVE</button></>}>
        <Field label="Name"><input autoFocus className="input" value={tax.name} onChange={(e) => setTax({ ...tax, name: e.target.value })} /></Field>
        <Field label="Rate (%)"><input className="input" type="number" step="0.01" value={tax.rate} onChange={(e) => setTax({ ...tax, rate: e.target.value })} /></Field>
        <Field label="Type"><div className="seg" style={{ alignSelf: 'flex-start' }}><button className={!tax.inclusive ? 'on' : ''} onClick={() => setTax({ ...tax, inclusive: false })}>Added to price</button><button className={tax.inclusive ? 'on' : ''} onClick={() => setTax({ ...tax, inclusive: true })}>Included in price</button></div></Field>
        <label className="check"><input type="checkbox" checked={!!tax.applyAll} onChange={(e) => setTax({ ...tax, applyAll: e.target.checked })} />Apply to all existing items</label>
      </Modal>}
    </div>
  )
}
