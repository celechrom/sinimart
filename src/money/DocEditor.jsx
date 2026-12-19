// The editor for a quotation, invoice or bill: who it is for and its lines.
import { money, r2 } from '../core/format'
import { KINDS, docProblems, docTotals } from './docRules'
import { useState, useMemo } from 'react'
import { viewItems } from '../core/model'
import { searchItems, findCode } from '../items/catalog'
import { unitsOf, fmtQty } from '../items/units'
import { Modal, Field } from '../core/ui'
import { X, Plus, Trash2 } from 'lucide-react'

// a price for a box: 21.90, or empty when the item has no fixed price
const p2 = (v) => (v === '' || v == null || isNaN(Number(v)) ? '' : Number(v).toFixed(2))

// Making or changing a quotation, bill or invoice
export function DocEditor({ db, doc0, onClose, onSave }) {
  const s = db.settings,
    m = (n) => money(n, s),
    k = KINDS[doc0.kind]
  const [f, setF] = useState(doc0)
  const [find, setFind] = useState('')
  const [who, setWho] = useState('')
  const [newCust, setNewCust] = useState(!doc0.customerId && !!doc0.to?.name)
  const shop = useMemo(
    () => viewItems(db, f.storeId).filter((i) => !i.hasVariants && i.available !== false),
    [db, f.storeId],
  )
  const matches = searchItems(shop, find, 8)
  const custMatches = who.trim()
    ? db.customers
        .filter((c) =>
          [c.name, c.phone, c.company].some((x) =>
            String(x || '')
              .toLowerCase()
              .includes(who.trim().toLowerCase()),
          ),
        )
        .slice(0, 6)
    : []
  const cust = f.customerId && db.customers.find((c) => c.id === f.customerId)
  const setTo = (p) => setF({ ...f, to: { ...(f.to || {}), ...p } })
  const lineName = (it, u) =>
    u && u.id !== 'base'
      ? `${it.name} (${u.name}${u.qty > 1 && Number.isInteger(Number(u.qty)) ? ' ' + u.qty : ''})`
      : it.name
  const addItem = (it, u = null) => {
    const unit = u && u.id !== 'base' ? u : null
    setF((x) => ({
      ...x,
      lines: [
        ...x.lines,
        {
          key: 'l' + Date.now().toString(36) + x.lines.length,
          itemId: it.id,
          name: lineName(it, unit),
          qty: 1,
          price: p2(unit ? unit.price : it.price),
          ...(unit ? { unitId: unit.id, unitName: unit.name, unitQty: Number(unit.qty) } : {}),
        },
      ],
    }))
    setFind('')
  }
  const addFound = () => {
    const hit = findCode(shop, find)
    if (hit) addItem(hit.item, hit.unit)
    else if (matches[0]) addItem(matches[0])
  }
  const setLine = (i, p) => setF((x) => ({ ...x, lines: x.lines.map((l, j) => (j === i ? { ...l, ...p } : l)) }))
  const setUnit = (i, it, uid) => {
    const u = unitsOf(it).find((x) => x.id === uid)
    setLine(i, {
      unitId: u.id === 'base' ? undefined : u.id,
      unitName: u.id === 'base' ? undefined : u.name,
      unitQty: u.id === 'base' ? undefined : Number(u.qty),
      name: lineName(it, u),
      price: p2(u.price),
    })
  }
  const problems = docProblems(db, f)
  const t = f.lines.length ? docTotals(db, f) : null
  const label = f.kind === 'invoice' ? 'ISSUE INVOICE' : f.id ? 'SAVE' : `SAVE ${k.name.toUpperCase()}`
  return (
    <Modal
      wide
      title={f.id ? `${k.name} ${f.no}` : `New ${k.name.toLowerCase()}`}
      onClose={onClose}
      footer={
        <>
          {problems.length > 0 && <span className="why">{problems[0]}</span>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={problems.length > 0}
            onClick={() =>
              onSave({
                ...f,
                discount: Number(f.discount) || 0,
                to: cust ? { company: f.to?.company || '', address: f.to?.address || '' } : f.to,
              })
            }
          >
            {label}
          </button>
        </>
      }
    >
      <div className="grid2">
        <Field label={f.kind === 'quote' ? 'Shop (prices from)' : 'Shop (stock and prices from)'}>
          <select className="input" value={f.storeId || ''} onChange={(e) => setF({ ...f, storeId: e.target.value })}>
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        {f.kind === 'quote' && (
          <Field label="Valid until">
            <input
              className="input"
              type="date"
              value={f.validUntil || ''}
              onChange={(e) => setF({ ...f, validUntil: e.target.value })}
            />
          </Field>
        )}
        {f.kind === 'invoice' && (
          <Field label="Payment due">
            <input
              className="input"
              type="date"
              value={f.dueDate || ''}
              onChange={(e) => setF({ ...f, dueDate: e.target.value })}
            />
          </Field>
        )}
        {f.kind === 'bill' && (
          <Field label="Customer's reference (optional)">
            <input
              className="input"
              maxLength={40}
              value={f.ref || ''}
              onChange={(e) => setF({ ...f, ref: e.target.value })}
            />
          </Field>
        )}
      </div>
      <h4 style={{ margin: '6px 0 8px' }}>For</h4>
      {cust ? (
        <div className="row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
          <b>{cust.name}</b>
          <span className="muted small">{cust.phone}</span>
          <button className="btn sm" onClick={() => setF({ ...f, customerId: null })}>
            <X size={14} />
            Change
          </button>
        </div>
      ) : !newCust ? (
        <div style={{ marginBottom: 10, position: 'relative' }}>
          <input
            className="input"
            aria-label="Find the customer"
            placeholder="Find the customer — name or phone"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          />
          {custMatches.length > 0 && (
            <div className="card" style={{ marginTop: 4 }}>
              {custMatches.map((c) => (
                <button
                  key={c.id}
                  className="list-item"
                  style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}
                  onClick={() => {
                    setF({ ...f, customerId: c.id, to: { company: c.company || '', address: c.address || '' } })
                    setWho('')
                  }}
                >
                  <b>{c.name}</b> <span className="muted small">{c.phone}</span>
                </button>
              ))}
            </div>
          )}
          <button
            className="btn sm"
            style={{ marginTop: 6 }}
            onClick={() => {
              setNewCust(true)
              setTo({ name: who.trim() })
              setWho('')
            }}
          >
            <Plus size={14} />
            Someone not in the list
          </button>
        </div>
      ) : (
        <>
          <div className="grid2">
            <Field label="Name">
              <input
                className="input"
                maxLength={60}
                value={f.to?.name || ''}
                onChange={(e) => setTo({ name: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <input
                className="input"
                inputMode="tel"
                maxLength={20}
                value={f.to?.phone || ''}
                onChange={(e) => setTo({ phone: e.target.value })}
              />
            </Field>
          </div>
          {f.kind === 'invoice' && (
            <div className="small muted" style={{ margin: '-4px 0 8px' }}>
              They are added as a customer, so the invoice can go on their account.
            </div>
          )}
          <button
            className="btn sm"
            style={{ marginBottom: 10 }}
            onClick={() => {
              setNewCust(false)
              setF({ ...f, to: { name: '', company: '', phone: '', address: '' } })
            }}
          >
            Choose a saved customer instead
          </button>
        </>
      )}
      <div className="grid2">
        <Field label="Company (optional)">
          <input
            className="input"
            maxLength={80}
            value={f.to?.company || ''}
            onChange={(e) => setTo({ company: e.target.value })}
          />
        </Field>
        <Field label="Address (optional)">
          <textarea
            className="input"
            rows={2}
            maxLength={200}
            value={f.to?.address || ''}
            onChange={(e) => setTo({ address: e.target.value })}
          />
        </Field>
      </div>
      <h4 style={{ margin: '6px 0 8px' }}>Items</h4>
      <div style={{ position: 'relative', marginBottom: 8 }}>
        <input
          className="input"
          aria-label="Add item"
          placeholder="Add item — name, barcode or SKU"
          value={find}
          onChange={(e) => setFind(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              addFound()
            }
          }}
        />
        {find.trim() && (
          <div className="card" style={{ marginTop: 4 }}>
            {matches.map((it) => (
              <button
                key={it.id}
                className="list-item"
                style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}
                onClick={() => addItem(it)}
              >
                <span className="grow">{it.name}</span>
                <span className="muted small">
                  {it.price == null ? 'Variable' : m(it.price)}
                  {it.trackStock ? ` · ${fmtQty(it, it.stock)}` : ''}
                </span>
              </button>
            ))}
            {!matches.length && <div className="empty small">Nothing found</div>}
          </div>
        )}
        <button
          className="btn sm"
          style={{ marginTop: 6 }}
          onClick={() =>
            setF((x) => ({
              ...x,
              lines: [...x.lines, { key: 'l' + Date.now().toString(36), itemId: null, name: '', qty: 1, price: '' }],
            }))
          }
        >
          <Plus size={14} />
          Other line (delivery, service…)
        </button>
      </div>
      {f.lines.length > 0 && (
        <div className="tbl-wrap">
          <table className="tbl doc-edit">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Qty</th>
                <th className="num">Price ({s.currency})</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {f.lines.map((l, i) => {
                const it = l.itemId && shop.find((x) => x.id === l.itemId)
                const units = it
                  ? unitsOf(it).filter((u) => u.id === 'base' || (u.price != null && u.price !== ''))
                  : []
                return (
                  <tr key={l.key || i}>
                    <td>
                      {it ? (
                        <>
                          {it.name}
                          {units.length > 1 && (
                            <select
                              className="input"
                              aria-label={'Unit for ' + it.name}
                              style={{ marginTop: 4 }}
                              value={l.unitId || 'base'}
                              onChange={(e) => setUnit(i, it, e.target.value)}
                            >
                              {units.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.id === 'base' ? u.name : `${u.name} (${u.qty})`}
                                </option>
                              ))}
                            </select>
                          )}
                        </>
                      ) : (
                        <input
                          className="input"
                          aria-label="Line description"
                          maxLength={80}
                          placeholder="e.g. Delivery"
                          value={l.name}
                          onChange={(e) => setLine(i, { name: e.target.value })}
                        />
                      )}
                    </td>
                    <td className="num">
                      <input
                        className="input rv-n"
                        style={{ width: 80 }}
                        type="number"
                        min="0"
                        step="any"
                        aria-label={'Quantity of ' + (l.name || 'line')}
                        value={l.qty}
                        onChange={(e) => setLine(i, { qty: e.target.value })}
                      />
                    </td>
                    <td className="num">
                      <input
                        className="input rv-n"
                        style={{ width: 100 }}
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={'Price of ' + (l.name || 'line')}
                        value={l.price}
                        onChange={(e) => setLine(i, { price: e.target.value })}
                      />
                    </td>
                    <td className="num">{m(r2((Number(l.price) || 0) * (Number(l.qty) || 0)))}</td>
                    <td>
                      <button
                        className="iconbtn"
                        aria-label={'Remove ' + (l.name || 'line')}
                        onClick={() => setF((x) => ({ ...x, lines: x.lines.filter((_, j) => j !== i) }))}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <div className="grid2" style={{ marginTop: 10 }}>
        <Field label={`Discount on the total (${s.currency})`}>
          <input
            className="input"
            type="number"
            min="0"
            step="0.01"
            value={f.discount}
            onChange={(e) => setF({ ...f, discount: e.target.value })}
          />
        </Field>
        <Field label="Note on the document (optional)">
          <textarea
            className="input"
            rows={2}
            maxLength={300}
            value={f.notes || ''}
            onChange={(e) => setF({ ...f, notes: e.target.value })}
            placeholder="Delivery date, terms…"
          />
        </Field>
      </div>
      {t && (
        <div className="doc-totals">
          <span>Subtotal {m(t.subtotal)}</span>
          {t.discountTotal > 0 && <span>Discount -{m(t.discountTotal)}</span>}
          {t.taxAdded > 0 && <span>Tax {m(t.taxAdded)}</span>}
          <b>Total {m(t.total)}</b>
        </div>
      )}
    </Modal>
  )
}
