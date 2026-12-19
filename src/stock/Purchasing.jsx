import { useState } from 'react'
import { Plus, Trash2, Wand2, Send, PackageCheck, Copy, ArrowLeft, Truck, ArrowRight, Download } from 'lucide-react'
import { money, r2, uid, fmtDate, fmtDT, isoDay } from '../core/format'
import { Modal, Field, toast, askConfirm, rowButton } from '../core/ui'
import { stockOf, addStock, storeName, ALL } from '../core/model'
import { useStore } from '../core/store'
import { normText } from './ocr/parse'
import { logAudit } from '../core/audit'
import { findCode } from '../items/catalog'
import { ScanButton } from '../devices/Scanner'
import { recordPrice, costAlert } from '../items/priceHistory'
import { recordPurchase, supplierByName, itemsOfSupplier, lastBuyFrom } from './supplierItems'
import { unitsOf, fmtQty } from '../items/units'
import { addBatch } from './batches'
import { lowLevel, showForSale } from './stockRules'
import { soldQty } from './salesSpeed'
import { bigMoneyOk } from '../staff/ManagerPin'
import { searchItems } from '../items/catalog'

const PO_STATUS = {
  draft: ['Draft', 'badge gray'],
  ordered: ['Ordered', 'badge'],
  partial: ['Partly received', 'badge amber'],
  received: ['Received', 'badge green'],
  closed: ['Closed', 'badge gray'],
}
const pad = (n) => String(n).padStart(4, '0')

export function incomingOf(db, itemId, storeId) {
  return r2(
    db.purchaseOrders
      .filter((p) => ['ordered', 'partial'].includes(p.status) && (storeId === ALL || p.storeId === storeId))
      .flatMap((p) => p.lines)
      .filter((l) => l.itemId === itemId)
      .reduce((a, l) => a + Math.max(0, l.qty - (l.received || 0)) * (l.unitQty || 1), 0),
  )
}
const poSubtotal = (po) => r2(po.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.cost) || 0), 0))
const poExtra = (po) => r2((po.extra || []).reduce((a, x) => a + (Number(x.amount) || 0), 0))

// Receive quantities against a PO (used by the PO screen and by invoice scanning)
export function receiveOnPO(d, poId, recv, user, note = '', expiries = {}) {
  const po = d.purchaseOrders.find((p) => p.id === poId)
  if (!po) return
  const sub = poSubtotal(po),
    extra = poExtra(po)
  const now = Date.now(),
    got = []
  for (const [itemId, qtyRaw] of Object.entries(recv)) {
    const qty = r2(Number(qtyRaw) || 0)
    if (!qty) continue
    const line = po.lines.find((l) => l.itemId === itemId)
    const it = d.items.find((i) => i.id === itemId)
    if (!it) continue
    // landed cost: spread additional costs (delivery etc.) over lines by value
    // qty is in base units (PCS); the PO line may be in cartons
    const uq = Number(line?.unitQty) || 1
    const unit = line ? (Number(line.cost) || 0) / uq : it.cost
    const landed = line && sub > 0 ? r2(unit + (extra * ((Number(line.cost) || 0) / sub)) / uq) : unit
    const have = Math.max(0, stockOf(it, ALL)),
      oldCost = it.cost
    if (landed > 0) it.cost = have + qty > 0 ? r2((have * it.cost + qty * landed) / (have + qty)) : landed
    if (it.cost !== oldCost)
      recordPrice(d, { itemId, field: 'cost', old: oldCost, value: it.cost, by: user.id, source: po.no })
    if (landed > 0) {
      costAlert(d, it, it.lastCost ?? oldCost, landed)
      it.lastCost = landed
    }
    if (line)
      recordPurchase(d, {
        itemId,
        supplier: po.supplier,
        unitCost: unit,
        qty,
        source: [po.no, note].filter(Boolean).join(' · '),
        by: user.id,
        storeId: po.storeId,
      })
    addStock(it, po.storeId, qty)
    showForSale(d, it)
    if (!it.trackStock) it.trackStock = true
    if (expiries[itemId]) addBatch(d, { itemId, storeId: po.storeId, expiry: expiries[itemId], qty, source: po.no })
    if (line) line.received = r2((line.received || 0) + qty / uq)
    d.stockMoves.push({
      id: uid('m_'),
      date: now,
      itemId,
      storeId: po.storeId,
      qty,
      reason: 'Purchase order',
      note: [po.no, po.supplier, note].filter(Boolean).join(' · '),
      by: user.id,
    })
    got.push({ itemId, qty })
  }
  po.history = [...(po.history || []), { at: now, by: user.id, lines: got, note }]
  po.status = po.lines.every((l) => (l.received || 0) >= l.qty)
    ? 'received'
    : po.lines.some((l) => (l.received || 0) > 0)
      ? 'partial'
      : po.status
}

function poText(db, po) {
  const L = [
    `*PURCHASE ORDER ${po.no}*`,
    `From: ${db.settings.storeName} — ${storeName(db, po.storeId)}`,
    `To: ${po.supplier}`,
    `Date: ${fmtDate(po.date)}${po.expected ? ` · Expected: ${fmtDate(po.expected)}` : ''}`,
    '',
  ]
  po.lines.forEach((l, i) => {
    const it = db.items.find((x) => x.id === l.itemId)
    const un =
      l.unitId && l.unitId !== 'base' ? (it?.units || []).find((u) => u.id === l.unitId)?.name : it?.unitName || ''
    L.push(`${i + 1}. ${it?.name || '?'}${it?.sku ? ` [${it.sku}]` : ''} — ${l.qty} ${un || ''}`.trim())
  })
  if (po.notes) L.push('', po.notes)
  return L.join('\n')
}

// Purchase orders
export function PurchaseOrders({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [tab, setTab] = useState('open')
  const [edit, setEdit] = useState(null)
  const [recv, setRecv] = useState(null)
  const list = db.purchaseOrders
    .filter(
      (p) =>
        (storeId === ALL || p.storeId === storeId) &&
        (tab === 'open'
          ? ['draft', 'ordered', 'partial'].includes(p.status)
          : ['received', 'closed'].includes(p.status)),
    )
    .sort((a, b) => b.createdAt - a.createdAt)
  const blank = () => ({
    id: null,
    supplier: '',
    storeId: storeId === ALL ? db.stores[0].id : storeId,
    date: isoDay(new Date()),
    expected: '',
    notes: '',
    status: 'draft',
    lines: [],
    extra: [],
  })

  const savePO = (po, status) => {
    let no = po.no
    setDb((d) => {
      if (!no) {
        no = 'PO-' + pad(d.counters.po++)
      }
      const rec = {
        ...po,
        no,
        status,
        lines: po.lines
          .map((l) => ({ ...l, qty: r2(Number(l.qty) || 0), cost: r2(Number(l.cost) || 0), received: l.received || 0 }))
          .filter((l) => l.qty > 0),
        extra: (po.extra || []).filter((x) => x.name || Number(x.amount)),
      }
      if (po.supplier && !d.suppliers.some((x) => normText(x.name) === normText(po.supplier)))
        d.suppliers.push({ id: uid('sp_'), name: po.supplier, phone: '', note: '' })
      const i = d.purchaseOrders.findIndex((p) => p.id === po.id)
      if (i >= 0) d.purchaseOrders[i] = rec
      else d.purchaseOrders.push({ ...rec, id: uid('po_'), createdAt: Date.now(), createdBy: user.id })
      return d
    })
    setEdit(null)
    toast(status === 'draft' ? 'Saved as draft' : 'Purchase order created')
  }

  if (edit)
    return (
      <POEditor
        db={db}
        po={edit}
        onClose={() => setEdit(null)}
        onSave={savePO}
        onReceive={() => {
          setRecv(edit)
          setEdit(null)
        }}
        onDelete={async () => {
          if (await askConfirm(`Delete ${edit.no || 'this draft'}?`)) {
            setDb((d) => {
              d.purchaseOrders = d.purchaseOrders.filter((p) => p.id !== edit.id)
              return d
            })
            setEdit(null)
          }
        }}
        onClosePO={async () => {
          if (await askConfirm(`Close ${edit.no}? Items not received yet will no longer count as incoming.`)) {
            setDb((d) => {
              d.purchaseOrders.find((p) => p.id === edit.id).status = 'closed'
              return d
            })
            setEdit(null)
          }
        }}
      />
    )

  return (
    <>
      <div className="toolbar">
        <button className="btn primary" onClick={() => setEdit(blank())}>
          <Plus size={16} />
          ADD PURCHASE ORDER
        </button>
        <div className="seg">
          <button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>
            Open
          </button>
          <button className={tab === 'done' ? 'on' : ''} onClick={() => setTab('done')}>
            Received / closed
          </button>
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>PO</th>
              <th>Date</th>
              <th>Supplier</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th className="hide-sm">Expected</th>
              <th className="num">Received</th>
              <th className="num">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const q = p.lines.reduce((a, l) => a + l.qty, 0),
                r = p.lines.reduce((a, l) => a + Math.min(l.qty, l.received || 0), 0)
              return (
                <tr key={p.id} className="click" {...rowButton(() => setEdit(structuredClone(p)))}>
                  <td>
                    <b style={{ fontWeight: 600 }}>{p.no}</b>
                  </td>
                  <td>{fmtDate(p.date)}</td>
                  <td>{p.supplier || '—'}</td>
                  {storeId === ALL && <td className="hide-sm">{storeName(db, p.storeId)}</td>}
                  <td className="hide-sm">{p.expected ? fmtDate(p.expected) : '—'}</td>
                  <td className="num">
                    {r2(r)} / {r2(q)}
                  </td>
                  <td className="num">{m(poSubtotal(p) + poExtra(p))}</td>
                  <td>
                    <span className={PO_STATUS[p.status][1]}>{PO_STATUS[p.status][0]}</span>
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={8} className="muted">
                  {tab === 'open' ? 'No open purchase orders' : 'None yet'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Tip: when the goods arrive, scan the supplier's invoice in Receive stock — it is matched to the open order
        automatically.
      </div>
      {recv && (
        <ReceivePO
          db={db}
          po={recv}
          onClose={() => setRecv(null)}
          onSave={(q, exp) => {
            setDb((d) => {
              receiveOnPO(d, recv.id, q, user, '', exp)
              return d
            })
            setRecv(null)
            toast('Stock received')
          }}
        />
      )}
    </>
  )
}

function POEditor({ db, po, onClose, onSave, onReceive, onDelete, onClosePO }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [p, setP] = useState(po)
  const [q, setQ] = useState('')
  const locked = !['draft'].includes(p.status)
  const items = db.items.filter((i) => !i.hasVariants)
  const matches = searchItems(
    items.filter((i) => !p.lines.some((l) => l.itemId === i.id)),
    q,
    8,
  )
  const add = (i, qty = 1) => {
    const big = [...(i.units || [])].sort((a, b) => b.qty - a.qty)[0]
    const u = big || null
    const lb = lastBuyFrom(db, i.id, p.supplier) // what this supplier charged us last time, when we know it
    const cost = u ? (lb ? r2(lb.value * u.qty) : (u.cost ?? r2(i.cost * u.qty))) : lb ? lb.value : i.cost
    setP((x) => ({
      ...x,
      lines: [...x.lines, { itemId: i.id, qty, unitId: u?.id || 'base', unitQty: u?.qty || 1, cost, received: 0 }],
    }))
    setQ('')
  }
  const sup = supplierByName(db, p.supplier)
  const fromSup = sup ? itemsOfSupplier(db, sup.id).filter((i) => !p.lines.some((l) => l.itemId === i.id)) : []
  const [showSup, setShowSup] = useState(false)
  const setUnit = (k, unitId) => {
    const l = p.lines[k]
    const it = db.items.find((i) => i.id === l.itemId)
    const u = unitsOf(it).find((x) => x.id === unitId)
    upd(k, { unitId, unitQty: u.qty, cost: u.id === 'base' ? it.cost : (u.cost ?? r2(it.cost * u.qty)) })
  }
  const upd = (k, patch) => setP({ ...p, lines: p.lines.map((l, j) => (j === k ? { ...l, ...patch } : l)) })
  // auto-fill: low-stock items, or enough to cover N days at the current selling speed;
  // prefers items bought from this supplier before
  const [cover, setCover] = useState('low')
  const autofill = () => {
    const fromSupplier = new Set(
      db.purchaseOrders
        .filter((x) => normText(x.supplier) === normText(p.supplier))
        .flatMap((x) => x.lines.map((l) => l.itemId)),
    )
    if (sup) for (const i of itemsOfSupplier(db, sup.id)) fromSupplier.add(i.id)
    for (const r of db.receivings.filter(
      (x) => x.status === 'accepted' && normText(x.supplier) === normText(p.supplier),
    ))
      for (const row of r.rows) if (row.itemId) fromSupplier.add(row.itemId)
    const need = items
      .filter((i) => i.trackStock && !i.bundle?.length && !p.lines.some((l) => l.itemId === i.id))
      .map((i) => {
        const st = stockOf(i, p.storeId),
          have = st + incomingOf(db, i.id, p.storeId),
          low = lowLevel(i, p.storeId)
        if (cover === 'low') return { i, n: have <= low ? Math.max(1, Math.ceil(low * 2 - st)) : 0 }
        const perDay = soldQty(db, i.id, p.storeId, 30) / 30
        return { i, n: perDay > 0 ? Math.ceil(perDay * Number(cover) + low - have) : 0 }
      })
      .filter((x) => x.n > 0)
    const pick = fromSupplier.size ? need.filter((x) => fromSupplier.has(x.i.id)) : need
    if (!pick.length)
      return toast(fromSupplier.size ? 'Nothing from this supplier needs ordering' : 'Nothing needs ordering')
    setP((x) => ({
      ...x,
      lines: [
        ...x.lines,
        ...pick.map(({ i, n }) => {
          const u = [...(i.units || [])].sort((a, b) => b.qty - a.qty)[0]
          return u
            ? {
                itemId: i.id,
                qty: Math.max(1, Math.ceil(n / u.qty)),
                unitId: u.id,
                unitQty: u.qty,
                cost: u.cost ?? r2(i.cost * u.qty),
                received: 0,
              }
            : { itemId: i.id, qty: n, unitId: 'base', unitQty: 1, cost: i.cost, received: 0 }
        }),
      ],
    }))
    toast(`Added ${pick.length} item${pick.length > 1 ? 's' : ''}`)
  }
  // Low: say why the buttons are grey; quantities above 0 and costs 0 or more
  const lineErr = (l) => {
    const qn = Number(l.qty),
      c = Number(l.cost)
    return l.qty === '' || !isFinite(qn) || qn <= 0
      ? 'Quantity above 0'
      : l.cost !== '' && l.cost != null && (!isFinite(c) || c < 0)
        ? "Cost can't be negative"
        : ''
  }
  const extraErr = (p.extra || []).some((x) => x.amount !== '' && (!isFinite(Number(x.amount)) || Number(x.amount) < 0))
  const poWhy = !p.lines.length
    ? 'Add at least one item'
    : p.lines.some(lineErr)
      ? 'Fix the line marked in red'
      : extraErr
        ? "Additional costs can't be negative"
        : ''
  const orderWhy = poWhy || (!p.supplier.trim() ? 'Type the supplier' : '')
  const sub = poSubtotal(p),
    extra = poExtra(p)
  const share = async () => {
    const t = poText(db, p)
    try {
      await navigator.clipboard.writeText(t)
      toast('Order copied — paste it into WhatsApp or email')
    } catch {
      toast('Copy not allowed here')
    }
  }
  return (
    <div className="payscreen" style={{ zIndex: 45 }}>
      <div className="topbar">
        <button className="iconbtn" aria-label="Back" onClick={onClose}>
          <ArrowLeft size={24} />
        </button>
        <div className="title">{p.no || 'New purchase order'}</div>
        {p.status !== 'draft' && (
          <span className="badge" style={{ background: '#fff' }}>
            {PO_STATUS[p.status][0]}
          </span>
        )}
      </div>
      <div className="rv-body">
        <div className="rv-main" style={{ maxWidth: 1100, margin: '0 auto' }}>
          <div className="card card-pad">
            <div className="grid4">
              <Field label="Supplier">
                <input
                  className="input"
                  list="po-sup"
                  disabled={locked}
                  value={p.supplier}
                  onChange={(e) => setP({ ...p, supplier: e.target.value })}
                />
                <datalist id="po-sup">
                  {db.suppliers.map((x) => (
                    <option key={x.id} value={x.name} />
                  ))}
                </datalist>
              </Field>
              <Field label="Deliver to">
                <select
                  className="input"
                  disabled={locked}
                  value={p.storeId}
                  onChange={(e) => setP({ ...p, storeId: e.target.value })}
                >
                  {db.stores.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Order date">
                <input
                  className="input"
                  type="date"
                  disabled={locked}
                  value={p.date}
                  onChange={(e) => setP({ ...p, date: e.target.value })}
                />
              </Field>
              <Field label="Expected on">
                <input
                  className="input"
                  type="date"
                  value={p.expected || ''}
                  onChange={(e) => setP({ ...p, expected: e.target.value })}
                />
              </Field>
            </div>
            <Field label="Notes">
              <input
                className="input"
                value={p.notes}
                onChange={(e) => setP({ ...p, notes: e.target.value })}
                placeholder="Shown on the order sent to the supplier"
              />
            </Field>
          </div>
          <div className="card">
            {!locked && (
              <div className="card-pad row" style={{ paddingBottom: 0, flexWrap: 'wrap' }}>
                <div className="grow" style={{ position: 'relative', minWidth: 220 }}>
                  <input
                    className="input"
                    aria-label="Add an item"
                    placeholder="Add item — search or scan barcode"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const ex = findCode(items, q)?.item || matches[0]
                        if (ex) add(ex)
                      }
                    }}
                  />
                  {matches.length > 0 && (
                    <div
                      className="card"
                      style={{ position: 'absolute', left: 0, right: 0, top: 46, zIndex: 5, padding: '4px 0' }}
                    >
                      {matches.map((i) => (
                        <div
                          key={i.id}
                          className="list-item"
                          style={{ padding: '10px 12px' }}
                          {...rowButton(() => add(i))}
                        >
                          <span className="grow">{i.name}</span>
                          <span className="muted small">stock {stockOf(i, p.storeId)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <select
                  aria-label="How much to order"
                  className="input"
                  style={{ width: 'auto' }}
                  value={cover}
                  onChange={(e) => setCover(e.target.value)}
                  title="How much to order"
                >
                  <option value="low">Low-stock items</option>
                  <option value="7">Enough for 7 days of sales</option>
                  <option value="14">Enough for 14 days of sales</option>
                  <option value="30">Enough for 30 days of sales</option>
                </select>
                <button className="btn" onClick={autofill}>
                  <Wand2 size={16} />
                  Auto-fill
                </button>
              </div>
            )}
            {!locked && sup && (
              <div className="card-pad" style={{ paddingBottom: 0 }}>
                <button className="btn sm" onClick={() => setShowSup(!showSup)}>
                  {showSup ? 'HIDE' : 'SHOW'} ITEMS FROM {sup.name.toUpperCase()} ({fromSup.length})
                </button>
                {showSup && (
                  <div className="tbl-wrap" style={{ maxHeight: 260, marginTop: 8 }}>
                    <table className="tbl">
                      <tbody>
                        {fromSup.map((i) => {
                          const lb = lastBuyFrom(db, i.id, sup.name)
                          return (
                            <tr key={i.id}>
                              <td>
                                {i.name}
                                <div className="small muted">{i.sku}</div>
                              </td>
                              <td className="num small">stock {fmtQty(i, stockOf(i, p.storeId))}</td>
                              <td className="num small">{lb ? `last ${Number(lb.value).toFixed(2)}` : ''}</td>
                              <td className="right">
                                <button className="btn sm" onClick={() => add(i)}>
                                  ADD
                                </button>
                              </td>
                            </tr>
                          )
                        })}
                        {!fromSup.length && (
                          <tr>
                            <td className="muted">
                              {itemsOfSupplier(db, sup.id).length
                                ? 'Every item from this supplier is already on the order'
                                : `Nothing is tagged to ${sup.name} yet — Back Office → Suppliers → Items`}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">In stock</th>
                    <th className="num">Incoming</th>
                    <th className="num">Qty</th>
                    {p.status !== 'draft' && <th className="num">Received</th>}
                    <th className="num">Purchase cost</th>
                    <th className="num">Amount</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {p.lines.map((l, k) => {
                    const it = db.items.find((i) => i.id === l.itemId)
                    return (
                      <tr key={l.itemId}>
                        <td>
                          {it?.name || '—'}
                          <div className="small muted">{it?.sku}</div>
                        </td>
                        <td className="num">{fmtQty(it, stockOf(it, p.storeId))}</td>
                        <td className="num">{incomingOf(db, l.itemId, p.storeId)}</td>
                        <td className="num">
                          {locked ? (
                            `${l.qty} ${l.unitId && l.unitId !== 'base' ? unitsOf(it).find((u) => u.id === l.unitId)?.name || '' : ''}`
                          ) : (
                            <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                              <input
                                className="input rv-n"
                                type="number"
                                min="0"
                                step="any"
                                aria-label="Quantity"
                                aria-invalid={!!lineErr(l)}
                                style={lineErr(l) ? { borderColor: 'var(--danger)' } : null}
                                value={l.qty}
                                onChange={(e) => upd(k, { qty: e.target.value })}
                              />
                              {(it?.units || []).length > 0 && (
                                <select
                                  aria-label="Unit"
                                  className="input"
                                  style={{ width: 'auto', padding: 6 }}
                                  value={l.unitId || 'base'}
                                  onChange={(e) => setUnit(k, e.target.value)}
                                >
                                  {unitsOf(it).map((u) => (
                                    <option key={u.id} value={u.id}>
                                      {u.name}
                                      {u.qty > 1 ? ' ' + u.qty : ''}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}
                        </td>
                        {p.status !== 'draft' && <td className="num">{l.received || 0}</td>}
                        <td className="num">
                          {locked ? (
                            m(l.cost)
                          ) : (
                            <>
                              <input
                                className="input rv-n"
                                type="number"
                                min="0"
                                step="0.01"
                                aria-label="Cost"
                                value={l.cost}
                                onChange={(e) => upd(k, { cost: e.target.value })}
                              />
                              {lineErr(l) && <div className="field-err">{lineErr(l)}</div>}
                            </>
                          )}
                        </td>
                        <td className="num">{m((Number(l.qty) || 0) * (Number(l.cost) || 0))}</td>
                        <td>
                          {!locked && (
                            <button
                              className="iconbtn"
                              aria-label="Remove"
                              onClick={() => setP({ ...p, lines: p.lines.filter((_, j) => j !== k) })}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {!p.lines.length && (
                    <tr>
                      <td colSpan={8} className="muted">
                        Add items, or use Auto-fill to order everything that is running low
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="card-pad">
              {(p.extra || []).map((x, k) => (
                <div key={k} className="row" style={{ marginBottom: 8 }}>
                  <input
                    className="input grow"
                    disabled={locked}
                    placeholder="Additional cost (e.g. delivery)"
                    value={x.name}
                    onChange={(e) =>
                      setP({ ...p, extra: p.extra.map((y, j) => (j === k ? { ...y, name: e.target.value } : y)) })
                    }
                  />
                  <input
                    aria-label="Extra cost amount"
                    className="input rv-n"
                    style={{ width: 120 }}
                    disabled={locked}
                    type="number"
                    step="0.01"
                    value={x.amount}
                    onChange={(e) =>
                      setP({ ...p, extra: p.extra.map((y, j) => (j === k ? { ...y, amount: e.target.value } : y)) })
                    }
                  />
                  {!locked && (
                    <button
                      className="iconbtn"
                      aria-label="Remove"
                      onClick={() => setP({ ...p, extra: p.extra.filter((_, j) => j !== k) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
              {!locked && (
                <button
                  className="btn sm"
                  onClick={() => setP({ ...p, extra: [...(p.extra || []), { name: '', amount: '' }] })}
                >
                  <Plus size={14} />
                  Additional cost
                </button>
              )}
              <div className="rv-sum" style={{ marginTop: 14 }}>
                <div>
                  <div className="muted small">Items</div>
                  <b>{m(sub)}</b>
                </div>
                <div>
                  <div className="muted small">Additional costs</div>
                  <b>{m(extra)}</b>
                </div>
                <div>
                  <div className="muted small">Total</div>
                  <b>{m(sub + extra)}</b>
                </div>
              </div>
              {extra > 0 && (
                <div className="muted small">
                  Additional costs are added to each item's cost when it is received (by value).
                </div>
              )}
            </div>
          </div>
          {p.history?.length > 0 && (
            <div className="card card-pad">
              <h4>Receiving history</h4>
              {p.history.map((h, i) => (
                <div key={i} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                  <span>{fmtDT(h.at)}</span>
                  <span className="grow">
                    {h.lines.map((l) => `${db.items.find((x) => x.id === l.itemId)?.name} +${l.qty}`).join(', ')}
                  </span>
                  <span className="muted">{h.note}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="rv-foot">
        {p.id && p.status === 'draft' && (
          <button className="btn danger" onClick={onDelete}>
            <Trash2 size={16} />
            Delete
          </button>
        )}
        {['ordered', 'partial'].includes(p.status) && (
          <button className="btn" onClick={onClosePO}>
            Close order
          </button>
        )}
        <div style={{ flex: 1 }} />
        {p.lines.length > 0 && (
          <button className="btn" onClick={share}>
            <Copy size={16} />
            Copy for WhatsApp
          </button>
        )}
        {p.lines.length > 0 && (
          <a
            className="btn"
            href={`https://wa.me/?text=${encodeURIComponent(poText(db, p))}`}
            target="_blank"
            rel="noopener"
          >
            <Send size={16} />
            WhatsApp
          </a>
        )}
        {p.status === 'draft' ? (
          <>
            {orderWhy && <span className="why">{orderWhy}</span>}
            <button className="btn" disabled={!!poWhy} onClick={() => onSave(p, 'draft')}>
              Save draft
            </button>
            <button className="btn primary" disabled={!!orderWhy} onClick={() => onSave(p, 'ordered')}>
              CREATE ORDER
            </button>
          </>
        ) : ['ordered', 'partial'].includes(p.status) ? (
          <>
            <button className="btn" onClick={() => onSave(p, p.status)}>
              Save
            </button>
            <button className="btn primary" onClick={onReceive}>
              <PackageCheck size={18} />
              RECEIVE
            </button>
          </>
        ) : null}
      </div>
    </div>
  )
}

function ReceivePO({ db, po, onClose, onSave }) {
  const [q, setQ] = useState(() =>
    Object.fromEntries(po.lines.map((l) => [l.itemId, Math.max(0, r2(l.qty - (l.received || 0)))])),
  )
  const [exp, setExp] = useState({})
  return (
    <Modal
      wide
      title={`Receive ${po.no} · ${storeName(db, po.storeId)}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={() => setQ(Object.fromEntries(po.lines.map((l) => [l.itemId, 0])))}>
            Clear
          </button>
          <div style={{ flex: 1 }} />
          <button
            className="btn primary"
            disabled={!Object.values(q).some((v) => Number(v) > 0)}
            onClick={() =>
              onSave(
                Object.fromEntries(po.lines.map((l) => [l.itemId, r2((Number(q[l.itemId]) || 0) * (l.unitQty || 1))])),
                exp,
              )
            }
          >
            <PackageCheck size={16} />
            RECEIVE
          </button>
        </>
      }
    >
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Ordered</th>
            <th className="num">Received</th>
            <th className="num">Receive now</th>
            <th>Expiry</th>
          </tr>
        </thead>
        <tbody>
          {po.lines.map((l) => {
            const it = db.items.find((i) => i.id === l.itemId)
            const un = l.unitId && l.unitId !== 'base' ? (it?.units || []).find((u) => u.id === l.unitId)?.name : ''
            return (
              <tr key={l.itemId}>
                <td>{it?.name}</td>
                <td className="num">
                  {l.qty} {un}
                </td>
                <td className="num">{r2(l.received || 0)}</td>
                <td className="num">
                  <input
                    aria-label="Quantity received"
                    className="input rv-n"
                    type="number"
                    step="any"
                    min="0"
                    value={q[l.itemId]}
                    onChange={(e) => setQ({ ...q, [l.itemId]: e.target.value })}
                  />
                </td>
                <td>
                  {it?.trackExpiry ? (
                    <input
                      aria-label="Expiry date"
                      className="input"
                      style={{ width: 140, padding: 7 }}
                      type="date"
                      value={exp[l.itemId] || ''}
                      onChange={(e) => setExp({ ...exp, [l.itemId]: e.target.value })}
                    />
                  ) : (
                    <span className="muted small">—</span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Modal>
  )
}

// Transfers between shops
const TO_STATUS = {
  requested: ['Requested', 'badge gray'],
  declined: ['Declined', 'badge'],
  in_transit: ['In transit', 'badge amber'],
  received: ['Received', 'badge green'],
  received_short: ['Received short', 'badge red'],
  cancelled: ['Cancelled', 'badge'],
}
// posMode (the counter app): stock is sent FROM this shop only, a transfer is received at the shop it is going TO,
// only the sending shop can cancel it, and transfers on their way here are listed first.
export function Transfers({ db, setDb, user, posMode }) {
  const { storeId } = useStore()
  const [edit, setEdit] = useState(null)
  const [recv, setRecv] = useState(null)
  const canRecv = (t) => !posMode || t.to === storeId
  const canCancel = (t) => !posMode || t.from === storeId
  const canAnswer = (t) => !posMode || t.from === storeId // the shop that was asked can send or decline
  const canWithdraw = (t) => !posMode || t.to === storeId // the shop that asked can take the request back
  const comingHere = (t) =>
    posMode && ((t.status === 'in_transit' && t.to === storeId) || (t.status === 'requested' && t.from === storeId))
      ? 1
      : 0
  const list = db.transfers
    .filter((t) => storeId === ALL || t.from === storeId || t.to === storeId)
    .sort((a, b) => comingHere(b) - comingHere(a) || b.createdAt - a.createdAt)
  const send = (t) => {
    setDb((d) => {
      const now = Date.now()
      const lines = t.lines
        .filter((l) => Number(l.qty) > 0)
        .map((l) => ({ itemId: l.itemId, qty: r2(Number(l.qty)), received: 0 }))
      if (!lines.length) return d
      // answering a request: the request itself becomes the transfer (it must still be waiting)
      const asked = t.id ? d.transfers.find((y) => y.id === t.id) : null
      if (t.id && asked?.status !== 'requested') {
        toast('That request is no longer open')
        return d
      }
      const no = 'TO-' + pad(d.counters.to++)
      for (const l of lines) {
        const it = d.items.find((i) => i.id === l.itemId)
        addStock(it, t.from, -l.qty)
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: t.from,
          qty: -l.qty,
          reason: 'Transfer out',
          note: `${no} → ${storeName(d, t.to)}`,
          by: user.id,
        })
      }
      if (asked)
        Object.assign(asked, {
          no,
          note: t.note,
          lines,
          status: 'in_transit',
          requestNo: asked.no,
          requestedAt: asked.createdAt,
          requestedBy: asked.createdBy,
          createdAt: now,
          createdBy: user.id,
        })
      else
        d.transfers.push({
          id: uid('to_'),
          no,
          from: t.from,
          to: t.to,
          note: t.note,
          lines,
          status: 'in_transit',
          createdAt: now,
          createdBy: user.id,
        })
      return d
    })
    setEdit(null)
    toast('Transfer sent — stock is on its way')
  }
  // ask another shop for stock: nothing moves until that shop sends it
  const request = (t) => {
    setDb((d) => {
      const lines = t.lines
        .filter((l) => Number(l.qty) > 0)
        .map((l) => ({ itemId: l.itemId, qty: r2(Number(l.qty)), received: 0 }))
      if (!lines.length) return d
      d.counters.rq = d.counters.rq || 1
      d.transfers.push({
        id: uid('to_'),
        no: 'RQ-' + pad(d.counters.rq++),
        from: t.from,
        to: t.to,
        note: t.note,
        lines,
        status: 'requested',
        createdAt: Date.now(),
        createdBy: user.id,
      })
      return d
    })
    setEdit(null)
    toast(`Request sent to ${storeName(db, t.from)}`)
  }
  const answerNo = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Decline {t.no}?</b>
          <p>
            {storeName(db, t.to)} asked for {r2(t.lines.reduce((a, l) => a + l.qty, 0))} units. Nothing is sent.
          </p>
        </>,
        { ok: 'DECLINE', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id)
      if (x?.status === 'requested')
        Object.assign(x, { status: 'declined', declinedAt: Date.now(), declinedBy: user.id })
      return d
    })
    toast(`${t.no} declined`)
  }
  const withdraw = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Cancel request {t.no}?</b>
          <p>{storeName(db, t.from)} will not be asked to send it.</p>
        </>,
        { ok: 'CANCEL REQUEST', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id)
      if (x?.status === 'requested')
        Object.assign(x, { status: 'cancelled', cancelledAt: Date.now(), cancelledBy: user.id })
      return d
    })
    toast(`${t.no} cancelled`)
  }
  // a transfer still in transit can be cancelled: the stock goes back to the shop it came from
  const cancel = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Cancel {t.no}?</b>
          <p>
            {t.lines.length
              ? `${r2(t.lines.reduce((a, l) => a + l.qty, 0))} units go back to ${storeName(db, t.from)}.`
              : 'It has no items.'}
          </p>
        </>,
        { ok: 'CANCEL TRANSFER', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id),
        now = Date.now()
      if (!x || x.status !== 'in_transit') return d
      if (!x.lines.length) {
        d.transfers = d.transfers.filter((y) => y !== x)
        return d
      } // an empty transfer is simply deleted
      for (const l of x.lines) {
        const it = d.items.find((i) => i.id === l.itemId)
        if (it) addStock(it, x.from, l.qty)
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: x.from,
          qty: l.qty,
          reason: 'Transfer cancelled',
          note: x.no,
          by: user.id,
        })
      }
      x.status = 'cancelled'
      x.cancelledAt = now
      x.cancelledBy = user.id
      return d
    })
    toast(t.lines.length ? `${t.no} cancelled — stock is back at ${storeName(db, t.from)}` : `${t.no} deleted`)
  }
  const receive = async (t, q) => {
    // a short delivery is confirmed with what is missing, and the transfer says "Received short"
    const missing = t.lines
      .map((l) => {
        const n = Math.min(l.qty, Math.max(0, r2(Number(q[l.itemId]) || 0)))
        const it = db.items.find((i) => i.id === l.itemId)
        return { name: it?.name || '?', short: r2(l.qty - n), value: r2((l.qty - n) * (Number(it?.cost) || 0)) }
      })
      .filter((x) => x.short > 0)
    if (
      missing.length &&
      !(await askConfirm(
        <>
          <b>
            {r2(missing.reduce((a, x) => a + x.short, 0))} unit
            {missing.reduce((a, x) => a + x.short, 0) === 1 ? '' : 's'} missing — cost{' '}
            {money(r2(missing.reduce((a, x) => a + x.value, 0)), db.settings)}
          </b>
          {missing.slice(0, 5).map((x) => (
            <p key={x.name}>
              {x.name}: {x.short} short
            </p>
          ))}
          <p>{storeName(db, t.from)} sent them, but they did not arrive. Save as received short?</p>
        </>,
        { ok: 'YES, RECEIVED SHORT' },
      ))
    )
      return
    // more arrived than was recorded as sent (the sender counted wrong): the receiving shop gets everything that arrived and the extra comes off the sending shop's stock
    const extra = t.lines
      .map((l) => {
        const n = Math.max(0, r2(Number(q[l.itemId]) || 0))
        const it = db.items.find((i) => i.id === l.itemId)
        return {
          name: it?.name || '?',
          sent: l.qty,
          arrived: n,
          over: r2(n - l.qty),
          value: r2((n - l.qty) * (Number(it?.cost) || 0)),
        }
      })
      .filter((x) => x.over > 0)
    const overAll = r2(extra.reduce((a, x) => a + x.over, 0))
    if (
      extra.length &&
      !(await askConfirm(
        <>
          <b>
            {overAll} unit{overAll === 1 ? '' : 's'} more than sent
          </b>
          {extra.slice(0, 5).map((x) => (
            <p key={x.name}>
              {x.name}: {x.arrived} arrived, {x.sent} sent
            </p>
          ))}
          <p>
            {storeName(db, t.from)}'s stock goes down by the extra {overAll}, because they sent more than was recorded.
            Save as received?
          </p>
        </>,
        { ok: 'YES, RECEIVED MORE' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id),
        now = Date.now()
      for (const l of x.lines) {
        const n = Math.max(0, r2(Number(q[l.itemId]) || 0))
        if (!n) continue
        const it = d.items.find((i) => i.id === l.itemId)
        addStock(it, x.to, n)
        showForSale(d, it)
        l.received = n
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: x.to,
          qty: n,
          reason: 'Transfer in',
          note: `${x.no} ← ${storeName(d, x.from)}`,
          by: user.id,
        })
        const over = r2(n - l.qty)
        if (over > 0) {
          addStock(it, x.from, -over)
          l.extra = over
          d.stockMoves.push({
            id: uid('m_'),
            date: now,
            itemId: l.itemId,
            storeId: x.from,
            qty: -over,
            reason: 'Transfer extra',
            note: `${x.no} → ${storeName(d, x.to)}: ${n} arrived, ${l.qty} recorded as sent`,
            by: user.id,
          })
        }
        const short = r2(l.qty - n)
        if (short > 0)
          d.stockMoves.push({
            id: uid('m_'),
            date: now,
            itemId: l.itemId,
            storeId: x.to,
            qty: 0,
            reason: 'Transfer short',
            note: `${x.no}: ${short} missing`,
            by: user.id,
          })
      }
      x.status = missing.length ? 'received_short' : 'received'
      x.receivedAt = now
      x.receivedBy = user.id
      if (extra.length)
        logAudit(d, {
          type: 'transfer_extra',
          storeId: x.to,
          employeeId: user.id,
          detail:
            `${x.no}: ` +
            extra
              .map(
                (m) => `${m.arrived} × ${m.name} arrived, ${m.sent} sent — ${m.over} taken off ${storeName(d, x.from)}`,
              )
              .join(', '),
          amount: r2(extra.reduce((a, m) => a + m.value, 0)),
        })
      if (missing.length)
        logAudit(d, {
          type: 'transfer_short',
          storeId: x.to,
          employeeId: user.id,
          detail: `${x.no}: ` + missing.map((m) => `${m.short} × ${m.name}`).join(', '),
          amount: -r2(missing.reduce((a, m) => a + m.value, 0)),
        })
      return d
    })
    setRecv(null)
    toast(
      missing.length
        ? 'Transfer received short — logged'
        : extra.length
          ? 'Transfer received — the extra was taken off the sending shop'
          : 'Transfer received',
    )
  }
  return (
    <>
      <div className="toolbar">
        <button
          className="btn primary"
          onClick={() =>
            setEdit({
              from: storeId === ALL ? db.stores[0].id : storeId,
              to: db.stores.find((x) => x.id !== (storeId === ALL ? db.stores[0].id : storeId))?.id,
              note: '',
              lines: [],
            })
          }
        >
          <Plus size={16} />
          NEW TRANSFER
        </button>
        <button
          className="btn"
          onClick={() => {
            const me = storeId === ALL ? db.stores[0].id : storeId
            setEdit({ mode: 'request', to: me, from: db.stores.find((x) => x.id !== me)?.id, note: '', lines: [] })
          }}
        >
          <Download size={16} />
          REQUEST STOCK
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Transfer</th>
              <th>Date</th>
              <th>From → To</th>
              <th className="num">Items</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id}>
                <td>
                  <b style={{ fontWeight: 600 }}>{t.no}</b>
                </td>
                <td>{fmtDT(t.createdAt)}</td>
                <td>
                  {storeName(db, t.from)} <ArrowRight size={12} /> {storeName(db, t.to)}
                </td>
                <td className="num">
                  {t.status === 'received_short'
                    ? `${r2(t.lines.reduce((a, l) => a + (l.received || 0), 0))} of ${r2(t.lines.reduce((a, l) => a + l.qty, 0))}`
                    : r2(t.lines.reduce((a, l) => a + l.qty, 0))}
                </td>
                <td>
                  <span className={TO_STATUS[t.status][1]}>{TO_STATUS[t.status][0]}</span>
                </td>
                <td className="right">
                  {t.status === 'requested' && (
                    <>
                      {canAnswer(t) && (
                        <button
                          className="btn sm primary"
                          onClick={() =>
                            setEdit({
                              ...t,
                              mode: 'answer',
                              lines: t.lines.map((l) => ({
                                itemId: l.itemId,
                                qty: String(
                                  Math.min(
                                    l.qty,
                                    Math.max(
                                      0,
                                      stockOf(
                                        db.items.find((i) => i.id === l.itemId),
                                        t.from,
                                      ),
                                    ),
                                  ),
                                ),
                              })),
                            })
                          }
                        >
                          <Truck size={14} />
                          Send
                        </button>
                      )}{' '}
                      {canAnswer(t) && (
                        <button className="btn sm ghost" onClick={() => answerNo(t)}>
                          Decline
                        </button>
                      )}{' '}
                      {canWithdraw(t) && (
                        <button className="btn sm ghost" onClick={() => withdraw(t)}>
                          Cancel request
                        </button>
                      )}
                    </>
                  )}
                  {t.status === 'in_transit' && (
                    <>
                      {canRecv(t) && (
                        <button className="btn sm" onClick={() => setRecv(t)}>
                          <PackageCheck size={14} />
                          Receive
                        </button>
                      )}{' '}
                      {canCancel(t) && (
                        <button className="btn sm ghost" onClick={() => cancel(t)}>
                          {t.lines.length ? 'Cancel' : 'Delete'}
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No transfers yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <TransferEditor
          db={db}
          user={user}
          t={edit}
          lockFrom={posMode && edit.mode !== 'request'}
          lockTo={posMode && edit.mode === 'request'}
          onClose={() => setEdit(null)}
          onSend={edit.mode === 'request' ? request : send}
        />
      )}
      {recv && <ReceiveTransfer db={db} t={recv} onClose={() => setRecv(null)} onSave={(q) => receive(recv, q)} />}
    </>
  )
}
// mode: undefined = send stock, 'request' = ask another shop for stock, 'answer' = send what another shop asked for
function TransferEditor({ db, user, t: init, lockFrom, lockTo, onClose, onSend }) {
  const [t, setT] = useState(init)
  const req = t.mode === 'request',
    answer = t.mode === 'answer'
  const [q, setQ] = useState('')
  // an item with one combined stock for all shops has nothing to move between shops
  const items = db.items.filter((i) => i.trackStock && !i.hasVariants && !i.sharedStock)
  const matches = searchItems(
    items.filter((i) => !t.lines.some((l) => l.itemId === i.id)),
    q,
    8,
  )
  // one line per item, the item added last on top: an item that is already on the list gets one more and moves to the top
  const add = (i) => {
    setT((x) => {
      const old = x.lines.find((l) => l.itemId === i.id)
      const line = old ? { ...old, qty: r2((Number(old.qty) || 0) + 1) } : { itemId: i.id, qty: 1 }
      return { ...x, lines: [line, ...x.lines.filter((l) => l.itemId !== i.id)] }
    })
    setQ('')
  }
  // an item already on the list is not offered in the list below, but its barcode or full name still counts one more
  const enter = (text) => {
    const ex = findCode(items, text)?.item || searchItems(items, text, 1)[0]
    if (ex) add(ex)
    return ex
  }
  // the camera read a barcode: a code no item here has stays in the box, so the person sees what was read
  const scanned = (code) => {
    const hit = findCode(items, code)?.item
    if (hit) return add(hit)
    setQ(code)
    toast('Item not found: ' + code)
  }
  // whole numbers for pieces, at least 1, never more than the source shop has
  const lineErr = (l) => {
    const it = db.items.find((i) => i.id === l.itemId)
    const n = Number(l.qty)
    const src = stockOf(it, t.from)
    return l.qty === '' || isNaN(n)
      ? 'Type a quantity'
      : n <= 0
        ? 'At least 1'
        : it?.soldBy !== 'weight' && !Number.isInteger(n)
          ? 'Whole number'
          : !req && n > src
            ? `Only ${src} at ${storeName(db, t.from)}`
            : ''
  }
  const errs = t.lines.map(lineErr)
  const why =
    t.from === t.to
      ? 'Choose two different shops'
      : !t.lines.length
        ? 'Add at least one item'
        : errs.find(Boolean)
          ? 'Fix the quantities marked in red'
          : ''
  const units = r2(t.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0))
  const value = r2(
    t.lines.reduce(
      (a, l) => a + (Number(l.qty) || 0) * (Number(db.items.find((i) => i.id === l.itemId)?.cost) || 0),
      0,
    ),
  )
  const sendNow = async () => {
    if (why) return
    if (req) return onSend(t)
    if (
      (await askConfirm(
        <>
          <b>
            Send {units} unit{units === 1 ? '' : 's'} ({t.lines.length} item{t.lines.length === 1 ? '' : 's'}, cost{' '}
            {money(value, db.settings)})?
          </b>
          <p>
            From {storeName(db, t.from)} to {storeName(db, t.to)}. The stock leaves {storeName(db, t.from)} now.
          </p>
        </>,
        { ok: 'SEND' },
      )) &&
      (await bigMoneyOk(db, user, value, `Sending stock worth ${money(value, db.settings)}`))
    )
      onSend(t)
  }
  return (
    <Modal
      wide
      title={req ? 'Request stock' : answer ? `Send ${t.no}` : 'New transfer'}
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={sendNow}>
            {req ? (
              <>
                <Send size={16} />
                SEND REQUEST
              </>
            ) : (
              <>
                <Truck size={16} />
                SEND
              </>
            )}
          </button>
        </>
      }
    >
      {req && (
        <div className="muted small" style={{ marginBottom: 8 }}>
          Ask another shop to send you stock. Nothing moves until that shop sends it.
        </div>
      )}
      {answer && (
        <div className="muted small" style={{ marginBottom: 8 }}>
          {storeName(db, t.to)} asked for these. Change a quantity if you can send less. The stock leaves{' '}
          {storeName(db, t.from)} when you press SEND.
        </div>
      )}
      <div className="grid2">
        <Field label={req ? 'Ask shop' : 'From shop'}>
          <select
            className="input"
            value={t.from}
            disabled={!!lockFrom || answer}
            onChange={(e) => setT({ ...t, from: e.target.value })}
          >
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={req ? 'Deliver to' : 'To shop'}>
          <select
            className="input"
            value={t.to}
            disabled={!!lockTo || answer}
            onChange={(e) => setT({ ...t, to: e.target.value })}
          >
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Add item (search or scan)">
        <div className="row">
          <input
            aria-label="Add item (search or scan)"
            className="input grow"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && q.trim()) enter(q)
            }}
          />
          <ScanButton onCode={scanned} />
        </div>
        {matches.map((i) => (
          <div key={i.id} className="list-item" {...rowButton(() => add(i))}>
            <span className="grow">{i.name}</span>
            <span className="muted small">{stockOf(i, t.from)} at source</span>
          </div>
        ))}
      </Field>
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">At source</th>
            <th className="num">At destination</th>
            <th className="num">{req ? 'Ask for' : 'Send'}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, k) => {
            const it = db.items.find((i) => i.id === l.itemId)
            const src = stockOf(it, t.from)
            return (
              <tr key={l.itemId}>
                <td>{it?.name}</td>
                <td className="num">{src}</td>
                <td className="num">{stockOf(it, t.to)}</td>
                <td className="num">
                  <input
                    className="input rv-n"
                    type="number"
                    min="1"
                    step={it?.soldBy === 'weight' ? 'any' : 1}
                    aria-label={(req ? 'Ask for ' : 'Send ') + (it?.name || '')}
                    aria-invalid={!!errs[k]}
                    value={l.qty}
                    style={errs[k] ? { borderColor: 'var(--danger)' } : null}
                    onChange={(e) =>
                      setT({ ...t, lines: t.lines.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)) })
                    }
                  />
                  {errs[k] && <div className="field-err">{errs[k]}</div>}
                </td>
                <td>
                  <button
                    className="iconbtn"
                    aria-label="Remove"
                    onClick={() => setT({ ...t, lines: t.lines.filter((_, j) => j !== k) })}
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            )
          })}
          {!t.lines.length && (
            <tr>
              <td colSpan={5} className="muted">
                No items added
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {t.from === t.to && <div className="rv-warn red">Choose two different shops.</div>}
      <Field label="Note">
        <input className="input" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} />
      </Field>
    </Modal>
  )
}
function ReceiveTransfer({ db, t, onClose, onSave }) {
  const [q, setQ] = useState(() => Object.fromEntries(t.lines.map((l) => [l.itemId, l.qty])))
  const err = (l) => {
    const v = q[l.itemId],
      n = Number(v)
    return v === '' || isNaN(n)
      ? 'Type a number'
      : n < 0
        ? "Can't be below 0"
        : db.items.find((i) => i.id === l.itemId)?.soldBy !== 'weight' && !Number.isInteger(n)
          ? 'Whole number'
          : ''
  }
  const why = t.lines.map(err).find(Boolean) ? 'Fix the quantities marked in red' : ''
  return (
    <Modal
      title={`Receive ${t.no} at ${storeName(db, t.to)}`}
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={() => onSave(q)}>
            <PackageCheck size={16} />
            RECEIVE
          </button>
        </>
      }
    >
      <div className="muted small" style={{ marginBottom: 8 }}>
        Change a quantity if a different amount arrived than was sent. If more arrived, the extra is taken off the shop
        that sent it.
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Sent</th>
            <th className="num">Arrived</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.itemId}>
              <td>{db.items.find((i) => i.id === l.itemId)?.name}</td>
              <td className="num">{l.qty}</td>
              <td className="num">
                <input
                  className="input rv-n"
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Arrived"
                  aria-invalid={!!err(l)}
                  value={q[l.itemId]}
                  onChange={(e) => setQ({ ...q, [l.itemId]: e.target.value })}
                />
                {err(l) && <div className="field-err">{err(l)}</div>}
                {!err(l) && Number(q[l.itemId]) > l.qty && (
                  <div className="small muted">{`+${r2(Number(q[l.itemId]) - l.qty)} more than sent — taken off ${storeName(db, t.from)}`}</div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
