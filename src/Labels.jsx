// Price tags (shelf) and barcode stickers: label printers, A4 sticker sheets,
// or the receipt printer (printed as an image, e.g. Sunmi built-in printers).
import { useEffect, useMemo, useRef, useState } from 'react'
import { matchOrder } from './sorted'
import { createPortal } from 'react-dom'
import JsBarcode from 'jsbarcode'
import { Printer, Search, Plus, Trash2, Tags, X } from 'lucide-react'
import { money, fmtDate } from './lib'
import { Field, toast, askConfirm, PrintBus } from './ui'
import { priceOf, storeName, ALL } from './model'
import { useStore } from './store'
import { promoPriceFor, unitsOf, activePromos, findCode } from './retail'
import { printerReady, sendBytes, rasterBytes, printerCfg } from './printer'

export const SIZES = {
  'tag-50x30': { label: 'Label roll 50 × 30 mm', w: 50, h: 30 },
  'tag-40x30': { label: 'Label roll 40 × 30 mm', w: 40, h: 30 },
  'tag-60x40': { label: 'Label roll 60 × 40 mm', w: 60, h: 40 },
  'stk-38x25': { label: 'Sticker 38 × 25 mm', w: 38, h: 25 },
  'a4-24': { label: 'A4 sheet, 24 per page (70 × 37 mm)', w: 70, h: 37, sheet: { cols: 3, rows: 8, mx: 0, my: 0 } },
  'a4-40': { label: 'A4 sheet, 40 per page (52.5 × 29.7 mm)', w: 52.5, h: 29.7, sheet: { cols: 4, rows: 10, mx: 0, my: 0 } },
  'rcpt-80': { label: 'Receipt printer 80 mm', w: 72, h: 38, raster: true },
  'rcpt-58': { label: 'Receipt printer 58 mm', w: 48, h: 32, raster: true },
}

function isEan13(c) { if (!/^\d{13}$/.test(c)) return false; let s = 0; for (let i = 0; i < 12; i++) s += +c[i] * (i % 2 ? 3 : 1); return (10 - (s % 10)) % 10 === +c[12] }
export function Barcode({ code, height = 28, width = 1.4, fontSize = 10 }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current || !code) return
    try { JsBarcode(ref.current, code, { format: isEan13(code) ? 'EAN13' : 'CODE128', height, width, fontSize, margin: 0, background: 'transparent', displayValue: true }) }
    catch { ref.current.innerHTML = '' }
  }, [code, height, width, fontSize])
  return code ? <svg ref={ref} className="bc" /> : null
}

// one label's content (also used for on-screen preview)
function LabelBody({ l, kind, s }) {
  const m = (n) => money(n, s)
  if (kind === 'sticker') return (
    <div className="lb lb-stk">
      <div className="lb-name1">{l.name}</div>
      <div className="lb-row"><b className="lb-p2">{l.price == null ? '' : m(l.promo?.price ?? l.price)}</b></div>
      {l.code && <Barcode code={l.code} height={22} width={1.1} fontSize={8} />}
    </div>
  )
  return (
    <div className="lb lb-tag">
      <div className="lb-name">{l.name}</div>
      {l.promo && !l.promo.multi ? <div className="lb-promo"><span className="lb-was">{m(l.price)}</span><b className="lb-p">{m(l.promo.price)}</b></div>
        : <b className="lb-p">{l.price == null ? '' : m(l.price)}</b>}
      {l.promo && <div className="lb-badge">{l.promo.multi ? l.promo.label : 'PROMO'}{l.promoEnd ? ` · until ${fmtDate(l.promoEnd)}` : ''}</div>}
      {l.extra && <div className="lb-extra">{l.extra}</div>}
      <div className="lb-foot">{l.code ? <Barcode code={l.code} height={18} width={1} fontSize={7} /> : <span />}<span className="lb-date">{l.sku}</span></div>
    </div>
  )
}

export function LabelsPage({ db, setDb }) {
  const s = db.settings
  const { storeId: ctxStore } = useStore()
  const [shop, setShop] = useState(ctxStore && ctxStore !== ALL ? ctxStore : db.stores[0].id)
  const [kind, setKind] = useState(() => localStorage.getItem('sm-label-kind') || 'tag')
  const [size, setSize] = useState(() => localStorage.getItem('sm-label-size') || 'tag-50x30')
  const [list, setList] = useState([]) // { key, itemId, unitId, copies }
  const [q, setQ] = useState('')
  const [printing, setPrinting] = useState(false)
  useEffect(() => { try { localStorage.setItem('sm-label-kind', kind); localStorage.setItem('sm-label-size', size) } catch { /* */ } }, [kind, size])

  const sellable = db.items.filter((i) => !i.hasVariants)
  const matches = q ? sellable.filter((i) => (i.name + ' ' + (i.sku || '') + ' ' + (i.barcode || '')).toLowerCase().includes(q.toLowerCase())).sort(matchOrder(q)).slice(0, 8) : []
  const add = (itemId, unitId = 'base', copies = 1) => setList((L) => L.some((x) => x.itemId === itemId && x.unitId === unitId) ? L : [...L, { key: itemId + unitId, itemId, unitId, copies }])
  const queue = (db.tagQueue || []).filter((t) => db.items.some((i) => i.id === t.id && !i.hasVariants))
  const recent = useMemo(() => { const since = Date.now() - 7 * 86400000; const ids = new Set(); for (const r of db.receivings) if (r.status === 'accepted' && (r.acceptedAt || 0) >= since && (r.storeId === shop)) for (const row of r.rows) if (row.include && row.itemId) ids.add(row.itemId); return [...ids] }, [db.receivings, shop])
  const promoEnds = Object.fromEntries(activePromos(db, { storeId: shop }).map((p) => [p.id, p.end]))

  const labels = list.flatMap((x) => {
    const it = db.items.find((i) => i.id === x.itemId); if (!it) return []
    const u = unitsOf(it).find((y) => y.id === x.unitId) || unitsOf(it)[0]
    const base = priceOf(it, shop)
    const price = u.id === 'base' ? base : (u.price == null ? null : Number(u.price))
    const promo = u.id === 'base' && base != null ? promoPriceFor(db, it, shop, base) : null
    const carton = u.id === 'base' ? (it.units || []).find((y) => y.price != null) : null
    const extra = u.id !== 'base' ? `${u.qty} × ${it.unitName || 'PCS'} · ${money(price / u.qty, s)} each` : carton ? `${carton.name} ${carton.qty}: ${money(carton.price, s)}` : ''
    const promoObj = (db.promotions || []).find((p) => p.name === promo?.label)
    const one = { name: it.name + (u.id !== 'base' ? ` (${u.name})` : ''), price, promo, promoEnd: promoObj ? promoEnds[promoObj.id] : null, extra, code: u.id === 'base' ? it.barcode : u.barcode, sku: it.sku }
    return Array.from({ length: Math.max(1, Number(x.copies) || 1) }, () => one)
  })
  const sz = SIZES[size]

  const doPrint = async () => {
    if (!labels.length) return
    if (sz.raster) {
      if (!printerReady()) { toast('Set up the receipt printer first (Settings → Printer & display)'); return }
      try { for (const l of labels) { const { bits, wBytes, h } = await rasterLabel(l, kind, sz, s); await sendBytes(rasterBytes(bits, wBytes, h, printerCfg().width)) } toast(`${labels.length} labels sent to printer`) }
      catch (e) { toast('Printer: ' + (e.message || e)) }
      return
    }
    PrintBus.set?.(null)
    setPrinting(true)
  }
  useEffect(() => {
    if (!printing) return
    const style = document.createElement('style')
    style.textContent = sz.sheet ? '@media print{@page{size:A4;margin:0}}' : `@media print{@page{size:${sz.w}mm ${sz.h}mm;margin:0}}`
    document.head.appendChild(style)
    const done = () => { setPrinting(false); style.remove() }
    window.addEventListener('afterprint', done, { once: true })
    const t = setTimeout(() => { try { window.print() } catch { done() } }, 150)
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done) }
  }, [printing]) // eslint-disable-line

  const host = document.getElementById('print-root')
  const sheetStyle = sz.sheet ? { display: 'grid', gridTemplateColumns: `repeat(${sz.sheet.cols}, ${sz.w}mm)`, gridAutoRows: `${sz.h}mm`, width: '210mm' } : {}
  return (
    <>
      <div className="toolbar">
        <div className="seg"><button className={kind === 'tag' ? 'on' : ''} onClick={() => setKind('tag')}>Shelf price tag</button><button className={kind === 'sticker' ? 'on' : ''} onClick={() => setKind('sticker')}>Barcode sticker</button></div>
        <select className="input" value={size} onChange={(e) => setSize(e.target.value)}>{Object.entries(SIZES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
        <select className="input" value={shop} onChange={(e) => setShop(e.target.value)}>{db.stores.map((x) => <option key={x.id} value={x.id}>Prices: {x.name}</option>)}</select>
        <div style={{ flex: 1 }} />
        <button className="btn primary" disabled={!labels.length} onClick={doPrint}><Printer size={16} />PRINT {labels.length || ''} LABEL{labels.length === 1 ? '' : 'S'}</button>
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18, flexWrap: 'wrap' }}>
        <div className="card card-pad" style={{ flex: '1 1 380px' }}>
          <div className="row" style={{ position: 'relative', marginBottom: 10 }}><Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 32 }} placeholder="Add item — search or scan barcode" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { const ex = findCode(sellable, q)?.item || matches[0]; if (ex) { add(ex.id); setQ('') } } }} /></div>
          {matches.map((i) => <div key={i.id} className="list-item" onClick={() => { add(i.id); setQ('') }}><span className="grow">{i.name}</span><Plus size={16} /></div>)}
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '6px 0 12px' }}>
            {queue.length > 0 && <button className="btn sm" onClick={() => queue.forEach((t) => add(t.id))}><Tags size={14} />Prices changed ({queue.length})</button>}
            {recent.length > 0 && <button className="btn sm" onClick={() => recent.forEach((id) => add(id))}>Received this week ({recent.length})</button>}
            {activePromos(db, { storeId: shop }).length > 0 && <button className="btn sm" onClick={() => { for (const p of activePromos(db, { storeId: shop })) for (const i of sellable) if (p.itemIds?.includes(i.id) || p.itemIds?.includes(i.parentId) || p.categoryIds?.includes(i.categoryId)) add(i.id) }}>Items on promotion</button>}
            {list.length > 0 && <button className="btn sm ghost" onClick={() => setList([])}><X size={14} />Clear</button>}
          </div>
          <table className="tbl"><thead><tr><th>Item</th><th>Unit</th><th className="num">Copies</th><th /></tr></thead>
            <tbody>{list.map((x, k) => { const it = db.items.find((i) => i.id === x.itemId); return (
              <tr key={x.key}><td>{it?.name}</td>
                <td><select className="input" style={{ width: 'auto', padding: 6 }} value={x.unitId} onChange={(e) => setList(list.map((y, j) => (j === k ? { ...y, unitId: e.target.value } : y)))}>{unitsOf(it).map((u) => <option key={u.id} value={u.id}>{u.name}{u.qty > 1 ? ' ' + u.qty : ''}</option>)}</select></td>
                <td className="num"><input className="input rv-n" style={{ width: 64 }} type="number" min="1" value={x.copies} onChange={(e) => setList(list.map((y, j) => (j === k ? { ...y, copies: e.target.value } : y)))} /></td>
                <td><button className="iconbtn" aria-label="Remove" onClick={() => setList(list.filter((_, j) => j !== k))}><Trash2 size={16} /></button></td></tr>) })}
              {!list.length && <tr><td colSpan={4} className="muted">Add items to print their tags. Tip: "Prices changed" lists every item whose price changed since its last tag.</td></tr>}</tbody></table>
          {queue.length > 0 && <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={async () => { if (await askConfirm('Mark all changed-price tags as printed?')) setDb((d) => { d.tagQueue = []; return d }) }}>Mark changed prices as printed</button>}
        </div>
        <div style={{ flex: '1 1 320px' }}>
          <div className="small muted" style={{ marginBottom: 6 }}>Preview · {sz.label} · {storeName(db, shop)}</div>
          <div className="lb-preview">{labels.slice(0, 12).map((l, i) => <div key={i} className="lb-cell" style={{ width: sz.w + 'mm', height: sz.h + 'mm' }}><LabelBody l={l} kind={kind} s={s} /></div>)}</div>
          {labels.length > 12 && <div className="small muted">+{labels.length - 12} more</div>}
        </div>
      </div>
      {printing && host && createPortal(
        <div className="lb-print" style={sheetStyle}>{labels.map((l, i) => <div key={i} className="lb-cell" style={{ width: sz.w + 'mm', height: sz.h + 'mm', breakAfter: sz.sheet ? 'auto' : 'page' }}><LabelBody l={l} kind={kind} s={s} /></div>)}</div>, host)}
    </>
  )
}

// Draw one label as a 1-bit image for receipt printers (203 dpi ≈ 8 dots/mm)
async function rasterLabel(l, kind, sz, s) {
  const W = Math.round(sz.w * 8 / 8) * 8, H = Math.round(sz.h * 8)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000'
  const font = (px, w = 700) => `${w} ${px}px Arial, sans-serif`
  const wrap = (t, px, maxW, maxLines) => { g.font = font(px); const words = t.split(' '); const lines = []; let cur = ''; for (const w of words) { const n = cur ? cur + ' ' + w : w; if (g.measureText(n).width > maxW && cur) { lines.push(cur); cur = w } else cur = n } if (cur) lines.push(cur); return lines.slice(0, maxLines) }
  let y = 26
  for (const ln of wrap(l.name, 24, W - 8, kind === 'sticker' ? 1 : 2)) { g.font = font(24); g.fillText(ln, 4, y); y += 28 }
  const price = l.promo && !l.promo.multi ? l.promo.price : l.price
  if (price != null) { g.font = font(kind === 'sticker' ? 40 : 64, 900); g.fillText(money(price, s), 4, y + (kind === 'sticker' ? 36 : 58)); y += kind === 'sticker' ? 44 : 68 }
  if (l.promo) { g.font = font(20); g.fillText(l.promo.multi ? l.promo.label : `PROMO (was ${money(l.price, s)})`, 4, y + 14); y += 22 }
  if (l.extra) { g.font = font(18, 400); g.fillText(l.extra, 4, y + 14); y += 22 }
  if (l.code) {
    const bc = document.createElement('canvas')
    try { JsBarcode(bc, l.code, { format: isEan13(l.code) ? 'EAN13' : 'CODE128', height: 40, width: 2, fontSize: 16, margin: 0 }); const bh = Math.min(bc.height, H - y - 2); if (bh > 30) g.drawImage(bc, W - Math.min(bc.width, W) - 4, H - bh - 2, Math.min(bc.width, W), bh) } catch { /* */ }
  }
  const img = g.getImageData(0, 0, W, H).data
  const wBytes = W / 8, bits = new Uint8Array(wBytes * H)
  for (let yy = 0; yy < H; yy++) for (let x = 0; x < W; x++) { const i = (yy * W + x) * 4; if (img[i] < 128) bits[yy * wBytes + (x >> 3)] |= 0x80 >> (x & 7) }
  return { bits, wBytes, h: H }
}
