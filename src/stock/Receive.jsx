import { useMemo, useRef, useState } from 'react'
import {
  ScanLine,
  Camera,
  FilePlus2,
  ArrowLeft,
  Check,
  X,
  Trash2,
  Plus,
  Search,
  AlertTriangle,
  CircleCheck,
  Images,
  Pencil,
  Sparkles,
} from 'lucide-react'
import { autoSkus } from '../core/data'
import { money, r2, uid, fmtDT } from '../core/format'
import { Modal, Field, toast, askConfirm, rowButton } from '../core/ui'
import { normText } from './ocr/parse'
import { draftFromRows, makeRow, nameScore, MATCH_OK } from './ocr/match'
import { aiCall, aiReady, photoForAi } from '../ai/ai'
import { ItemModal } from '../items/Items'
import { addStock, stockOf, storeName, nameCase, ALL } from '../core/model'
import { useStore } from '../core/store'
import { receiveOnPO } from './Purchasing'
import { showForSale } from './stockRules'
import { recordPrice, costAlert } from '../items/priceHistory'
import { recordPurchase } from './supplierItems'
import { addBatch } from './batches'
import { matchesText, findBarcode } from '../items/catalog'

const STATUS = {
  pending: ['Waiting for approval', 'badge'],
  accepted: ['Accepted', 'badge green'],
  rejected: ['Rejected', 'badge red'],
}
const FLAG = {
  unmatched: ['Pick item', 'red'],
  check: ['Check match', ''],
  math: ['Qty × price ≠ amount', ''],
  repaired: ['Decimal point fixed', ''],
  price: ['Cost differs from usual', ''],
}

// Stock update when a receiving is accepted
export function applyReceiving(d, rec, user, updateCost) {
  const sup = rec.supplier.trim()
  const rows = rec.rows.filter((r) => r.include && r.itemId && Number.isFinite(r.stockQty) && r.stockQty !== 0) // a negative line is goods returned to the supplier
  // the supplier first, so every item bought here is tagged with it and its price is kept by supplier
  let sp = sup ? d.suppliers.find((s) => normText(s.name) === normText(sup)) : null
  if (sup && !sp) {
    sp = { id: uid('sp_'), name: sup, phone: '', note: '', contact: '', email: '', address: '', terms: '' }
    d.suppliers.push(sp)
  }
  const po = rec.poId ? d.purchaseOrders.find((p) => p.id === rec.poId) : null
  // lines on the linked purchase order are received through the PO (updates its received qty)
  const onPO = po ? rows.filter((r) => r.stockQty > 0 && po.lines.some((l) => l.itemId === r.itemId)) : []
  if (po && onPO.length) {
    const q = {}
    for (const r of onPO) q[r.itemId] = r2((q[r.itemId] || 0) + r.stockQty)
    // invoice price wins over PO price when updating cost
    for (const r of onPO) {
      const l = po.lines.find((x) => x.itemId === r.itemId)
      if (updateCost && r.unitCost > 0) l.cost = r2(r.unitCost * (l.unitQty || 1))
    }
    receiveOnPO(d, po.id, q, user, 'Invoice ' + (rec.invoiceNo || ''))
  }
  for (const row of rows) {
    const it = d.items.find((i) => i.id === row.itemId)
    if (!it) continue
    if (row.stockQty > 0) showForSale(d, it)
    if (row.expiry && row.stockQty > 0)
      addBatch(d, {
        itemId: it.id,
        storeId: rec.storeId,
        expiry: row.expiry,
        qty: row.stockQty,
        source: [sup, rec.invoiceNo].filter(Boolean).join(' '),
      })
    if (!onPO.includes(row)) {
      if (updateCost && row.unitCost > 0 && row.stockQty > 0) {
        // returns never change the cost
        const have = Math.max(0, stockOf(it, ALL)),
          oldCost = it.cost
        it.cost =
          have + row.stockQty > 0
            ? r2((have * it.cost + row.stockQty * row.unitCost) / (have + row.stockQty))
            : row.unitCost
        recordPrice(d, {
          itemId: it.id,
          field: 'cost',
          old: oldCost,
          value: it.cost,
          by: user.id,
          source: 'Invoice ' + (rec.invoiceNo || ''),
        })
        costAlert(d, it, it.lastCost ?? oldCost, row.unitCost)
        it.lastCost = row.unitCost
      }
      if (row.stockQty > 0)
        recordPurchase(d, {
          itemId: it.id,
          supplier: sup,
          unitCost: row.unitCost,
          qty: row.stockQty,
          source: 'Invoice ' + (rec.invoiceNo || ''),
          by: user.id,
          storeId: rec.storeId,
        })
      addStock(it, rec.storeId, row.stockQty)
      if (!it.trackStock) it.trackStock = true
      d.stockMoves.push({
        id: uid('m_'),
        date: Date.now(),
        itemId: it.id,
        storeId: rec.storeId,
        qty: row.stockQty,
        reason: row.stockQty < 0 ? 'Return to supplier' : 'Receive items',
        note: [sup, rec.invoiceNo].filter(Boolean).join(' · '),
        by: user.id,
      })
    }
    // learn: this supplier's wording / code / barcode → this item (next scan matches automatically)
    if (row.desc) {
      d.ocrAliases[normText(sup) + '|' + normText(row.desc)] = {
        itemId: it.id,
        packSize: row.byPieces ? 1 : row.packSize,
        ...(row.byPieces ? { byPieces: true } : {}),
      }
      d.ocrAliases['*|' + normText(row.desc)] = {
        itemId: it.id,
        packSize: row.byPieces ? 1 : row.packSize,
        ...(row.byPieces ? { byPieces: true } : {}),
      }
    }
    if (row.code) {
      it.supplierCodes = [...new Set([...(it.supplierCodes || []), row.code])]
    }
    // learn the barcode: first one becomes the main barcode, others are kept as extra barcodes
    if (row.barcode && !findBarcode(d.items, row.barcode)) {
      if (!it.barcode) it.barcode = row.barcode
      else it.barcodes = [...(it.barcodes || []), row.barcode]
    }
  }
  const a = rec.ai || {}
  if (sp) {
    // fill what the invoice told us; never overwrite what the shop typed in
    if (!sp.phone && a.supplierPhone) sp.phone = a.supplierPhone
    if (!sp.email && a.supplierEmail) sp.email = a.supplierEmail
    if (!sp.address && a.supplierAddress) sp.address = a.supplierAddress
    if (!sp.terms && a.terms) sp.terms = a.terms + ' days'
    if (!sp.bank && a.bankAccount) sp.bank = a.bankAccount
  }
  const r = d.receivings.find((x) => x.id === rec.id)
  const done = { ...rec, status: 'accepted', acceptedAt: Date.now(), acceptedBy: user.id, images: [] }
  if (r) Object.assign(r, done)
  else d.receivings.push(done)
}

export function findDuplicate(db, rec) {
  if (!rec.invoiceNo) return null
  return db.receivings.find(
    (x) =>
      x.id !== rec.id &&
      x.status !== 'rejected' &&
      normText(x.invoiceNo) === normText(rec.invoiceNo) &&
      normText(x.supplier) === normText(rec.supplier),
  )
}

// Open purchase order from the same supplier for this shop with the most items in common
export function findPO(db, supplier, storeId, rows) {
  const open = db.purchaseOrders.filter(
    (p) =>
      ['ordered', 'partial'].includes(p.status) &&
      p.storeId === storeId &&
      (!supplier || normText(p.supplier) === normText(supplier)),
  )
  let best = null
  for (const p of open) {
    const n = rows.filter((r) => r.itemId && p.lines.some((l) => l.itemId === r.itemId)).length
    if (n && (!best || n > best.n)) best = { id: p.id, n }
  }
  return best?.id || null
}

// List screen
export default function ReceiveStock({ db, setDb, user, isManager, cloud }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [tab, setTab] = useState('pending')
  const [scan, setScan] = useState(null) // progress
  const [draft, setDraft] = useState(null)
  const fileRef = useRef()
  const camRef = useRef()
  const list = db.receivings
    .filter((r) => r.status === tab && (storeId === ALL || r.storeId === storeId))
    .sort((a, b) => b.createdAt - a.createdAt)
  const pendingCount = db.receivings.filter(
    (r) => r.status === 'pending' && (storeId === ALL || r.storeId === storeId),
  ).length

  // Invoices are only ever read by AI (Claude) — much better on handwriting, faded thermal paper and odd layouts.
  // There is no on-device reader any more: when AI can't be reached, the staff can try again or type the lines in.
  const readInvoice = async (files) => {
    if (!files.length) return
    for (;;) {
      let why = ''
      if (!aiReady(cloud))
        why =
          "This device isn't connected to Sini Mart cloud, so AI can't read the invoice. The owner connects it from the menu → Connect to cloud."
      else if (navigator.onLine === false) why = 'No internet — AI needs internet to read the invoice.'
      else {
        try {
          await runAi(files)
          return
        } catch (e) {
          why = e.message || String(e)
        }
      }
      const again = await askConfirm(
        <>
          <b>AI couldn't read the invoice</b>
          <p>{why}</p>
          <p>Try again, or close this and use “Enter manually”.</p>
        </>,
        { ok: 'TRY AGAIN', cancel: 'Close' },
      )
      if (!again) return
    }
  }
  const runAi = async (files) => {
    setScan({ page: 1, pages: files.length, step: 0 })
    const tick = setInterval(() => setScan((x) => (x ? { ...x, step: Math.min(x.step + 1, 3) } : x)), 3500)
    try {
      const shots = []
      for (const f of files.slice(0, 6)) shots.push(await photoForAi(f))
      const r = await aiCall(cloud, 'invoice', {
        images: shots.map(({ data, mediaType }) => ({ data, mediaType })),
        suppliers: (db.suppliers || []).map((x) => x.name),
      })
      const rows = (r.rows || []).map((x) => {
        const qty = Number(x.qty) || 0,
          unitPrice = x.unitPrice == null ? null : Number(x.unitPrice),
          amount = x.amount == null ? null : Number(x.amount)
        const mathOk =
          unitPrice != null && amount != null
            ? Math.abs(qty * unitPrice - amount) <= Math.max(0.05, amount * 0.02)
            : null
        const listPrice = x.listPrice == null ? null : Number(x.listPrice),
          discount = x.discount == null ? null : Number(x.discount)
        return {
          desc: x.desc || '',
          alt: x.itemName || '',
          itemName: x.itemName || '',
          listPrice,
          discount,
          code: x.code || '',
          barcode: (x.barcode || '').replace(/\D/g, ''),
          qty,
          unitPrice,
          amount,
          packSize: Number(x.packSize) > 1 ? Number(x.packSize) : 1,
          packHints: Number(x.packSize) > 1 ? [Number(x.packSize)] : [],
          uom: x.uom || '',
          raw: [x.code, x.desc, x.uom].filter(Boolean).join(' '),
          mathOk,
        }
      })
      const d = draftFromRows(
        { supplier: r.supplier || '', invoiceNo: r.invoiceNo || '', date: r.date || '', total: r.total ?? null },
        rows,
        db,
      )
      const terms = Number(r.paymentTermsDays) > 0 ? Number(r.paymentTermsDays) : null
      const ai = {
        terms,
        dueDate: r.dueDate || (terms && r.date ? addDays(r.date, terms) : ''),
        billTo: r.billTo || '',
        deliveryTo: r.deliveryTo || '',
        orderNo: r.orderNo || '',
        salesRep: r.salesRep || '',
        bankAccount: r.bankAccount || '',
        remarks: r.remarks || '',
        supplierAddress: r.supplierAddress || '',
        supplierPhone: r.supplierPhone || '',
        supplierEmail: r.supplierEmail || '',
      }
      setDraft({
        ai,
        poId: findPO(db, d.supplier, storeId, d.rows),
        storeId,
        id: uid('rv_'),
        createdAt: Date.now(),
        createdBy: user.id,
        status: 'new',
        source: 'ai',
        ...d,
        images: shots.map((p) => p.thumb),
        previews: shots.map((p) => p.preview),
        updateCost: true,
        note: '',
      })
      if (!d.rows.length) toast('No item lines found — retake the photo or enter manually')
    } finally {
      clearInterval(tick)
      setScan(null)
    }
  }

  if (draft)
    return (
      <Review
        db={db}
        setDb={setDb}
        user={user}
        isManager={isManager}
        draft={draft}
        key={draft.id}
        onClose={() => setDraft(null)}
      />
    )

  return (
    <>
      <div
        className="card card-pad"
        style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap', background: 'var(--brand-50)' }}
      >
        <ScanLine size={40} color="var(--brand-600)" />
        <div style={{ flex: 1, minWidth: 220 }}>
          <b style={{ fontSize: 17 }}>Scan a supplier invoice or delivery order</b>
          <div className="muted small">
            Take a clear, flat photo of each page (up to 6). <Sparkles size={12} /> AI reads it and matches the items,
            then they are reviewed {isManager ? 'and accepted' : 'by a manager'} before stock changes.
            {!aiReady(cloud) && <b> AI reads every invoice — connect this device to Sini Mart cloud first.</b>}
          </div>
        </div>
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            const f = [...e.target.files]
            e.target.value = ''
            readInvoice(f)
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const f = [...e.target.files]
            e.target.value = ''
            readInvoice(f)
          }}
        />
        <button
          className="btn primary"
          onClick={() => camRef.current.click()}
          title="Claude (AI) reads the photo — handwriting and faded paper too"
        >
          <Camera size={18} />
          SCAN INVOICE
        </button>
        <button className="btn" onClick={() => fileRef.current.click()}>
          <Images size={18} />
          Upload pages
        </button>
        <button
          className="btn"
          onClick={() =>
            setDraft({
              storeId,
              poId: null,
              id: uid('rv_'),
              createdAt: Date.now(),
              createdBy: user.id,
              status: 'new',
              source: 'manual',
              supplier: '',
              invoiceNo: '',
              invoiceDate: '',
              invoiceTotal: null,
              rows: [],
              images: [],
              previews: [],
              updateCost: true,
              note: '',
            })
          }
        >
          <FilePlus2 size={18} />
          Enter manually
        </button>
      </div>
      <div className="toolbar">
        <div className="seg">
          {['pending', 'accepted', 'rejected'].map((k) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {STATUS[k][0]}
              {k === 'pending' && pendingCount ? ` (${pendingCount})` : ''}
            </button>
          ))}
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Supplier</th>
              <th className="hide-sm">Invoice</th>
              <th className="hide-sm">Pay by</th>
              <th className="num">Lines</th>
              <th className="num">Amount</th>
              <th className="hide-sm">By</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => {
              const tot = r2(r.rows.filter((x) => x.include).reduce((a, x) => a + (x.amount || 0), 0))
              return (
                <tr
                  key={r.id}
                  className="click"
                  {...rowButton(() => setDraft({ ...structuredClone(r), previews: r.images || [] }))}
                >
                  <td>{fmtDT(r.createdAt)}</td>
                  <td>{r.supplier || '—'}</td>
                  <td className="hide-sm">{r.invoiceNo || '—'}</td>
                  <td className="hide-sm">{r.ai?.dueDate || '—'}</td>
                  <td className="num">{r.rows.filter((x) => x.include).length}</td>
                  <td className="num">{m(tot)}</td>
                  <td className="hide-sm">{db.employees.find((e) => e.id === r.createdBy)?.name}</td>
                  <td>
                    <span className={STATUS[r.status][1]}>{STATUS[r.status][0]}</span>
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={8} className="muted">
                  {tab === 'pending' ? 'Nothing waiting for approval' : 'None yet'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {scan && (
        <Modal title="Claude is reading your invoice" onClose={() => {}}>
          <div className="muted" style={{ marginBottom: 12 }}>
            <Sparkles size={14} /> {scan.pages} photo{scan.pages > 1 ? 's' : ''} sent to AI — it reads the whole
            invoice, not just the table.
          </div>
          {[
            'Reading the invoice header — supplier, number, date, terms',
            'Reading every item line, quantity and price',
            'Working out carton sizes and discounts',
            'Matching the lines to your items',
          ].map((t, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
                padding: '5px 0',
                opacity: i > scan.step ? 0.35 : 1,
              }}
            >
              {i < scan.step ? (
                <CircleCheck size={16} style={{ color: 'var(--ok)' }} />
              ) : i === scan.step ? (
                <Sparkles size={16} />
              ) : (
                <span style={{ width: 16 }} />
              )}
              <span>{t}</span>
            </div>
          ))}
          <div className="minibar" style={{ height: 8, marginTop: 12 }}>
            <i style={{ width: (scan.step + 1) * 25 + '%', transition: 'width .6s' }} />
          </div>
          <div className="muted small" style={{ marginTop: 10 }}>
            Needs internet. Usually 10–25 seconds.
          </div>
        </Modal>
      )}
    </>
  )
}
function addDays(iso, n) {
  const t = new Date(iso + 'T00:00:00')
  if (isNaN(t)) return ''
  t.setDate(t.getDate() + n)
  return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
}

// Review screen
function Review({ db, setDb, user, isManager, draft, onClose }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [d, setD] = useState(draft)
  const [page, setPage] = useState(0)
  const [hover, setHover] = useState(null)
  const [pick, setPick] = useState(null) // row key
  const [newItem, setNewItem] = useState(null)
  const readOnly = d.status === 'accepted' || d.status === 'rejected'
  const itemById = useMemo(() => Object.fromEntries(db.items.map((i) => [i.id, i])), [db.items])

  const refresh = (row) => {
    const it = itemById[row.itemId]
    const unitCost = row.unitPrice != null ? row.unitPrice / (Number(row.packSize) || 1) : null
    const priceOk = it && it.cost && unitCost != null ? Math.abs(unitCost - it.cost) / it.cost <= 0.35 : null
    return makeRow({ ...row, priceOk })
  }
  const newItemFor = (row) => {
    const unitCost = row.unitCost ? r2(row.unitCost) : ''
    return {
      id: null,
      name: nameCase(db, row.itemName ? row.itemName : titleCase(row.desc)),
      categoryId: null,
      description: '',
      price: row.unitCost ? Math.ceil(row.unitCost * 1.25 * 10) / 10 : '',
      cost: unitCost,
      sku: row.code || '',
      barcode: row.barcode || '',
      trackStock: true,
      stockBy: {},
      priceBy: {},
      lowStock: 5,
      soldBy: 'each',
      taxIds: [],
      color: null,
      available: true,
      addedAt: Date.now(),
      image: null,
    }
  }
  const createUnmatched = async () => {
    const todo = inc.filter((r) => !r.itemId && (r.itemName || r.desc))
    if (!todo.length) return
    const made = todo.map((r) => ({ r, it: newItemFor(r) }))
    if (
      !(await askConfirm(
        <>
          <b>
            Create {made.length} new item{made.length === 1 ? '' : 's'}?
          </b>
          <p>
            {made
              .map(
                ({ it }) =>
                  `${it.name} — cost ${it.cost === '' ? '?' : m(it.cost)} each, selling ${it.price === '' ? 'price not set' : m(it.price)}`,
              )
              .join(' · ')}
          </p>
          <p className="small">Selling price is cost + 25%, rounded up. Change it later under Item list.</p>
        </>,
        { ok: 'Create' },
      ))
    )
      return
    const ids = made.map(() => uid('i_'))
    setDb((db2) => {
      made.forEach(({ it }, i) =>
        db2.items.push({
          ...it,
          id: ids[i],
          price: it.price === '' ? null : r2(Number(it.price)),
          cost: r2(Number(it.cost) || 0),
          stockBy: {},
          lowStock: 5,
        }),
      )
      autoSkus(db2)
      return db2
    })
    made.forEach(({ r }, i) => upd(r.key, { itemId: ids[i], confirmed: true, score: 1, how: 'new' }))
    toast(`${made.length} item${made.length === 1 ? '' : 's'} created`)
  }
  const upd = (key, patch) =>
    setD((x) => ({ ...x, rows: x.rows.map((r) => (r.key === key ? refresh({ ...r, ...patch }) : r)) }))
  const rows = d.rows
  const inc = rows.filter((r) => r.include)
  const sum = r2(inc.reduce((a, r) => a + (r.amount || 0), 0))
  const unmatched = inc.filter((r) => !r.itemId).length
  const toCheck = inc.filter((r) => r.flags.length && r.itemId).length
  const dup = findDuplicate(db, d)
  const totalDiff = d.invoiceTotal != null && d.invoiceTotal !== '' ? r2(Number(d.invoiceTotal) - sum) : null
  const po = d.poId ? db.purchaseOrders.find((p) => p.id === d.poId) : null
  const poLine = (id) => po?.lines.find((l) => l.itemId === id)
  const poHits = po ? po.lines.filter((l) => rows.some((r) => r.include && r.itemId === l.itemId)).length : 0
  const badQty = inc.filter((r) => !Number.isFinite(r.stockQty) || r.stockQty === 0) // negative = returned to supplier (credit line), allowed
  const returns = inc.filter((r) => r.stockQty < 0)
  const badPrice = inc.filter((r) => r.unitPrice != null && r.unitPrice !== '' && Number(r.unitPrice) < 0)
  const aboveSell = inc.filter((r) => {
    const it = itemById[r.itemId]
    return it && it.price > 0 && r.unitCost != null && r.unitCost > it.price
  })
  const canAccept = isManager && inc.length > 0 && unmatched === 0 && !badQty.length && !badPrice.length

  const strip = (x) => {
    // eslint-disable-next-line no-unused-vars
    const { previews, ...rest } = x
    return { ...rest, images: (x.images || []).slice(0, 4) }
  }
  const savePending = () => {
    setDb((db2) => {
      const rec = strip({ ...d, status: 'pending' })
      const i = db2.receivings.findIndex((r) => r.id === d.id)
      if (i >= 0) db2.receivings[i] = rec
      else db2.receivings.push(rec)
      return db2
    })
    toast(isManager ? 'Saved — waiting for approval' : 'Sent to manager for approval')
    onClose()
  }
  const accept = async () => {
    if (
      dup &&
      !(await askConfirm(
        `Invoice ${d.invoiceNo} from ${d.supplier} was already recorded on ${fmtDT(dup.createdAt)}. Receive it again?`,
      ))
    )
      return
    if (
      aboveSell.length &&
      !(await askConfirm(
        <>
          <b>Cost is higher than the selling price</b>
          <p>
            {aboveSell
              .map(
                (r) =>
                  `${itemById[r.itemId].name}: cost ${m(r.unitCost)} each, sells for ${m(itemById[r.itemId].price)}`,
              )
              .join(' · ')}
            . Check the invoice (pack size? total instead of unit price?) or update the selling price.
          </p>
        </>,
        { ok: 'Accept anyway' },
      ))
    )
      return
    if (
      totalDiff != null &&
      Math.abs(totalDiff) > 0.05 &&
      !(await askConfirm(
        `Lines add up to ${m(sum)} but the invoice total is ${m(d.invoiceTotal)} (difference ${m(totalDiff)}). Accept anyway?`,
      ))
    )
      return
    setDb((db2) => {
      applyReceiving(db2, strip(d), user, d.updateCost)
      return db2
    })
    toast(
      returns.length
        ? `Stock updated: ${inc.length - returns.length} received, ${returns.length} returned`
        : `Stock updated: ${inc.length} item${inc.length === 1 ? '' : 's'} received`,
    )
    onClose()
  }
  const reject = async () => {
    if (!(await askConfirm('Reject this receiving? Stock will not change.'))) return
    setDb((db2) => {
      const r = db2.receivings.find((x) => x.id === d.id)
      if (r) {
        r.status = 'rejected'
        r.images = []
        r.rejectedBy = user.id
        r.rejectedAt = Date.now()
      }
      return db2
    })
    onClose()
  }
  const addRow = () =>
    setD((x) => ({
      ...x,
      rows: [
        ...x.rows,
        makeRow({
          key: uid('r'),
          include: true,
          desc: '',
          raw: '',
          qty: 1,
          packSize: 1,
          unitPrice: null,
          amount: null,
          itemId: null,
          score: 0,
          how: 'manual',
          candidates: [],
          confirmed: true,
        }),
      ],
    }))
  const img = d.previews?.[page]
  const hl = hover != null ? rows.find((r) => r.key === hover) : null

  return (
    <div className="payscreen" style={{ zIndex: 45 }}>
      <div className="topbar">
        <button className="iconbtn" aria-label="Back" onClick={onClose}>
          <ArrowLeft size={24} />
        </button>
        <div className="title">
          {readOnly ? 'Receiving' : d.source === 'manual' ? 'Receive stock' : 'Review scanned invoice'}
        </div>
        {d.status !== 'new' && (
          <span className="badge" style={{ background: '#fff' }}>
            {STATUS[d.status][0]}
          </span>
        )}
      </div>
      <div className="rv-body">
        {d.previews?.length > 0 && (
          <div className="rv-img">
            {d.previews.length > 1 && (
              <div className="seg" style={{ marginBottom: 8 }}>
                {d.previews.map((_, i) => (
                  <button key={i} className={page === i ? 'on' : ''} onClick={() => setPage(i)}>
                    Page {i + 1}
                  </button>
                ))}
              </div>
            )}
            <div style={{ position: 'relative' }}>
              <img src={img} alt="Invoice" style={{ width: '100%', display: 'block', borderRadius: 6 }} />
              {hl?.bbox && hl.page === page && (
                <div
                  className="rv-hl"
                  style={{
                    left: hl.bbox.x * 100 + '%',
                    top: hl.bbox.y * 100 + '%',
                    width: hl.bbox.w * 100 + '%',
                    height: hl.bbox.h * 100 + '%',
                  }}
                />
              )}
            </div>
          </div>
        )}
        <div className="rv-main">
          <div className="card card-pad">
            <div className="grid4">
              <Field label="Supplier">
                <input
                  className="input"
                  list="sm-suppliers"
                  disabled={readOnly}
                  value={d.supplier}
                  onChange={(e) => setD({ ...d, supplier: e.target.value })}
                />
                <datalist id="sm-suppliers">
                  {db.suppliers.map((x) => (
                    <option key={x.id} value={x.name} />
                  ))}
                </datalist>
              </Field>
              <Field label="Invoice / DO no.">
                <input
                  className="input"
                  disabled={readOnly}
                  value={d.invoiceNo}
                  onChange={(e) => setD({ ...d, invoiceNo: e.target.value })}
                />
              </Field>
              <Field label="Invoice date">
                <input
                  className="input"
                  type="date"
                  disabled={readOnly}
                  value={d.invoiceDate || ''}
                  onChange={(e) => setD({ ...d, invoiceDate: e.target.value })}
                />
              </Field>
              <Field label={`Invoice total (${s.currency})`}>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  disabled={readOnly}
                  value={d.invoiceTotal ?? ''}
                  onChange={(e) => setD({ ...d, invoiceTotal: e.target.value === '' ? null : Number(e.target.value) })}
                />
              </Field>
            </div>
            <div className="grid4">
              <Field label="Receive into shop">
                <input className="input" disabled value={storeName(db, d.storeId)} />
              </Field>
              <Field label="Purchase order">
                <select
                  className="input"
                  disabled={readOnly}
                  value={d.poId || ''}
                  onChange={(e) => setD({ ...d, poId: e.target.value || null })}
                >
                  <option value="">None</option>
                  {db.purchaseOrders
                    .filter((p) => ['ordered', 'partial'].includes(p.status) && p.storeId === d.storeId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.no} · {p.supplier}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            {d.ai &&
              (() => {
                const a = d.ai,
                  shopWords = storeName(db, d.storeId)
                    .toLowerCase()
                    .split(/\s+/)
                    .filter((w) => w.length > 2 && !['sini', 'mart', 'mini', 'market'].includes(w))
                const del = (a.deliveryTo || '').toLowerCase(),
                  forShop = a.deliveryTo ? shopWords.every((w) => del.includes(w)) : null
                const bits = [
                  ['Bill to', a.billTo],
                  ['Delivered to', a.deliveryTo],
                  ['Order no.', a.orderNo],
                  ['Sales rep', a.salesRep],
                  ['Pay to', a.bankAccount],
                  ['Remarks', a.remarks],
                ].filter(([, v]) => v)
                return (
                  <div
                    className="rv-ai"
                    style={{
                      background: 'var(--brand-50)',
                      borderRadius: 10,
                      padding: '10px 12px',
                      margin: '4px 0 10px',
                    }}
                  >
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                      <b style={{ color: 'var(--brand-700)' }}>
                        <Sparkles size={14} /> Read by AI
                      </b>
                      {a.terms ? <span className="badge">Credit terms {a.terms} days</span> : null}
                      {a.dueDate ? <span className="badge amber">Pay by {a.dueDate}</span> : null}
                      {forShop === true && <span className="badge green">Delivered to this shop</span>}
                      {forShop === false && (
                        <span className="badge amber">
                          Address doesn't mention {storeName(db, d.storeId)} — right shop?
                        </span>
                      )}
                      <span className="badge">
                        {rows.length} line{rows.length === 1 ? '' : 's'} read
                      </span>
                    </div>
                    {bits.length > 0 && (
                      <div
                        className="small"
                        style={{
                          marginTop: 6,
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))',
                          gap: '2px 16px',
                        }}
                      >
                        {bits.map(([k, v]) => (
                          <div key={k}>
                            <span className="muted">{k}: </span>
                            {v}
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="small muted" style={{ marginTop: 6 }}>
                      Check these against the paper. The supplier's terms, address and bank are saved to their record
                      when you accept.
                    </div>
                  </div>
                )
              })()}
            {po && (
              <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>
                Linked to {po.no}: {poHits} of {po.lines.length} ordered items are on this invoice. Ordered quantities
                are shown under each line.
              </div>
            )}
            {dup && (
              <div className="rv-warn red">
                <AlertTriangle size={16} />
                This invoice was already recorded on {fmtDT(dup.createdAt)} ({STATUS[dup.status][0].toLowerCase()}).
              </div>
            )}
          </div>

          <div className="card">
            <div className="tbl-wrap">
              <table className="tbl rv-tbl">
                <thead>
                  <tr>
                    <th style={{ width: 34 }} />
                    <th>Invoice line</th>
                    <th>Item in Sini Mart</th>
                    <th className="num">Qty</th>
                    <th className="num">Units/pack</th>
                    <th className="num" title="Cost of one invoiced unit (e.g. one carton)">
                      Unit cost
                    </th>
                    <th className="num">Line total</th>
                    <th className="num">Stock +</th>
                    <th>Expiry</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const it = itemById[r.itemId]
                    return (
                      <tr
                        key={r.key}
                        className={(r.include ? '' : 'rv-off ') + (hover === r.key ? 'rv-on' : '')}
                        onMouseEnter={() => setHover(r.key)}
                        {...rowButton(() => {
                          setHover(r.key)
                          if (r.page != null) setPage(r.page)
                        })}
                      >
                        <td>
                          <label className="tick">
                            <input
                              aria-label="Include this line"
                              type="checkbox"
                              disabled={readOnly}
                              checked={r.include}
                              onChange={(e) => upd(r.key, { include: e.target.checked })}
                              style={{ width: 18, height: 18, accentColor: 'var(--brand)' }}
                            />
                          </label>
                        </td>
                        <td className="rv-c-line" style={{ minWidth: 150 }}>
                          {d.source === 'manual' || !r.raw ? (
                            <input
                              className="input"
                              disabled={readOnly}
                              placeholder="Description"
                              value={r.desc}
                              onChange={(e) => upd(r.key, { desc: e.target.value })}
                            />
                          ) : (
                            <b style={{ fontWeight: 600 }}>{r.desc}</b>
                          )}
                          {(r.code || r.barcode) && (
                            <div className="small muted" title={r.raw ? 'Read from photo: ' + r.raw : ''}>
                              {r.code || r.barcode}
                            </div>
                          )}
                          {r.itemName && normText(r.itemName) !== normText(r.desc) && (
                            <div className="small" style={{ color: 'var(--brand-700)' }}>
                              <Sparkles size={11} /> {r.itemName}
                            </div>
                          )}
                          {r.discount > 0 && r.listPrice > 0 && (
                            <div className="small muted">
                              {r.uom ? r.uom + ' · ' : ''}list {Number(r.listPrice).toFixed(2)} − discount{' '}
                              {Number(r.discount).toFixed(2)} = nett{' '}
                              {r.unitPrice != null ? Number(r.unitPrice).toFixed(2) : '—'}
                            </div>
                          )}
                        </td>
                        <td className="rv-c-item" style={{ minWidth: 180 }}>
                          <button
                            className={'rv-pick' + (it ? '' : ' empty')}
                            disabled={readOnly}
                            onClick={(e) => {
                              e.stopPropagation()
                              setPick(r.key)
                            }}
                          >
                            {it ? (
                              <>
                                <span className="grow">{it.name}</span>
                                <Conf r={r} />
                              </>
                            ) : (
                              <>
                                <Search size={14} />
                                Choose item
                              </>
                            )}
                          </button>
                          <div className="rv-flags">
                            {r.include &&
                              r.flags
                                .filter((f) => f !== 'unmatched')
                                .map((f) => (
                                  <span key={f} className={'badge ' + (FLAG[f][1] === 'red' ? 'red' : 'amber')}>
                                    {FLAG[f][0]}
                                  </span>
                                ))}
                          </div>
                        </td>
                        <td className="num" data-l="Qty">
                          <input
                            aria-label="Quantity"
                            className="input rv-n"
                            disabled={readOnly}
                            type="number"
                            step="any"
                            value={r.qty}
                            onChange={(e) => upd(r.key, { qty: e.target.value, mathOk: null, repaired: false })}
                          />
                        </td>
                        <td className="num" data-l={r.byPieces ? 'Pieces' : 'Units/pack'}>
                          {r.byPieces ? (
                            <>
                              <input
                                aria-label="Pieces received"
                                className="input rv-n"
                                disabled={readOnly}
                                type="number"
                                min="1"
                                step="1"
                                placeholder="pcs"
                                value={r.pieces}
                                onChange={(e) => upd(r.key, { pieces: e.target.value })}
                              />
                              {!readOnly && (
                                <div>
                                  <button
                                    type="button"
                                    className="linkbtn small"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      upd(r.key, { byPieces: false, pieces: '' })
                                    }}
                                  >
                                    count by weight
                                  </button>
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              <input
                                aria-label="Units per pack"
                                className="input rv-n"
                                disabled={readOnly}
                                type="number"
                                min="1"
                                step="1"
                                value={r.packSize}
                                onChange={(e) => upd(r.key, { packSize: e.target.value })}
                              />
                              {!readOnly && /^(kg|g)$/i.test(r.uom || '') && (
                                <div>
                                  <button
                                    type="button"
                                    className="linkbtn small"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      upd(r.key, { byPieces: true, packSize: 1, pieces: '' })
                                    }}
                                  >
                                    count pieces
                                  </button>
                                </div>
                              )}
                            </>
                          )}
                        </td>
                        <td className="num" data-l="Unit cost">
                          <input
                            className="input rv-n"
                            aria-label="Unit cost"
                            disabled={readOnly}
                            type="number"
                            step="0.01"
                            value={r.unitPrice ?? ''}
                            onChange={(e) =>
                              upd(r.key, {
                                unitPrice: e.target.value === '' ? null : e.target.value,
                                amount: null,
                                mathOk: null,
                                repaired: false,
                              })
                            }
                          />
                        </td>
                        <td className="num" data-l="Line total">
                          {r.amount != null ? m(r.amount) : '—'}
                        </td>
                        <td className="num" data-l="Stock +">
                          <b style={{ color: r.stockQty > 0 ? undefined : 'var(--danger)' }}>
                            {r.stockQty > 0 ? '+' + r.stockQty : r.stockQty < 0 ? '−' + Math.abs(r.stockQty) : '—'}
                          </b>
                          {itemById[r.itemId]?.price > 0 && r.unitCost > itemById[r.itemId].price && (
                            <div className="small" style={{ color: 'var(--danger)' }}>
                              cost above selling price {m(itemById[r.itemId].price)}
                            </div>
                          )}
                          {r.unitCost != null && (
                            <div className="small muted">
                              @ {Number(r.unitCost).toFixed(2)}
                              {it?.cost ? <> (now {it.cost.toFixed(2)})</> : null}
                            </div>
                          )}
                          {poLine(r.itemId) &&
                            (() => {
                              const l = poLine(r.itemId),
                                left = r2(l.qty - (l.received || 0))
                              return (
                                <div
                                  className="small"
                                  style={{ color: left === r.stockQty ? 'var(--ok)' : 'var(--warn)' }}
                                >
                                  PO: {left} to receive
                                </div>
                              )
                            })()}
                        </td>
                        <td data-l="Expiry">
                          {it?.trackExpiry || r.expiry ? (
                            <input
                              aria-label="Expiry date"
                              className="input"
                              style={{ width: 140, padding: 7 }}
                              type="date"
                              disabled={readOnly}
                              value={r.expiry || ''}
                              onChange={(e) => upd(r.key, { expiry: e.target.value })}
                            />
                          ) : (
                            <span className="muted small">—</span>
                          )}
                        </td>
                        <td>
                          {!readOnly && (
                            <button
                              className="iconbtn"
                              aria-label="Remove"
                              onClick={(e) => {
                                e.stopPropagation()
                                setD((x) => ({ ...x, rows: x.rows.filter((y) => y.key !== r.key) }))
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {!rows.length && (
                    <tr>
                      <td colSpan={9} className="muted">
                        No lines yet
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {!readOnly && (
              <div style={{ padding: 10 }}>
                <button className="btn sm" onClick={addRow}>
                  <Plus size={14} />
                  Add line
                </button>
              </div>
            )}
          </div>

          <div className="card card-pad">
            <div className="rv-sum">
              <div>
                <div className="muted small">Lines to receive</div>
                <b>{inc.length}</b>
              </div>
              <div>
                <div className="muted small">Units into stock</div>
                <b>{r2(inc.reduce((a, r) => a + r.stockQty, 0))}</b>
              </div>
              <div>
                <div className="muted small">Lines total</div>
                <b>{m(sum)}</b>
              </div>
              <div>
                <div className="muted small">Invoice total</div>
                <b>{d.invoiceTotal != null && d.invoiceTotal !== '' ? m(d.invoiceTotal) : '—'}</b>
                {totalDiff != null &&
                  (Math.abs(totalDiff) <= 0.05 ? (
                    <div className="small" style={{ color: 'var(--ok)' }}>
                      <CircleCheck size={12} /> matches
                    </div>
                  ) : (
                    <div className="small" style={{ color: 'var(--danger)' }}>
                      diff {m(totalDiff)}
                    </div>
                  ))}
              </div>
            </div>
            {!readOnly && (
              <>
                {unmatched > 0 && (
                  <div className="rv-warn red">
                    <AlertTriangle size={16} />
                    {unmatched} line{unmatched > 1 ? 's need' : ' needs'} an item chosen
                    {isManager ? ' (or create a new item, or untick the line)' : ' — a manager can finish it'}.
                    {isManager && (
                      <button className="btn sm" style={{ marginLeft: 10 }} onClick={createUnmatched}>
                        <Sparkles size={13} />
                        Create {unmatched === 1 ? 'it' : 'all ' + unmatched} as new item{unmatched === 1 ? '' : 's'}
                      </button>
                    )}
                  </div>
                )}
                {inc.some((r) => itemById[r.itemId]?.trackExpiry && !r.expiry) && (
                  <div className="rv-warn">
                    <AlertTriangle size={16} />
                    Enter the expiry date for items marked "Track expiry dates".
                  </div>
                )}
                {(!String(d.supplier || '').trim() || !String(d.invoiceNo || '').trim()) && (
                  <div className="rv-warn">
                    <AlertTriangle size={16} />
                    Add the supplier and invoice / DO number so this delivery can be traced later.
                  </div>
                )}
                {returns.length > 0 && (
                  <div className="rv-warn">
                    <AlertTriangle size={16} />
                    {returns.length} line{returns.length > 1 ? 's are' : ' is'} a return to the supplier — stock will go
                    down for {returns.length > 1 ? 'them' : 'it'}.
                  </div>
                )}
                {badQty.length > 0 && (
                  <div className="rv-warn red">
                    <AlertTriangle size={16} />
                    {badQty.length} line{badQty.length > 1 ? 's have' : ' has'} no quantity — enter a number (a negative
                    number means goods returned to the supplier), or untick the line.
                  </div>
                )}
                {badPrice.length > 0 && (
                  <div className="rv-warn red">
                    <AlertTriangle size={16} />
                    Prices can't be negative ({badPrice.map((r) => r.desc || itemById[r.itemId]?.name).join(', ')}).
                  </div>
                )}
                {aboveSell.length > 0 && (
                  <div className="rv-warn red">
                    <AlertTriangle size={16} />
                    {aboveSell.length} item{aboveSell.length > 1 ? 's cost' : ' costs'} more than{' '}
                    {aboveSell.length > 1 ? 'they sell' : 'it sells'} for — check the invoice before accepting.
                  </div>
                )}
                {toCheck > 0 && (
                  <div className="rv-warn">
                    <AlertTriangle size={16} />
                    {toCheck} line{toCheck > 1 ? 's' : ''} flagged — please check against the paper invoice.
                  </div>
                )}
                <label className="check">
                  <input
                    type="checkbox"
                    checked={d.updateCost}
                    disabled={!isManager}
                    onChange={(e) => setD({ ...d, updateCost: e.target.checked })}
                  />
                  Update item cost (weighted average) from this invoice
                </label>
              </>
            )}
            {d.acceptedAt && (
              <div className="muted small">
                Accepted {fmtDT(d.acceptedAt)} by {db.employees.find((e) => e.id === d.acceptedBy)?.name}
              </div>
            )}
          </div>
        </div>
      </div>
      {!readOnly && (
        <div className="rv-foot">
          {d.status === 'pending' && isManager && (
            <button className="btn danger" onClick={reject}>
              <X size={16} />
              Reject
            </button>
          )}
          <div style={{ flex: 1 }} />
          {(() => {
            const why = !inc.length
              ? 'Tick at least one line'
              : unmatched
                ? `${unmatched} line${unmatched === 1 ? '' : 's'} still need an item (red)`
                : badQty.length
                  ? 'A quantity is missing or not valid'
                  : badPrice.length
                    ? 'A unit cost is not valid'
                    : ''
            return isManager && why ? (
              <span className="why">{why}</span>
            ) : !isManager && !inc.length ? (
              <span className="why">Tick at least one line</span>
            ) : null
          })()}
          {isManager ? (
            <>
              <button className="btn" onClick={savePending} disabled={!rows.length}>
                Save for later
              </button>
              <button className="btn primary" disabled={!canAccept} onClick={accept}>
                <Check size={18} />
                ACCEPT & ADD TO STOCK
              </button>
            </>
          ) : (
            <button className="btn primary" disabled={!inc.length} onClick={savePending}>
              <Check size={18} />
              SUBMIT FOR APPROVAL
            </button>
          )}
        </div>
      )}
      {pick &&
        (() => {
          const row = rows.find((r) => r.key === pick)
          return (
            <ItemPicker
              db={db}
              row={row}
              isManager={isManager}
              onClose={() => setPick(null)}
              onPick={(itemId) => {
                upd(pick, { itemId, confirmed: true, score: 1, how: 'manual' })
                setPick(null)
              }}
              onCreate={() => {
                setNewItem(row)
                setPick(null)
              }}
            />
          )
        })()}
      {newItem && (
        <ItemModal
          db={db}
          setDb={setDb}
          allowVariants={false}
          stockNote="from this delivery"
          item={newItemFor(newItem)}
          onClose={() => setNewItem(null)}
          onSave={(it) => {
            const id = it.id
            setDb((db2) => {
              db2.items.push({
                ...it,
                id,
                price: it.price === '' || it.price == null ? null : r2(Number(it.price)),
                cost: r2(Number(it.cost) || 0),
                stockBy: {},
                priceBy: Object.fromEntries(
                  Object.entries(it.priceBy || {})
                    .filter(([, v]) => v !== '' && v != null)
                    .map(([k, v]) => [k, r2(Number(v))]),
                ),
                lowStock: Number(it.lowStock) || 0,
              })
              autoSkus(db2)
              return db2
            })
            upd(newItem.key, { itemId: id, confirmed: true, score: 1, how: 'new' })
            setNewItem(null)
            toast('Item created')
          }}
        />
      )}
    </div>
  )
}

function Conf({ r }) {
  if (r.how === 'manual' || r.how === 'new' || r.confirmed)
    return (
      <span className="badge green">
        <Pencil size={10} /> set
      </span>
    )
  const label =
    { barcode: 'barcode', code: 'code', learned: 'learned', name: Math.round(r.score * 100) + '%' }[r.how] || ''
  return <span className={'badge ' + (r.score >= MATCH_OK ? 'green' : 'amber')}>{label}</span>
}

function ItemPicker({ db, row, isManager, onClose, onPick, onCreate }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    if (q.trim())
      return db.items
        .map((i) => ({ i, s: matchesText(i, q) ? 1 : nameScore(q, i.name) }))
        .filter((x) => x.s > 0.3)
        .sort((a, b) => b.s - a.s)
        .slice(0, 30)
    return (row.candidates || [])
      .map((c) => ({ i: db.items.find((x) => x.id === c.itemId), s: c.score }))
      .filter((x) => x.i)
  }, [q, db.items, row])
  return (
    <Modal
      title="Choose item"
      onClose={onClose}
      footer={
        isManager && (
          <button className="btn" onClick={onCreate}>
            <Plus size={16} />
            Create new item from this line
          </button>
        )
      }
    >
      <div className="small muted" style={{ marginBottom: 8 }}>
        Invoice says: <b>{row.desc || '—'}</b>
        {row.code ? ` · ${row.code}` : ''}
        {row.barcode ? ` · ${row.barcode}` : ''}
      </div>
      <input autoFocus className="input" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q && list.length > 0 && (
        <div className="small muted" style={{ margin: '10px 0 0' }}>
          Best matches
        </div>
      )}
      {list.map(({ i, s }) => (
        <div key={i.id} className="list-item" {...rowButton(() => onPick(i.id))}>
          <div className="grow">
            <b style={{ fontWeight: 500 }}>{i.name}</b>
            <div className="small muted">
              {i.sku}
              {i.barcode ? ' · ' + i.barcode : ''} · in stock {stockOf(i, ALL)} · cost {i.cost?.toFixed(2)}
            </div>
          </div>
          {!q && <span className={'badge ' + (s >= MATCH_OK ? 'green' : 'amber')}>{Math.round(s * 100)}%</span>}
        </div>
      ))}
      {!list.length && (
        <div className="empty">No match — try another word{isManager ? ' or create a new item' : ''}</div>
      )}
    </Modal>
  )
}

const titleCase = (t) =>
  (t || '')
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(\d+)(ml|l|g|kg|s)\b/gi, (_, n, u) => n + u.toLowerCase())
