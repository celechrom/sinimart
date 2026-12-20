// Back Office → Inventory → Purchase orders: the list, the order editor, receiving a delivery against an order.
import { money, isoDay, r2, uid, fmtDate, fmtDT } from '../core/format'
import { useStore } from '../core/store'
import { useState } from 'react'
import { pad, poSubtotal, poExtra, PO_STATUS, receiveOnPO, incomingOf, poText } from './poRules'
import { normText } from './ocr/parse'
import { toast, askConfirm, rowButton, Field, Modal } from '../core/ui'
import { Plus, ArrowLeft, Wand2, Trash2, Copy, Send, PackageCheck } from 'lucide-react'
import { searchItems, findCode } from '../items/catalog'
import { lastBuyFrom, supplierByName, itemsOfSupplier } from './supplierItems'
import { unitsOf, fmtQty } from '../items/units'
import { lowLevel } from './stockRules'
import { soldQty } from './salesSpeed'
import { ALL, storeName } from '../core/shops'
import { stockOf, holderOf } from './levels'
import { byId } from '../core/lookup'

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
      .filter((i) => i.trackStock && !i.stockFrom && !i.bundle?.length && !p.lines.some((l) => l.itemId === i.id))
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
                          <span className="muted small">stock {stockOf(holderOf(db.items, i), p.storeId)}</span>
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
                              <td className="num small">
                                stock {fmtQty(i, stockOf(holderOf(db.items, i), p.storeId))}
                              </td>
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
                    const it = byId(db.items).get(l.itemId)
                    return (
                      <tr key={l.itemId}>
                        <td>
                          {it?.name || '—'}
                          <div className="small muted">{it?.sku}</div>
                        </td>
                        <td className="num">{fmtQty(it, stockOf(holderOf(db.items, it), p.storeId))}</td>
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
                    {h.lines.map((l) => `${byId(db.items).get(l.itemId)?.name} +${l.qty}`).join(', ')}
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
            const it = byId(db.items).get(l.itemId)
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
