// The business details printed on quotations, invoices and bills.
import { useState } from 'react'
import { docSettings } from './docRules'
import { toast, Modal, Field } from '../core/ui'

// Business details printed on documents
export function BusinessDetails({ db, setDb, onClose }) {
  const [f, setF] = useState(docSettings(db))
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const terms = Number(f.terms),
    valid = Number(f.validDays)
  const err = !String(f.company).trim()
    ? 'Type the business name'
    : !(terms >= 0 && terms <= 365 && Number.isInteger(terms))
      ? 'Payment terms: whole days, 0 to 365'
      : !(valid >= 1 && valid <= 365 && Number.isInteger(valid))
        ? 'Quotations valid: whole days, 1 to 365'
        : ''
  const save = () => {
    if (err) return
    setDb((d) => {
      d.settings.docs = { ...f, company: String(f.company).trim(), terms, validDays: valid }
      return d
    })
    toast('Business details saved')
    onClose()
  }
  return (
    <Modal
      guard
      title="Business details on documents"
      onClose={onClose}
      onEnter={save}
      footer={
        <>
          {err && <span className="why">{err}</span>}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!!err} onClick={save}>
            SAVE
          </button>
        </>
      }
    >
      <div className="small muted" style={{ marginBottom: 10 }}>
        Printed at the top of every quotation, invoice and bill. Each shop's address and phone come from Shops.
      </div>
      <Field label="Business name">
        <input className="input" maxLength={80} value={f.company} onChange={set('company')} />
      </Field>
      <div className="grid2">
        <Field label="Company / SSM reg. no. (optional)">
          <input className="input" maxLength={40} value={f.ssm} onChange={set('ssm')} />
        </Field>
        <Field label="SST reg. no. (optional)">
          <input className="input" maxLength={40} value={f.sst} onChange={set('sst')} />
        </Field>
        <Field label="Bank (for payments)">
          <input
            className="input"
            maxLength={40}
            value={f.bankName}
            onChange={set('bankName')}
            placeholder="e.g. Maybank"
          />
        </Field>
        <Field label="Account name">
          <input className="input" maxLength={60} value={f.bankHolder} onChange={set('bankHolder')} />
        </Field>
        <Field label="Account no.">
          <input className="input" maxLength={30} value={f.bankAcc} onChange={set('bankAcc')} />
        </Field>
        <Field label="Invoices due after (days)">
          <input className="input" type="number" min="0" step="1" value={f.terms} onChange={set('terms')} />
        </Field>
        <Field label="Quotations valid for (days)">
          <input className="input" type="number" min="1" step="1" value={f.validDays} onChange={set('validDays')} />
        </Field>
      </div>
      <Field label="Footer note (optional)">
        <textarea
          className="input"
          rows={2}
          maxLength={300}
          value={f.footer}
          onChange={set('footer')}
          placeholder="e.g. Goods sold are not returnable."
        />
      </Field>
    </Modal>
  )
}
