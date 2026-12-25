// Settings: the store and receipt card, the features card, and the tax pop-up.
import { Field, SwitchRow, toast, Modal, askConfirm } from '../core/ui'
import { NAME_MAX } from '../core/valid'
import { RECEIPT_LINE_MAX, dedupe, negMode, saveTax } from './settingsRules'
import { payKind, KINDS } from '../money/payKinds'
import { askScan } from '../devices/Scanner'
import { Trash2 } from 'lucide-react'
import { r2 } from '../core/format'

// (part of SettingsPage)
export function StoreSettings({ tab, errs, f, set, setF, save }) {
  return (
    tab === 'shop' && (
      <div className="card card-pad">
        <h4>Store & receipt</h4>
        <div className="grid2">
          <Field label="Business name" error={errs.storeName}>
            <input className="input" maxLength={NAME_MAX} value={f.storeName} onChange={set('storeName')} />
          </Field>
          <Field label="Phone" error={errs.phone}>
            <input className="input" type="tel" value={f.phone || ''} onChange={set('phone')} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Registered company name" hint="Printed on every receipt">
            <input className="input" maxLength={NAME_MAX} value={f.companyName || ''} onChange={set('companyName')} />
          </Field>
          <Field label="SSM number" hint="Printed on every receipt">
            <input className="input" maxLength={40} value={f.ssmNo || ''} onChange={set('ssmNo')} />
          </Field>
        </div>
        <div className="muted small" style={{ marginBottom: 12 }}>
          Each shop's own name, address and phone are set in Shops and printed on its receipts.
        </div>
        <Field label="Receipt header" error={errs.receiptHeader} hint={`Up to ${RECEIPT_LINE_MAX} letters`}>
          <input
            className="input"
            maxLength={RECEIPT_LINE_MAX}
            value={f.receiptHeader}
            onChange={set('receiptHeader')}
          />
        </Field>
        <Field label="Receipt footer" error={errs.receiptFooter} hint={`Up to ${RECEIPT_LINE_MAX} letters`}>
          <input
            className="input"
            maxLength={RECEIPT_LINE_MAX}
            value={f.receiptFooter}
            onChange={set('receiptFooter')}
          />
        </Field>
        <div className="grid2">
          <Field label="Currency symbol" error={errs.currency}>
            <input className="input" maxLength={4} value={f.currency} onChange={set('currency')} />
          </Field>
          <Field label="Cash rounding">
            <select className="input" value={f.cashRounding} onChange={set('cashRounding')}>
              <option value={0}>None</option>
              <option value={0.05}>0.05</option>
              <option value={0.1}>0.10</option>
              <option value={0.5}>0.50</option>
              <option value={1}>1.00</option>
            </select>
          </Field>
        </div>
        <Field
          label="Payment types (comma separated)"
          error={errs.paymentTypes}
          hint="Each name once, up to 20 letters. Credit (hutang) and Gift voucher are built in."
        >
          <input
            className="input"
            value={f.paymentTypes.join(', ')}
            onChange={(e) =>
              setF({
                ...f,
                paymentTypes: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </Field>
        <div className="pay-kinds">
          <div className="small muted">
            What each payment type is. Only <b>cash</b> is counted in the cash drawer; a QR type shows the shop's
            DuitNow code.
          </div>
          {dedupe(f.paymentTypes).map((t) => (
            <label key={t} className="pay-kind">
              <span>{t}</span>
              <select
                className="input"
                aria-label={'Kind of payment: ' + t}
                value={payKind(f, t)}
                onChange={(e) => setF({ ...f, paymentKinds: { ...(f.paymentKinds || {}), [t]: e.target.value } })}
              >
                {KINDS.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <Field label="Predefined ticket names (comma separated)" error={errs.predefinedTickets}>
          <input
            className="input"
            value={(f.predefinedTickets || []).join(', ')}
            onChange={(e) =>
              setF({
                ...f,
                predefinedTickets: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </Field>
        <h4 style={{ marginTop: 10 }}>Loyalty</h4>
        <SwitchRow
          label="Loyalty points"
          hint="Customers earn points on every purchase and can redeem them as a discount"
          checked={f.loyaltyEnabled}
          onChange={(v) => setF({ ...f, loyaltyEnabled: v })}
        />
        <div className="grid2" style={{ marginTop: 12 }}>
          <Field label="Points earned (% of sale value)" error={errs.loyaltyPercent}>
            <input
              className="input"
              type="number"
              step="0.1"
              value={f.loyaltyPercent}
              onChange={set('loyaltyPercent')}
            />
          </Field>
          <Field label={`Value of 1 point (${f.currency})`} error={errs.pointValue}>
            <input className="input" type="number" step="0.01" value={f.pointValue} onChange={set('pointValue')} />
          </Field>
        </div>
        <h4 style={{ marginTop: 10 }}>Pricing, credit & expiry</h4>
        <div className="grid2">
          <Field label="Target margin % (price suggestions)" error={errs.targetMargin}>
            <input className="input" type="number" value={f.targetMargin} onChange={set('targetMargin')} />
          </Field>
          <Field label="Round suggested prices">
            <select className="input" value={f.priceRounding} onChange={set('priceRounding')}>
              <option value="none">No rounding</option>
              <option value="0.05">Up to 0.05</option>
              <option value="0.10">Up to 0.10</option>
              <option value="0.50">Up to 0.50</option>
              <option value=".90">End in .90</option>
              <option value=".99">End in .99</option>
            </select>
          </Field>
          <Field label="Warn about expiry (days before)" error={errs.expiryWarnDays}>
            <input className="input" type="number" value={f.expiryWarnDays} onChange={set('expiryWarnDays')} />
          </Field>
        </div>
        <SwitchRow
          label="Allow credit (hutang)"
          hint="Customers with a credit limit can pay later at the POS"
          checked={f.creditEnabled !== false}
          onChange={(v) => setF({ ...f, creditEnabled: v })}
        />
        <div className="grid2" style={{ marginTop: 12 }}>
          <Field
            label="Discounts above this % need a manager"
            error={errs.discountPinPct}
            hint="Also any 100 % discount and any discount above the approval amount"
          >
            <input
              className="input"
              type="number"
              min="0"
              max="100"
              step="1"
              aria-label="Discount approval percent"
              value={f.discountPinPct ?? 20}
              onChange={set('discountPinPct')}
            />
          </Field>
          <Field
            label={`Manager approval above (${f.currency})`}
            error={errs.bigMoneyLimit}
            hint="Top ups, payments, credit adjustments and pay outs above this need a manager or owner PIN"
          >
            <input
              className="input"
              type="number"
              min="50"
              step="50"
              aria-label="Manager approval limit"
              value={f.bigMoneyLimit ?? 500}
              onChange={set('bigMoneyLimit')}
            />
          </Field>
        </div>
        <div className="grid2" style={{ marginTop: 12 }}>
          <Field
            label={`Usual starting cash (${f.currency})`}
            error={errs.floatCash}
            hint="The cash left in the drawer for the next shift (the owner takes the rest). A new shift opens with this already typed, and starting with this or with 0 never needs a manager"
          >
            <input
              className="input"
              type="number"
              min="0"
              step="0.05"
              aria-label="Usual starting cash"
              value={f.floatCash ?? 50}
              onChange={set('floatCash')}
            />
          </Field>
        </div>
        {Object.keys(errs).length > 0 && (
          <div className="why" style={{ marginBottom: 8 }}>
            Not saved — fix the fields marked in red
          </div>
        )}
        <button className="btn primary" onClick={save}>
          SAVE SETTINGS
        </button>
      </div>
    )
  )
}

// (part of SettingsPage)
export function FeatureSettings({ tab, f, live, setF, base, setDb }) {
  return (
    tab === 'shop' && (
      <div className="card card-pad">
        <h4>Features</h4>
        <SwitchRow
          label="Open tickets"
          hint="Save orders and finish them later"
          checked={f.openTicketsEnabled}
          onChange={(v) => live('openTicketsEnabled', v)}
        />
        <SwitchRow
          label="Cash only with an open shift"
          hint="Cash sales, top ups, refunds and vouchers paid in cash need an open shift in that shop — for everyone, the owner too. Card, QR and e-wallet still work."
          checked={f.cashNeedsShift !== false}
          onChange={(v) => live('cashNeedsShift', v)}
        />
        <SwitchRow
          label="Camera barcode scanning"
          hint="Shows a camera button next to every barcode box in the app (item form, POS search, price check, transfers, labels). The browser asks to use the camera the first time."
          checked={f.cameraScan !== false}
          onChange={(v) => live('cameraScan', v)}
        />
        {f.cameraScan !== false && (
          <div style={{ padding: '4px 0 10px' }}>
            <button
              type="button"
              className="btn sm"
              onClick={async () => {
                const c = await askScan()
                if (c) toast('Camera works — read: ' + c)
              }}
            >
              Test the camera
            </button>
          </div>
        )}
        <SwitchRow
          label="Blind cash count"
          hint="Cashiers count the drawer at closing without seeing the expected amount (managers still see it)"
          checked={f.blindCount !== false}
          onChange={(v) => live('blindCount', v)}
        />
        <SwitchRow
          label="Staff need an open shift to use the POS"
          hint="Cashiers and managers see “Open the shift” until a shift is open in their shop. The owner can always sell."
          checked={f.requireShift !== false}
          onChange={(v) => live('requireShift', v)}
        />
        <SwitchRow
          label="Time clock"
          hint="Staff clock in and out with their PIN on the POS; hours show in Timecards"
          checked={f.timeClockEnabled}
          onChange={(v) => live('timeClockEnabled', v)}
        />
        <Field
          label="Selling more than the shop has in stock"
          hint="Stock below zero always shows in Stock & valuation → Below zero, so the owner can count it"
        >
          <div
            className="seg"
            role="radiogroup"
            aria-label="Selling below zero"
            style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}
          >
            {[
              ['warn', 'Warn the cashier'],
              ['pin', 'Manager PIN'],
              ['block', 'Not allowed'],
            ].map(([k, l]) => (
              <button
                key={k}
                role="radio"
                aria-checked={negMode(f) === k}
                className={negMode(f) === k ? 'on' : ''}
                onClick={() => {
                  setF({ ...f, negStockMode: k, blockNegativeStock: k === 'block' })
                  base.current = { ...base.current, negStockMode: k, blockNegativeStock: k === 'block' }
                  setDb((d) => {
                    d.settings.negStockMode = k
                    d.settings.blockNegativeStock = k === 'block'
                    return d
                  })
                }}
              >
                {l}
              </button>
            ))}
          </div>
        </Field>
        <SwitchRow
          label="Names in CAPITAL letters"
          hint="Item, category and discount names are saved in capitals however they are typed"
          checked={f.upperNames !== false}
          onChange={(v) => live('upperNames', v)}
        />
        <SwitchRow
          label="Show customer name on receipt"
          checked={f.receiptShowCustomer !== false}
          onChange={(v) => live('receiptShowCustomer', v)}
        />
        <SwitchRow
          label="Show item comments on receipt"
          checked={f.receiptShowComments !== false}
          onChange={(v) => live('receiptShowComments', v)}
        />
        <SwitchRow label="Dark mode" checked={f.darkMode} onChange={(v) => live('darkMode', v)} />
      </div>
    )
  )
}

// (part of SettingsPage)
export function TaxEditor({ tax, setTax, setDb, taxErr, taxNameErr, taxRateErr, db }) {
  return (
    tax && (
      <Modal
        guard
        title={tax.id ? 'Edit tax' : 'Create tax'}
        onClose={() => setTax(null)}
        footer={
          <>
            {tax.id && (
              <button
                className="btn danger"
                onClick={async () => {
                  if (
                    !(await askConfirm(`Delete tax ${tax.name}? It is taken off every item that has it.`, {
                      ok: 'Delete',
                    }))
                  )
                    return
                  setDb((d) => {
                    d.taxes = d.taxes.filter((t) => t.id !== tax.id)
                    d.items.forEach((i) => {
                      i.taxIds = i.taxIds.filter((x) => x !== tax.id)
                    })
                    return d
                  })
                  setTax(null)
                }}
              >
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <div style={{ flex: 1 }} />
            {taxErr && <span className="why">{taxErr}</span>}
            <button
              className="btn primary"
              disabled={!!taxErr}
              onClick={() => {
                const v = { ...tax, name: tax.name.trim(), rate: r2(Number(tax.rate)), enabled: true, badRate: false }
                const applyAll = v.applyAll
                delete v.applyAll
                setDb((d) => {
                  saveTax(d, v, applyAll)
                  return d
                })
                setTax(null)
                toast('Tax saved')
              }}
            >
              SAVE
            </button>
          </>
        }
      >
        <Field label="Name" error={tax.name && taxNameErr}>
          <input
            autoFocus
            className="input"
            maxLength={NAME_MAX}
            value={tax.name}
            onChange={(e) => setTax({ ...tax, name: e.target.value })}
          />
        </Field>
        <Field label="Rate (%)" error={tax.rate !== '' && taxRateErr}>
          <input
            className="input"
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={tax.rate}
            onChange={(e) => setTax({ ...tax, rate: e.target.value })}
          />
        </Field>
        <Field label="Type">
          <div className="seg" style={{ alignSelf: 'flex-start' }}>
            <button className={!tax.inclusive ? 'on' : ''} onClick={() => setTax({ ...tax, inclusive: false })}>
              Added to price
            </button>
            <button className={tax.inclusive ? 'on' : ''} onClick={() => setTax({ ...tax, inclusive: true })}>
              Included in price
            </button>
          </div>
        </Field>
        <Field label="Add this tax to items" hint="You can also tick taxes on each item in the item editor">
          <select
            className="input"
            aria-label="Add this tax to"
            value={tax.applyAll || ''}
            onChange={(e) => setTax({ ...tax, applyAll: e.target.value })}
          >
            <option value="">Not now</option>
            <option value="all">All existing items</option>
            {db.categories.map((c) => (
              <option key={c.id} value={c.id}>
                Items in {c.name}
              </option>
            ))}
          </select>
        </Field>
      </Modal>
    )
  )
}
