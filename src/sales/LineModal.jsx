// The pop-up for one line of the ticket: quantity, price, discounts, a note, remove.
import { useState } from 'react'
import { MAX_QTY, BIG_QTY, isVariableDisc, discLabel } from './ticket'
import { MAX_PRICE, money, BIG_AMOUNT, r2 } from '../core/format'
import { askConfirm, Modal, Field } from '../core/ui'
import { discValueWhy } from './TicketPrompts'
import { Trash2, Minus, Plus, Undo2 } from 'lucide-react'
import { can } from '../core/perms'

export function LineModal({ line, db, user, onClose, onSave, onRemove }) {
  const neg = line.qty < 0
  const [qty, setQty] = useState(String(Math.abs(line.qty)))
  const [price, setPrice] = useState(String(line.price))
  const [disc, setDisc] = useState(line.discountIds || [])
  // values typed for discounts that have none in Back Office
  const [vals, setVals] = useState(() =>
    Object.fromEntries(Object.entries(line.discountVals || {}).map(([k, v]) => [k, String(v)])),
  )
  const lineDiscs = db.discounts.filter(
    (d) => !d.restricted || can(db, user, 'pos.restrictedDiscounts') || disc.includes(d.id),
  )
  const [comment, setComment] = useState(line.comment || '')
  const canPrice = can(db, user, 'pos.changePrice')
  const item = db.items.find((x) => x.id === line.itemId)
  const byWeight = item?.soldBy === 'weight'
  const q = Number(qty)
  const p = Number(price)
  const [err, setErr] = useState('')
  const save = async () => {
    // plain numbers only, and a ceiling (a barcode scanned into this box is caught)
    if (!(q > 0)) return setErr('Quantity must be more than 0 — use Remove to take the item off')
    if (!/^\d*\.?\d+$|^\d+\.$/.test(qty.trim())) return setErr('Type a plain number, e.g. 3')
    if (q > MAX_QTY) return setErr(`At most ${MAX_QTY.toLocaleString()} — was a barcode scanned into the quantity?`)
    if (!byWeight && !Number.isInteger(q)) return setErr('This item is sold by the piece — use a whole number')
    if (line.returnOf && line.maxQty && q > line.maxQty)
      return setErr(`Only ${line.maxQty} can be returned from that receipt`)
    if (canPrice && !line.returnOf) {
      if (!(price !== '' && p >= 0)) return setErr('Price can\'t be negative — use "Return an item" for returns')
      if (p > MAX_PRICE) return setErr(`Price can't be more than ${money(MAX_PRICE, db.settings)}`)
      if (
        p !== line.price &&
        p * q >= BIG_AMOUNT &&
        !(await askConfirm(`${line.name}: ${money(r2(p * q), db.settings)} — is that right?`, { ok: 'Yes, correct' }))
      )
        return
    }
    if (
      q > BIG_QTY &&
      q !== Math.abs(line.qty) &&
      !(await askConfirm(
        <>
          <b>
            {q} × {line.name}?
          </b>
          <p>
            That is {money(r2(q * (canPrice && !line.returnOf ? p : line.price)), db.settings)} for this line. Is the
            quantity right?
          </p>
        </>,
        { ok: 'Yes, correct' },
      ))
    )
      return
    const typed = {}
    for (const d of db.discounts.filter((x) => disc.includes(x.id) && isVariableDisc(x))) {
      const why = discValueWhy(d, vals[d.id], db.settings)
      if (why) return setErr(`${d.name}: ${why}`)
      typed[d.id] = r2(Number(vals[d.id]))
    }
    onSave({
      qty: ((neg ? -1 : 1) * r2(q * 1000)) / 1000,
      price: canPrice && !line.returnOf ? r2(p) : line.price,
      discountIds: disc,
      discountVals: typed,
      comment,
    })
  }
  return (
    <Modal
      title={line.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" onClick={onRemove}>
            <Trash2 size={16} />
            Remove
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn primary" onClick={save}>
            SAVE
          </button>
        </>
      }
    >
      <Field label={neg ? 'Quantity returned' : 'Quantity'}>
        <div className="qty-ctl">
          <button aria-label="Less" onClick={() => setQty(String(Math.max(0, r2(q - 1))))}>
            <Minus size={18} />
          </button>
          <input
            value={qty}
            inputMode={byWeight ? 'decimal' : 'numeric'}
            aria-label="Quantity"
            onChange={(e) => {
              setErr('')
              setQty(e.target.value)
            }}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button
            aria-label="More"
            onClick={() =>
              setQty(
                String(line.returnOf ? Math.min(line.maxQty || Infinity, r2(q + 1)) : Math.min(MAX_QTY, r2(q + 1))),
              )
            }
          >
            <Plus size={18} />
          </button>
        </div>
      </Field>
      {neg && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <Undo2 size={16} />
          Returned item — goes back into stock when the sale is completed
        </div>
      )}
      <Field label={'Price' + (canPrice ? '' : ' (not allowed for your role)')}>
        <input
          className="input"
          type="number"
          step="0.01"
          min="0"
          disabled={!canPrice || !!line.returnOf}
          value={price}
          onChange={(e) => {
            setErr('')
            setPrice(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </Field>
      {err && (
        <div className="rv-warn" style={{ marginBottom: 10 }} role="alert">
          {err}
        </div>
      )}
      <Field label="Comment">
        <input
          className="input"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional note"
        />
      </Field>
      <Field label="Discounts">
        {lineDiscs.map((d) => {
          const on = disc.includes(d.id),
            vary = isVariableDisc(d)
          return (
            <div key={d.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <label className="check" style={{ flex: 1 }}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    setErr('')
                    setDisc(on ? disc.filter((x) => x !== d.id) : [...disc, d.id])
                  }}
                />
                <span style={{ flex: 1 }}>{d.name}</span>
                {!(vary && on) && (
                  <span className="muted">
                    {vary
                      ? d.type === 'percent'
                        ? 'Type %'
                        : 'Type amount'
                      : discLabel(d, null, (v) => money(v, db.settings))}
                  </span>
                )}
              </label>
              {vary && on && (
                <span className="row" style={{ gap: 4, alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ width: 96 }}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    max={d.type === 'percent' ? 100 : undefined}
                    aria-label={`${d.name} value`}
                    autoFocus={!vals[d.id]}
                    value={vals[d.id] ?? ''}
                    onChange={(e) => {
                      setErr('')
                      setVals({ ...vals, [d.id]: e.target.value })
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && save()}
                  />
                  <span className="muted small">{d.type === 'percent' ? '%' : `${db.settings.currency} each`}</span>
                </span>
              )}
            </div>
          )
        })}
      </Field>
    </Modal>
  )
}
