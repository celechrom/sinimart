// Price tags (shelf) and barcode stickers: label printers, A4 sticker sheets,
// or the receipt printer (printed as an image, e.g. Sunmi built-in printers).
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import JsBarcode from 'jsbarcode'
import { Printer, Search, Plus, Trash2, Tags, X, ArrowUp, ArrowDown, SlidersHorizontal } from 'lucide-react'
import { money, fmtDate, rightNow } from '../core/format'
import { Modal, toast, askConfirm, PrintBus, printWhenDrawn, rowButton } from '../core/ui'
import { storeName, ALL } from '../core/model'
import { priceOf } from './catalog'
import { useStore } from '../core/store'
import { findCode } from './catalog'
import { unitsOf } from './units'
import { promoPriceFor, activePromos } from '../sales/promotions'
import {
  printerReady,
  sendBytes,
  rasterBytes,
  printerCfg,
  labelPrinterOn,
  labelCfg,
  sendLabel,
} from '../devices/printer'
import { readText, writeText } from '../core/device'
import { searchItems } from './catalog'

export const SIZES = {
  'tag-50x30': { label: 'Label roll 50 × 30 mm', w: 50, h: 30 },
  'tag-40x30': { label: 'Label roll 40 × 30 mm', w: 40, h: 30 },
  'tag-60x40': { label: 'Label roll 60 × 40 mm', w: 60, h: 40 },
  'stk-38x25': { label: 'Sticker 38 × 25 mm', w: 38, h: 25 },
  'a4-24': { label: 'A4 sheet, 24 per page (70 × 37 mm)', w: 70, h: 37, sheet: { cols: 3, rows: 8, mx: 0, my: 0 } },
  'a4-40': {
    label: 'A4 sheet, 40 per page (52.5 × 29.7 mm)',
    w: 52.5,
    h: 29.7,
    sheet: { cols: 4, rows: 10, mx: 0, my: 0 },
  },
  'rcpt-80': { label: 'Receipt printer 80 mm', w: 72, h: 38, raster: true },
  'rcpt-58': { label: 'Receipt printer 58 mm', w: 48, h: 32, raster: true },
}

function isEan13(c) {
  if (!/^\d{13}$/.test(c)) return false
  let s = 0
  for (let i = 0; i < 12; i++) s += +c[i] * (i % 2 ? 3 : 1)
  return (10 - (s % 10)) % 10 === +c[12]
}
export function Barcode({ code, height = 28, width = 1.4, fontSize = 10 }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current || !code) return
    try {
      JsBarcode(ref.current, code, {
        format: isEan13(code) ? 'EAN13' : 'CODE128',
        height,
        width,
        fontSize,
        margin: 0,
        background: 'transparent',
        displayValue: true,
      })
    } catch {
      ref.current.innerHTML = ''
    }
  }, [code, height, width, fontSize])
  return code ? <svg ref={ref} className="bc" /> : null
}

// Shelf price tag layout: the owner picks which sections show, their order and size, and can add own text
export const TAG_FIELDS = {
  sku: 'SKU',
  category: 'Category',
  supplier: 'Supplier',
  description: 'Description',
  shop: 'Shop name',
  date: 'Date printed',
}
export const DEFAULT_TAG = [
  { id: 'name', type: 'name', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'price', type: 'price', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'badge', type: 'badge', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'extra', type: 'extra', show: true, size: 'm', bold: false, align: 'left' },
  { id: 'barcode', type: 'barcode', show: true, size: 'm', bold: false, align: 'left' },
  { id: 'sku', type: 'field', field: 'sku', text: '', show: true, size: 's', bold: false, align: 'right' },
]
export const tagLayout = (s) => (Array.isArray(s?.tagLayout) && s.tagLayout.length ? s.tagLayout : DEFAULT_TAG)
const TAG_NAMES = {
  name: 'Item name',
  price: 'Price',
  badge: 'Promo badge',
  extra: 'Carton / pack line',
  barcode: 'Barcode',
}
const PT = { name: { s: 7, m: 8.5, l: 10.5 }, price: { s: 14, m: 20, l: 27 }, text: { s: 6, m: 7.5, l: 10 } }
const PX = { name: { s: 20, m: 24, l: 30 }, price: { s: 48, m: 64, l: 84 }, text: { s: 15, m: 18, l: 24 } }
const fieldVal = (l, sec) => l.fields?.[sec.field] || ''
const secText = (l, sec) =>
  sec.type === 'text'
    ? sec.text
    : sec.type === 'field'
      ? fieldVal(l, sec)
        ? (sec.text || '') + fieldVal(l, sec)
        : ''
      : ''

// one label's content (also used for on-screen preview)
function LabelBody({ l, kind, s }) {
  const m = (n) => money(n, s)
  if (kind === 'sticker')
    return (
      <div className="lb lb-stk">
        <div className="lb-name1">{l.name}</div>
        <div className="lb-row">
          <b className="lb-p2">{l.price == null ? '' : m(l.promo?.price ?? l.price)}</b>
        </div>
        {l.code && <Barcode code={l.code} height={22} width={1.1} fontSize={8} />}
      </div>
    )
  return (
    <div className="lb lb-tag">
      {tagLayout(s)
        .filter((x) => x.show !== false)
        .map((sec) => {
          const base = {
            textAlign: sec.align || 'left',
            fontWeight: sec.bold === false ? 400 : undefined,
            alignSelf: 'stretch',
          }
          const band = sec.band ? { background: '#000', color: '#fff', padding: '0.4mm 1.2mm' } : {}
          if (sec.type === 'name')
            return (
              <div
                key={sec.id}
                className="lb-name"
                style={{ ...base, fontSize: PT.name[sec.size || 'm'] + 'pt', ...band }}
              >
                {l.name}
              </div>
            )
          if (sec.type === 'price')
            return l.promo && !l.promo.multi ? (
              <div
                key={sec.id}
                className="lb-promo"
                style={{
                  justifyContent: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                <span className="lb-was">{m(l.price)}</span>
                <b className="lb-p" style={{ fontSize: PT.price[sec.size || 'm'] + 'pt' }}>
                  {m(l.promo.price)}
                </b>
              </div>
            ) : (
              <b
                key={sec.id}
                className="lb-p"
                style={{
                  ...base,
                  fontSize: PT.price[sec.size || 'm'] + 'pt',
                  fontWeight: sec.bold === false ? 400 : 900,
                }}
              >
                {l.price == null ? '' : m(l.price)}
              </b>
            )
          if (sec.type === 'badge')
            return l.promo ? (
              <div
                key={sec.id}
                className="lb-badge"
                style={{
                  alignSelf: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                {l.promo.multi ? l.promo.label : 'PROMO'}
                {l.promoEnd ? ` · until ${fmtDate(l.promoEnd)}` : ''}
              </div>
            ) : null
          if (sec.type === 'extra')
            return l.extra ? (
              <div key={sec.id} className="lb-extra" style={{ ...base, fontSize: PT.text[sec.size || 'm'] + 'pt' }}>
                {l.extra}
              </div>
            ) : null
          if (sec.type === 'barcode')
            return l.code ? (
              <div
                key={sec.id}
                style={{
                  display: 'flex',
                  justifyContent: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                  marginTop: 'auto',
                }}
              >
                <Barcode code={l.code} height={18} width={1} fontSize={7} />
              </div>
            ) : null
          const t = secText(l, sec)
          return t ? (
            <div key={sec.id} style={{ ...base, fontSize: PT.text[sec.size || 'm'] + 'pt', lineHeight: 1.15, ...band }}>
              {t}
            </div>
          ) : null
        })}
    </div>
  )
}

// the owner's tag designer: show / hide, order, size, own text lines
function TagDesigner({ db, setDb, onClose }) {
  const [rows, setRows] = useState(() => tagLayout(db.settings).map((x) => ({ ...x })))
  const set = (i, p) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const move = (i, d) =>
    setRows((r) => {
      const j = i + d
      if (j < 0 || j >= r.length) return r
      const n = [...r]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  const addText = () =>
    setRows((r) => [
      ...r,
      {
        id: 't' + Date.now().toString(36),
        type: 'text',
        text: 'Your text',
        show: true,
        size: 's',
        bold: true,
        align: 'center',
        band: false,
      },
    ])
  const addField = () =>
    setRows((r) => [
      ...r,
      {
        id: 'f' + Date.now().toString(36),
        type: 'field',
        field: 'category',
        text: '',
        show: true,
        size: 's',
        bold: false,
        align: 'left',
      },
    ])
  const save = () => {
    setDb((d) => {
      d.settings.tagLayout = rows
      return d
    })
    toast('Price tag design saved')
    onClose()
  }
  const reset = () => setRows(DEFAULT_TAG.map((x) => ({ ...x })))
  const sample = {
    name: 'SAMPLE ITEM 500G',
    price: 12.9,
    promo: null,
    extra: 'CARTON 12: RM 139.00',
    code: '9556001234567',
    sku: 'SKU-1',
    fields: {
      sku: 'SKU-1',
      category: 'Drinks',
      supplier: 'Yee Lee',
      description: 'Sample description',
      shop: db.stores[0]?.name || 'Shop',
      date: fmtDate(new Date(rightNow())),
    },
  }
  const s2 = { ...db.settings, tagLayout: rows }
  return (
    <Modal
      title="Design the price tag"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={reset}>
            Reset to standard
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Save design
          </button>
        </>
      }
    >
      <div className="row" style={{ gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 420px' }}>
          <div className="small muted" style={{ marginBottom: 8 }}>
            Tick what to show, move sections up or down, change the size, or add your own lines (e.g. “Halal”, “Fresh
            daily”, a slogan, or the supplier).
          </div>
          {rows.map((x, i) => (
            <div
              key={x.id}
              className="row"
              style={{
                gap: 6,
                alignItems: 'center',
                padding: '6px 0',
                borderBottom: '1px solid var(--line)',
                flexWrap: 'wrap',
              }}
            >
              <label className="tick">
                <input
                  type="checkbox"
                  checked={x.show !== false}
                  onChange={(e) => set(i, { show: e.target.checked })}
                  aria-label={'Show ' + (TAG_NAMES[x.type] || x.text || x.field)}
                />
              </label>
              <div style={{ flex: '1 1 140px', minWidth: 120 }}>
                {x.type === 'text' ? (
                  <input
                    className="input"
                    value={x.text}
                    onChange={(e) => set(i, { text: e.target.value })}
                    placeholder="Your text"
                    aria-label="Your text"
                  />
                ) : x.type === 'field' ? (
                  <div className="row" style={{ gap: 4 }}>
                    <input
                      className="input"
                      style={{ width: 90 }}
                      value={x.text}
                      onChange={(e) => set(i, { text: e.target.value })}
                      placeholder="Label:"
                      aria-label="Label before"
                    />
                    <select
                      className="input"
                      style={{ minWidth: 120, width: 'auto' }}
                      value={x.field}
                      onChange={(e) => set(i, { field: e.target.value })}
                      aria-label="Item information"
                    >
                      {Object.entries(TAG_FIELDS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <b className="small">{TAG_NAMES[x.type]}</b>
                )}
              </div>
              {x.type !== 'badge' && x.type !== 'barcode' && (
                <select
                  className="input"
                  style={{ width: 'auto' }}
                  value={x.size || 'm'}
                  onChange={(e) => set(i, { size: e.target.value })}
                  aria-label="Size"
                >
                  <option value="s">Small</option>
                  <option value="m">Medium</option>
                  <option value="l">Large</option>
                </select>
              )}
              <select
                className="input"
                style={{ width: 'auto' }}
                value={x.align || 'left'}
                onChange={(e) => set(i, { align: e.target.value })}
                aria-label="Align"
              >
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
              {(x.type === 'text' || x.type === 'name') && (
                <label className="small tick">
                  <input type="checkbox" checked={!!x.band} onChange={(e) => set(i, { band: e.target.checked })} />{' '}
                  Black band
                </label>
              )}
              <button className="iconbtn" aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp size={15} />
              </button>
              <button className="iconbtn" aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown size={15} />
              </button>
              {(x.type === 'text' || x.type === 'field') && (
                <button
                  className="iconbtn"
                  aria-label="Remove"
                  onClick={() => setRows((r) => r.filter((_, k) => k !== i))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={addText}>
              <Plus size={15} />
              Add a text line
            </button>
            <button className="btn" onClick={addField}>
              <Plus size={15} />
              Add item information
            </button>
          </div>
        </div>
        <div style={{ flex: '0 0 auto' }}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Preview ({SIZES[readText('sinimart-label-size', 'tag-50x30')]?.label || ''})
          </div>
          {(() => {
            const z = SIZES[readText('sinimart-label-size', 'tag-50x30')] || SIZES['tag-50x30']
            return (
              <div className="lb-preview" style={{ zoom: 1.6 }}>
                <div
                  className="lb-cell"
                  style={{
                    width: z.w + 'mm',
                    height: z.h + 'mm',
                    background: '#fff',
                    color: '#000',
                    boxShadow: 'var(--shadow)',
                    borderRadius: 3,
                  }}
                >
                  <LabelBody l={sample} kind="tag" s={s2} />
                </div>
              </div>
            )
          })()}
          <div className="small muted" style={{ marginTop: 8, maxWidth: 260 }}>
            If the tag looks full, hide a section or make the sizes smaller — what you see here is what prints.
          </div>
        </div>
      </div>
    </Modal>
  )
}

export function LabelsPage({ db, setDb }) {
  const s = db.settings
  const { storeId: ctxStore } = useStore()
  const [shop, setShop] = useState(ctxStore && ctxStore !== ALL ? ctxStore : db.stores[0].id)
  const [kind, setKind] = useState(() => readText('sinimart-label-kind', 'tag'))
  const [size, setSize] = useState(() => readText('sinimart-label-size', 'tag-50x30'))
  const [list, setList] = useState([]) // { key, itemId, unitId, copies }
  const [q, setQ] = useState('')
  const [printing, setPrinting] = useState(false)
  const [sending, setSending] = useState(false) // a second tap must not print the labels twice
  const [design, setDesign] = useState(false)
  useEffect(() => {
    writeText('sinimart-label-kind', kind)
    writeText('sinimart-label-size', size)
  }, [kind, size])

  const sellable = db.items.filter((i) => !i.hasVariants)
  const matches = searchItems(sellable, q, 8)
  const add = (itemId, unitId = 'base', copies = 1) =>
    setList((L) =>
      L.some((x) => x.itemId === itemId && x.unitId === unitId)
        ? L
        : [...L, { key: itemId + unitId, itemId, unitId, copies }],
    )
  const queue = (db.tagQueue || []).filter((t) => db.items.some((i) => i.id === t.id && !i.hasVariants))
  const recent = useMemo(() => {
    const since = rightNow() - 7 * 86400000
    const ids = new Set()
    for (const r of db.receivings)
      if (r.status === 'accepted' && (r.acceptedAt || 0) >= since && r.storeId === shop)
        for (const row of r.rows) if (row.include && row.itemId) ids.add(row.itemId)
    return [...ids]
  }, [db.receivings, shop])
  const promoEnds = Object.fromEntries(activePromos(db, { storeId: shop }).map((p) => [p.id, p.end]))

  const labels = list.flatMap((x) => {
    const it = db.items.find((i) => i.id === x.itemId)
    if (!it) return []
    const u = unitsOf(it).find((y) => y.id === x.unitId) || unitsOf(it)[0]
    const base = priceOf(it, shop)
    const price = u.id === 'base' ? base : u.price == null ? null : Number(u.price)
    const promo = u.id === 'base' && base != null ? promoPriceFor(db, it, shop, base) : null
    const carton = u.id === 'base' ? (it.units || []).find((y) => y.price != null) : null
    const extra =
      u.id !== 'base'
        ? `${u.qty} × ${it.unitName || 'PCS'} · ${money(price / u.qty, s)} each`
        : carton
          ? `${carton.name} ${carton.qty}: ${money(carton.price, s)}`
          : ''
    const promoObj = (db.promotions || []).find((p) => p.name === promo?.label)
    const one = {
      name: it.name + (u.id !== 'base' ? ` (${u.name})` : ''),
      price,
      promo,
      promoEnd: promoObj ? promoEnds[promoObj.id] : null,
      extra,
      code: u.id === 'base' ? it.barcode : u.barcode,
      sku: it.sku,
      fields: {
        sku: it.sku || '',
        category: db.categories.find((c) => c.id === it.categoryId)?.name || '',
        supplier: db.suppliers.find((c) => c.id === it.supplierId)?.name || '',
        description: it.description || '',
        shop: storeName(db, shop),
        date: fmtDate(new Date()),
      },
    }
    return Array.from({ length: Math.max(1, Number(x.copies) || 1) }, () => one)
  })
  const sz = SIZES[size]

  const doPrint = async () => {
    if (!labels.length || sending) return
    if (labelPrinterOn() && !sz.sheet && !sz.raster) {
      setSending(true)
      try {
        for (const x of labels) {
          const { bits, wBytes, h } = await rasterLabel(x, kind, sz, s, labelCfg().dpi)
          await sendLabel(bits, wBytes, h, sz.w, sz.h)
        }
        toast(
          `${labels.length} label${labels.length === 1 ? '' : 's'} sent to ${labelCfg().name || 'the label printer'}`,
        )
      } catch (e) {
        toast('Label printer: ' + (e.message || e))
      } finally {
        setSending(false)
      }
      return
    }
    if (sz.raster) {
      if (!printerReady()) {
        toast('Set up the receipt printer first (Settings → Printer & display)')
        return
      }
      setSending(true)
      try {
        for (const l of labels) {
          const { bits, wBytes, h } = await rasterLabel(l, kind, sz, s)
          await sendBytes(rasterBytes(bits, wBytes, h, printerCfg().width))
        }
        toast(`${labels.length} labels sent to printer`)
      } catch (e) {
        toast('Printer: ' + (e.message || e))
      } finally {
        setSending(false)
      }
      return
    }
    PrintBus.set?.(null)
    setPrinting(true)
  }
  useEffect(() => {
    if (!printing) return
    const style = document.createElement('style')
    style.textContent = sz.sheet
      ? '@media print{@page{size:A4;margin:0}}'
      : `@media print{@page{size:${sz.w}mm ${sz.h}mm;margin:0}}`
    document.head.appendChild(style)
    const done = () => {
      setPrinting(false)
      style.remove()
    }
    window.addEventListener('afterprint', done, { once: true })
    printWhenDrawn(document.getElementById('print-root')).catch(done)
    return () => window.removeEventListener('afterprint', done)
  }, [printing]) // eslint-disable-line

  const host = document.getElementById('print-root')
  const sheetStyle = sz.sheet
    ? {
        display: 'grid',
        gridTemplateColumns: `repeat(${sz.sheet.cols}, ${sz.w}mm)`,
        gridAutoRows: `${sz.h}mm`,
        width: '210mm',
      }
    : {}
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          <button className={kind === 'tag' ? 'on' : ''} onClick={() => setKind('tag')}>
            Shelf price tag
          </button>
          <button className={kind === 'sticker' ? 'on' : ''} onClick={() => setKind('sticker')}>
            Barcode sticker
          </button>
        </div>
        <select aria-label="Label size" className="input" value={size} onChange={(e) => setSize(e.target.value)}>
          {Object.entries(SIZES).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
        </select>
        <select aria-label="Shop prices" className="input" value={shop} onChange={(e) => setShop(e.target.value)}>
          {db.stores.map((x) => (
            <option key={x.id} value={x.id}>
              Prices: {x.name}
            </option>
          ))}
        </select>
        {kind === 'tag' && (
          <button className="btn" onClick={() => setDesign(true)}>
            <SlidersHorizontal size={16} />
            DESIGN TAG
          </button>
        )}
        <div style={{ flex: 1 }} />
        <span className="small muted">
          {labelPrinterOn() && !sz.sheet && !sz.raster
            ? 'Prints to: ' + (labelCfg().name || labelCfg().mode)
            : 'Prints with the print dialog'}
        </span>
        <button className="btn primary" disabled={!labels.length || sending} onClick={doPrint}>
          <Printer size={16} />
          {sending ? (
            'SENDING…'
          ) : (
            <>
              PRINT {labels.length || ''} LABEL{labels.length === 1 ? '' : 'S'}
            </>
          )}
        </button>
      </div>
      <div className="row" style={{ alignItems: 'flex-start', gap: 18, flexWrap: 'wrap' }}>
        <div className="card card-pad" style={{ flex: '1 1 380px' }}>
          <div className="row" style={{ position: 'relative', marginBottom: 10 }}>
            <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
            <input
              className="input"
              aria-label="Add an item"
              style={{ paddingLeft: 32 }}
              placeholder="Add item — search or scan barcode"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  const ex = findCode(sellable, q)?.item || matches[0]
                  if (ex) {
                    add(ex.id)
                    setQ('')
                  }
                }
              }}
            />
          </div>
          {matches.map((i) => (
            <div
              key={i.id}
              className="list-item"
              {...rowButton(() => {
                add(i.id)
                setQ('')
              })}
            >
              <span className="grow">{i.name}</span>
              <Plus size={16} />
            </div>
          ))}
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, margin: '6px 0 12px' }}>
            {queue.length > 0 && (
              <button className="btn sm" onClick={() => queue.forEach((t) => add(t.id))}>
                <Tags size={14} />
                Prices changed ({queue.length})
              </button>
            )}
            {recent.length > 0 && (
              <button className="btn sm" onClick={() => recent.forEach((id) => add(id))}>
                Received this week ({recent.length})
              </button>
            )}
            {activePromos(db, { storeId: shop }).length > 0 && (
              <button
                className="btn sm"
                onClick={() => {
                  for (const p of activePromos(db, { storeId: shop }))
                    for (const i of sellable)
                      if (
                        p.itemIds?.includes(i.id) ||
                        p.itemIds?.includes(i.parentId) ||
                        p.categoryIds?.includes(i.categoryId)
                      )
                        add(i.id)
                }}
              >
                Items on promotion
              </button>
            )}
            {list.length > 0 && (
              <button className="btn sm ghost" onClick={() => setList([])}>
                <X size={14} />
                Clear
              </button>
            )}
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Unit</th>
                <th className="num">Copies</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((x, k) => {
                const it = db.items.find((i) => i.id === x.itemId)
                return (
                  <tr key={x.key}>
                    <td>{it?.name}</td>
                    <td>
                      <select
                        aria-label="Unit"
                        className="input"
                        style={{ width: 'auto', padding: 6 }}
                        value={x.unitId}
                        onChange={(e) => setList(list.map((y, j) => (j === k ? { ...y, unitId: e.target.value } : y)))}
                      >
                        {unitsOf(it).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                            {u.qty > 1 ? ' ' + u.qty : ''}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">
                      <input
                        aria-label="Copies"
                        className="input rv-n"
                        style={{ width: 64 }}
                        type="number"
                        min="1"
                        value={x.copies}
                        onChange={(e) => setList(list.map((y, j) => (j === k ? { ...y, copies: e.target.value } : y)))}
                      />
                    </td>
                    <td>
                      <button
                        className="iconbtn"
                        aria-label="Remove"
                        onClick={() => setList(list.filter((_, j) => j !== k))}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                )
              })}
              {!list.length && (
                <tr>
                  <td colSpan={4} className="muted">
                    Add items to print their tags. Tip: "Prices changed" lists every item whose price changed since its
                    last tag.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {queue.length > 0 && (
            <button
              className="btn sm ghost"
              style={{ marginTop: 10 }}
              onClick={async () => {
                if (await askConfirm('Mark all changed-price tags as printed?'))
                  setDb((d) => {
                    d.tagQueue = []
                    return d
                  })
              }}
            >
              Mark changed prices as printed
            </button>
          )}
        </div>
        <div style={{ flex: '1 1 320px' }}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Preview · {sz.label} · {storeName(db, shop)}
          </div>
          <div className="lb-preview">
            {labels.slice(0, 12).map((l, i) => (
              <div key={i} className="lb-cell" style={{ width: sz.w + 'mm', height: sz.h + 'mm' }}>
                <LabelBody l={l} kind={kind} s={s} />
              </div>
            ))}
          </div>
          {labels.length > 12 && <div className="small muted">+{labels.length - 12} more</div>}
        </div>
      </div>
      {design && <TagDesigner db={db} setDb={setDb} onClose={() => setDesign(false)} />}
      {printing &&
        host &&
        createPortal(
          <div className="lb-print" style={sheetStyle}>
            {labels.map((l, i) => (
              <div
                key={i}
                className="lb-cell"
                style={{ width: sz.w + 'mm', height: sz.h + 'mm', breakAfter: sz.sheet ? 'auto' : 'page' }}
              >
                <LabelBody l={l} kind={kind} s={s} />
              </div>
            ))}
          </div>,
          host,
        )}
    </>
  )
}

// Draw one label as a 1-bit image for receipt printers (203 dpi ≈ 8 dots/mm)
// dpi: 203 (8 dots/mm), 300 (12 dots/mm) or 600 (24 dots/mm). The design is laid out in 8-dots/mm units and drawn k times finer.
async function rasterLabel(l, kind, sz, s, dpi = 203) {
  const k = dpi / 203
  const W = Math.round((sz.w * 8) / 8) * 8,
    H = Math.round(sz.h * 8)
  const PW = Math.ceil((sz.w * 8 * k) / 8) * 8,
    PH = Math.round(sz.h * 8 * k)
  const c = document.createElement('canvas')
  c.width = PW
  c.height = PH
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, PW, PH)
  g.scale(k, k)
  g.fillStyle = '#000'
  const font = (px, w = 700) => `${w} ${px}px Arial, sans-serif`
  const wrap = (t, px, maxW, maxLines) => {
    g.font = font(px)
    const words = t.split(' ')
    const lines = []
    let cur = ''
    for (const w of words) {
      const n = cur ? cur + ' ' + w : w
      if (g.measureText(n).width > maxW && cur) {
        lines.push(cur)
        cur = w
      } else cur = n
    }
    if (cur) lines.push(cur)
    return lines.slice(0, maxLines)
  }
  let y = 26
  if (kind === 'sticker') {
    for (const ln of wrap(l.name, 24, W - 8, 1)) {
      g.font = font(24)
      g.fillText(ln, 4, y)
      y += 28
    }
    const price = l.promo && !l.promo.multi ? l.promo.price : l.price
    if (price != null) {
      g.font = font(40, 900)
      g.fillText(money(price, s), 4, y + 36)
      y += 44
    }
    if (l.promo) {
      g.font = font(20)
      g.fillText(l.promo.multi ? l.promo.label : `PROMO (was ${money(l.price, s)})`, 4, y + 14)
      y += 22
    }
  } else {
    const X = (txt, al) => {
      const w = g.measureText(txt).width
      return al === 'center' ? Math.max(2, (W - w) / 2) : al === 'right' ? Math.max(2, W - w - 4) : 4
    }
    // barcode picture (drawn at the printer's real resolution so the bars stay crisp)
    let bcImg = null
    if (l.code) {
      const bc = document.createElement('canvas')
      try {
        JsBarcode(bc, l.code, {
          format: isEan13(l.code) ? 'EAN13' : 'CODE128',
          height: Math.round(36 * k),
          width: Math.max(2, Math.round(2 * k)),
          fontSize: Math.round(18 * k),
          fontOptions: 'bold',
          textMargin: Math.round(2 * k),
          margin: 0,
        })
        bcImg = bc
      } catch {
        /* */
      }
    }
    // draws one section at y, or only measures it (dry); returns its height
    const put = (sec, y0, dry) => {
      const al = sec.align || 'left',
        sz2 = sec.size || 'm',
        w = sec.bold === false ? 400 : 700
      let y1 = y0
      if (sec.type === 'name') {
        for (const ln of wrap(l.name, PX.name[sz2], W - 8, 2)) {
          if (!dry) {
            g.font = font(PX.name[sz2], w)
            if (sec.band) {
              g.fillRect(0, y1 - PX.name[sz2] + 2, W, PX.name[sz2] + 6)
              g.fillStyle = '#fff'
            }
            g.fillText(ln, X(ln, al), y1)
            g.fillStyle = '#000'
          }
          y1 += PX.name[sz2] + 4
        }
      } else if (sec.type === 'price') {
        const price = l.promo && !l.promo.multi ? l.promo.price : l.price
        if (price != null) {
          if (!dry) {
            g.font = font(PX.price[sz2], sec.bold === false ? 400 : 900)
            const t = money(price, s)
            g.fillText(t, X(t, al), y1 + PX.price[sz2] * 0.9)
          }
          y1 += PX.price[sz2] + 4
        }
      } else if (sec.type === 'badge') {
        if (l.promo) {
          if (!dry) {
            g.font = font(20)
            const t = l.promo.multi ? l.promo.label : `PROMO (was ${money(l.price, s)})`
            g.fillText(t, X(t, al), y1 + 14)
          }
          y1 += 22
        }
      } else if (sec.type === 'extra') {
        if (l.extra) {
          if (!dry) {
            g.font = font(PX.text[sz2], 400)
            g.fillText(l.extra, X(l.extra, al), y1 + 14)
          }
          y1 += PX.text[sz2] + 6
        }
      } else if (sec.type === 'barcode') {
        if (bcImg) {
          const bw = Math.min(bcImg.width / k, W - 8),
            bh = (bcImg.height / k) * (bw / (bcImg.width / k))
          if (!dry) {
            const bx = al === 'center' ? (W - bw) / 2 : al === 'right' ? W - bw - 4 : 4
            g.drawImage(bcImg, bx, y1, bw, bh)
          }
          y1 += bh + 4
        }
      } else {
        const t = secText(l, sec)
        if (t) {
          if (!dry) {
            g.font = font(PX.text[sz2], w)
            if (sec.band) {
              g.fillRect(0, y1, W, PX.text[sz2] + 6)
              g.fillStyle = '#fff'
            }
            g.fillText(t, X(t, al), y1 + PX.text[sz2])
            g.fillStyle = '#000'
          }
          y1 += PX.text[sz2] + 6
        }
      }
      return y1 - y0
    }
    const secs = tagLayout(s).filter((x) => x.show !== false)
    const bi = secs.findIndex((x) => x.type === 'barcode')
    const head = bi < 0 ? secs : secs.slice(0, bi),
      tail = bi < 0 ? [] : secs.slice(bi)
    for (const sec of head) y += put(sec, y, false)
    // the barcode and everything under it sit at the bottom of the tag, like the preview
    let th = 0
    for (const sec of tail) th += put(sec, 0, true)
    y = Math.max(y, H - th - 2)
    for (const sec of tail) y += put(sec, y, false)
  }
  if (kind === 'sticker' && l.code) {
    const bc = document.createElement('canvas')
    try {
      JsBarcode(bc, l.code, {
        format: isEan13(l.code) ? 'EAN13' : 'CODE128',
        height: Math.round(40 * k),
        width: Math.max(2, Math.round(2 * k)),
        fontSize: Math.round(18 * k),
        fontOptions: 'bold',
        margin: 0,
      })
      const bw = Math.min(bc.width / k, W),
        bh = Math.min(bc.height / k, H - y - 2)
      if (bh > 30) g.drawImage(bc, W - bw - 4, H - bh - 2, bw, bh)
    } catch {
      /* */
    }
  }
  const img = g.getImageData(0, 0, PW, PH).data
  const wBytes = PW / 8,
    bits = new Uint8Array(wBytes * PH)
  for (let yy = 0; yy < PH; yy++)
    for (let x = 0; x < PW; x++) {
      const i = (yy * PW + x) * 4
      if (img[i] < 140) bits[yy * wBytes + (x >> 3)] |= 0x80 >> (x & 7)
    }
  return { bits, wBytes, h: PH }
}
