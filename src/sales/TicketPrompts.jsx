// Small pop-ups of the selling screen: the pack or size of an item, its price or weight, the camera scanner,
// the value of a discount typed at the till, a name, saving a ticket.
import { useState } from 'react'
import { MAX_PRICE, money, BIG_AMOUNT, r2 } from '../core/format'
import { askConfirm, Modal, Field } from '../core/ui'
import { TICKET_NAME_MAX } from '../core/valid'

export function PriceModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  const n = Number(v)
  const why =
    v === '' ? '' : !(n > 0) ? 'Enter a price above 0' : n > MAX_PRICE ? `The most is ${money(MAX_PRICE, s)}` : ''
  const ok = async () => {
    if (!(n > 0) || n > MAX_PRICE) return
    if (
      n >= BIG_AMOUNT &&
      !(await askConfirm(`${item.name}: ${money(r2(n), s)} — is that right?`, { ok: 'Yes, correct' }))
    )
      return
    onOk(r2(n))
  }
  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!(n > 0) || n > MAX_PRICE} onClick={ok}>
          ADD
        </button>
      }
    >
      <Field label={`Price (${s.currency})`}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={MAX_PRICE}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok()}
        />
      </Field>
      {why && (
        <div className="small" style={{ color: 'var(--danger)' }} role="alert">
          {why}
        </div>
      )}
    </Modal>
  )
}

export function WeightModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  const w = Number(v)
  const err = v === '' ? '' : !(w > 0) ? 'More than 0' : w > 999 ? 'At most 999 kg' : ''
  const ok = v !== '' && !err
  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <>
          {err && <span className="why">{err}</span>}
          <button className="btn primary" disabled={!ok} onClick={() => onOk(r2(w * 1000) / 1000)}>
            ADD
          </button>
        </>
      }
    >
      <Field label="Weight (kg)" error={err}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.001"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok && onOk(r2(w * 1000) / 1000)}
        />
      </Field>
      <div className="muted">
        {money(item.price, s)}/kg · Amount: <b>{money(r2(w * item.price), s)}</b>
      </div>
    </Modal>
  )
}

export function ScanModal({ onClose, onScan }) {
  const [v, setV] = useState('')
  return (
    <Modal
      title="Scan or enter barcode"
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          onClick={() => {
            onScan(v)
            setV('')
          }}
        >
          ADD
        </button>
      }
    >
      <Field label="Barcode / SKU">
        <input
          autoFocus
          className="input"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onScan(v)
              setV('')
            }
          }}
        />
      </Field>
      <div className="muted small">
        A USB/Bluetooth barcode scanner works anywhere on the sales screen — just scan. Weight-embedded barcodes
        (starting with 2) are supported.
      </div>
    </Modal>
  )
}

// value of a discount typed at the POS: above 0, a percentage at most 100 %, an amount at most the price ceiling
export function discValueWhy(d, raw, settings) {
  const t = String(raw ?? '').trim(),
    v = Number(t)
  if (!t) return d.type === 'percent' ? 'Type the percentage' : 'Type the amount'
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return 'Type a plain number, e.g. 10'
  if (!(v > 0)) return 'Enter a value above 0'
  if (d.type === 'percent' && v > 100) return 'A percentage discount can be at most 100%'
  if (d.type !== 'percent' && v > MAX_PRICE) return `At most ${money(MAX_PRICE, settings)}`
  if (Math.abs(r2(v) - v) > 1e-9) return 'At most 2 decimal places'
  return ''
}

export function DiscValueModal({ d, s, initial, onClose, onOk }) {
  const [v, setV] = useState(initial != null ? String(initial) : '')
  const [touched, setTouched] = useState(false)
  const why = discValueWhy(d, v, s)
  const ok = () => {
    setTouched(true)
    if (!why) onOk(r2(Number(v)))
  }
  return (
    <Modal
      title={d.name}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={touched && !!why} onClick={ok}>
          OK
        </button>
      }
    >
      <Field label={d.type === 'percent' ? 'Discount (%)' : `Discount (${s.currency})`}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={d.type === 'percent' ? 100 : undefined}
          value={v}
          onChange={(e) => {
            setTouched(true)
            setV(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && ok()}
        />
      </Field>
      {touched && why && (
        <div className="rv-warn" role="alert">
          {why}
        </div>
      )}
    </Modal>
  )
}

export function NamePrompt({ title, label, placeholder, onClose, onOk }) {
  const [v, setV] = useState('')
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!v.trim()} onClick={() => onOk(v)}>
          OK
        </button>
      }
    >
      <Field label={label}>
        <input
          autoFocus
          className="input caps"
          value={v}
          placeholder={placeholder}
          onChange={(e) => setV(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && v.trim() && onOk(v)}
        />
      </Field>
    </Modal>
  )
}

export function SaveTicketModal({
  s,
  initial,
  initialComment,
  title = 'Save ticket',
  hidePredefined,
  onClose,
  onSave,
}) {
  const [name, setName] = useState(initial || '')
  const [comment, setComment] = useState(initialComment || '')
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={() => onSave(name.trim(), comment.trim())}>
          SAVE
        </button>
      }
    >
      <Field label="Name" hint={`At most ${TICKET_NAME_MAX} letters. A name already in use gets a number added.`}>
        <input
          autoFocus
          className="input"
          maxLength={TICKET_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Counter 1, Mr Lee"
          onKeyDown={(e) => e.key === 'Enter' && onSave(name.trim(), comment.trim())}
        />
      </Field>
      <Field label="Comment (optional)">
        <input
          className="input"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="e.g. pay on Friday, deliver to house"
        />
      </Field>
      {!hidePredefined && s.predefinedTickets?.length > 0 && (
        <>
          <div className="muted small" style={{ marginBottom: 8 }}>
            Predefined tickets
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {s.predefinedTickets.map((p) => (
              <button key={p} className="btn sm" onClick={() => onSave(p, comment.trim())}>
                {p}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

// An item sold by the piece and in packs: which one? units = the piece and every pack that has a price
export function UnitPicker({ item, units, s, onClose, onPick }) {
  const m = (n) => money(n, s)
  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="var-grid">
        {units.map((u) => (
          <button key={u.id} className="var-btn" onClick={() => onPick(u)}>
            <b>
              {u.name}
              {u.qty !== 1 ? ` = ${u.qty} ${item.unitName || 'PCS'}` : ''}
            </b>
            <span>{u.price == null || u.price === '' ? 'Variable' : m(Number(u.price))}</span>
            {u.qty > 1 && item.price ? (
              <span className="small muted">
                {m(Number(u.price) / u.qty)} each · save{' '}
                {Math.max(0, Math.round((1 - Number(u.price) / (item.price * u.qty)) * 100))}%
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </Modal>
  )
}
// An item with sizes: which one? sizes = its sizes as this shop sees them
export function SizePicker({ item, sizes, s, onClose, onPick }) {
  const m = (n) => money(n, s)
  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="var-grid">
        {sizes.map((v) => (
          <button key={v.id} className="var-btn" onClick={() => onPick(v)}>
            <b>{v.variantName}</b>
            <span>{v.price == null ? 'Variable' : m(v.price)}</span>
            {v.trackStock && <span className={'small ' + (v.stock <= 0 ? 'neg' : 'muted')}>{v.stock} in stock</span>}
          </button>
        ))}
      </div>
    </Modal>
  )
}
