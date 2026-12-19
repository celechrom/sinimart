// Price tags (shelf) and barcode stickers: label printers, A4 sticker sheets,
// or the receipt printer (printed as an image, e.g. Sunmi built-in printers).
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer, Search, Plus, Trash2, Tags, X, SlidersHorizontal } from 'lucide-react'
import { money, fmtDate, rightNow } from '../core/format'
import { toast, askConfirm, PrintBus, printWhenDrawn, rowButton } from '../core/ui'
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
import { SIZES } from './tagLayout'
import { LabelBody } from './LabelBody'
import { rasterLabel } from './labelRaster'
import { TagDesigner } from './TagDesigner'
import { storeName, ALL } from '../core/shops'
import { byId } from '../core/lookup'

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
  const queue = (db.tagQueue || []).filter((t) => {
    const i = byId(db.items).get(t.id)
    return i && !i.hasVariants
  })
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
    const it = byId(db.items).get(x.itemId)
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
                const it = byId(db.items).get(x.itemId)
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
