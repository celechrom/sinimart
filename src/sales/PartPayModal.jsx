// "Pay part of this ticket": the cashier types how much the customer pays now (never more than the balance).
import { useState } from 'react'
import { Modal, Field } from '../core/ui'
import { r2 } from '../core/format'

export function PartPayModal({ balance, m, onPay, onClose }) {
  const [v, setV] = useState('')
  const n = r2(Number(v) || 0)
  const err =
    v === ''
      ? ''
      : n <= 0
        ? 'Type an amount above zero'
        : n > balance + 0.0001
          ? `At most ${m(balance)} is left on this ticket`
          : ''
  const go = () => {
    if (n > 0 && !err) onPay(n)
  }
  return (
    <Modal
      title="Pay part of this ticket"
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={n <= 0 || !!err} onClick={go}>
          PAY PART
        </button>
      }
    >
      <div className="muted small" style={{ marginBottom: 8 }}>
        Balance on the ticket: <b>{m(balance)}</b>. The rest stays on the ticket.
      </div>
      <Field label="Amount the customer pays now">
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          placeholder={balance.toFixed(2)}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
        />
      </Field>
      {err && (
        <div className="rv-warn" role="alert">
          {err}
        </div>
      )}
    </Modal>
  )
}
