// Scanned invoice review: the header (supplier, invoice, order), the table of lines, and the buttons under it.
import { Field, rowButton } from '../core/ui'
import { storeName } from '../core/shops'
import { Sparkles, AlertTriangle, Search, Trash2, Plus, Pencil } from 'lucide-react'
import { fmtDT, r2 } from '../core/format'
import { STATUS } from './receiving'
import { normText } from './ocr/parse'
import { MATCH_OK } from './ocr/match'

const FLAG = {
  unmatched: ['Pick item', 'red'],
  check: ['Check match', ''],
  math: ['Qty × price ≠ amount', ''],
  fromTotal: ['Cost worked out from the line total', ''],
  repaired: ['Decimal point fixed', ''],
  price: ['Cost differs from usual', ''],
}

// (part of Review)
export function ReviewHeader({ readOnly, d, setD, db, s, rows, po, poHits, dup }) {
  return (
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
                  <span className="badge amber">Address doesn't mention {storeName(db, d.storeId)} — right shop?</span>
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
                Check these against the paper. The supplier's terms, address and bank are saved to their record when you
                accept.
              </div>
            </div>
          )
        })()}
      {po && (
        <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>
          Linked to {po.no}: {poHits} of {po.lines.length} ordered items are on this invoice. Ordered quantities are
          shown under each line.
        </div>
      )}
      {dup && (
        <div className="rv-warn red">
          <AlertTriangle size={16} />
          This invoice was already recorded on {fmtDT(dup.createdAt)} ({STATUS[dup.status][0].toLowerCase()}).
        </div>
      )}
    </div>
  )
}

// (part of Review)
export function ReviewLines({
  rows,
  itemById,
  hover,
  setHover,
  setPage,
  readOnly,
  upd,
  d,
  setPick,
  m,
  poLine,
  setD,
  addRow,
}) {
  return (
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
                          fromTotal: false,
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
                          <div className="small" style={{ color: left === r.stockQty ? 'var(--ok)' : 'var(--warn)' }}>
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
  )
}

// (part of Review)
export function ReviewActions({
  readOnly,
  unmatched,
  isManager,
  createUnmatched,
  inc,
  itemById,
  d,
  returns,
  badQty,
  badPrice,
  aboveSell,
  toCheck,
  setD,
}) {
  return (
    !readOnly && (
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
            {returns.length} line{returns.length > 1 ? 's are' : ' is'} a return to the supplier — stock will go down
            for {returns.length > 1 ? 'them' : 'it'}.
          </div>
        )}
        {badQty.length > 0 && (
          <div className="rv-warn red">
            <AlertTriangle size={16} />
            {badQty.length} line{badQty.length > 1 ? 's have' : ' has'} no quantity — enter a number (a negative number
            means goods returned to the supplier), or untick the line.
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
    )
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
