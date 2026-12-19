// Review of a scanned invoice before it is accepted: each line matched to an item, quantities, costs, warnings.
import { money, r2, uid, fmtDT } from '../core/format'
import { useState, useMemo } from 'react'
import { makeRow, MATCH_OK } from './ocr/match'
import { askConfirm, toast, Field, rowButton } from '../core/ui'
import { autoSkus } from '../core/data'
import { findDuplicate, applyReceiving, STATUS } from './receiving'
import { ArrowLeft, Sparkles, AlertTriangle, Search, Trash2, Plus, CircleCheck, X, Check, Pencil } from 'lucide-react'
import { normText } from './ocr/parse'
import { ItemPicker } from './ItemPicker'
import { ItemModal } from '../items/ItemModal'
import { storeName } from '../core/shops'
import { nameCase } from '../core/valid'

const FLAG = {
  unmatched: ['Pick item', 'red'],
  check: ['Check match', ''],
  math: ['Qty × price ≠ amount', ''],
  repaired: ['Decimal point fixed', ''],
  price: ['Cost differs from usual', ''],
}

// Review screen
export function Review({ db, setDb, user, isManager, draft, onClose }) {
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

const titleCase = (t) =>
  (t || '')
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(\d+)(ml|l|g|kg|s)\b/gi, (_, n, u) => n + u.toLowerCase())
