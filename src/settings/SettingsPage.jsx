// Back Office → Settings.
import { useState, useEffect, useRef } from 'react'
import { Download, Plus, Upload, Trash2, Check } from 'lucide-react'
import { logAudit } from '../core/audit'
import { migrate } from '../core/data'
import { phoneOk, phoneMsg, downloadFile, r2, uid } from '../core/format'
import { roleOf } from '../core/model'
import { toast, Modal, Field, askConfirm, SwitchRow, rowButton } from '../core/ui'
import { TICKET_NAME_MAX, clip, RESERVED_PAY, sameName, NAME_MAX } from '../core/valid'
import { DeviceSettings } from '../devices/Devices'
import { askScan } from '../devices/Scanner'
import { payKind, KINDS } from '../money/payKinds'
import { CloudSync } from './Cloud'
import { DuitNowCard, PosOptionsCard, PriceLevelsCard, AlertsCard } from './Setup'
import { askManagerPin } from '../staff/ManagerPin'

const RECEIPT_LINE_MAX = 120

// Shop-wide settings: what may be saved
const dedupe = (list) => {
  const seen = new Set()
  return (list || [])
    .map((x) => String(x).trim())
    .filter((x) => {
      const k = x.toLowerCase()
      if (!x || seen.has(k)) return false
      seen.add(k)
      return true
    })
}
export const negMode = (st) => st.negStockMode || (st.blockNegativeStock ? 'block' : 'warn')
export function settingsErrors(f) {
  const e = {},
    num = (v) => (v === '' || v == null ? NaN : Number(v))
  if (!String(f.storeName || '').trim()) e.storeName = 'Type the business name'
  if (!String(f.currency || '').trim()) e.currency = 'Type the currency, e.g. RM'
  else if (String(f.currency).trim().length > 4) e.currency = 'At most 4 letters, e.g. RM'
  if (f.phone && !phoneOk(f.phone)) e.phone = phoneMsg(f.phone)
  if (String(f.receiptHeader || '').length > RECEIPT_LINE_MAX)
    e.receiptHeader = `At most ${RECEIPT_LINE_MAX} letters (now ${String(f.receiptHeader).length})`
  if (String(f.receiptFooter || '').length > RECEIPT_LINE_MAX)
    e.receiptFooter = `At most ${RECEIPT_LINE_MAX} letters (now ${String(f.receiptFooter).length})`
  const longT = dedupe(f.predefinedTickets).find((x) => x.length > TICKET_NAME_MAX)
  if (longT) e.predefinedTickets = `"${clip(longT, 20)}" is too long — at most ${TICKET_NAME_MAX} letters`
  const pt = dedupe(f.paymentTypes)
  const longP = pt.find((x) => x.length > 20),
    resv = pt.find((x) => RESERVED_PAY.test(x))
  if (longP) e.paymentTypes = `"${clip(longP, 20)}" is too long — at most 20 letters each`
  else if (resv)
    e.paymentTypes = `"${resv}" is built in — the POS shows it by itself (credit for customers with a limit, gift vouchers once you sell them). Remove it here.`
  else if (!pt.some((t) => payKind(f, t) === 'cash')) e.paymentTypes = 'At least one payment type must be cash'
  else if (pt.length !== (f.paymentTypes || []).length)
    e.paymentTypes =
      'Each payment type only once (' +
      (f.paymentTypes || [])
        .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) !== i)
        .join(', ') +
      ' is twice)'
  const lp = num(f.loyaltyPercent)
  if (!(lp >= 0 && lp <= 20)) e.loyaltyPercent = 'Between 0 and 20 %'
  const pv = num(f.pointValue)
  if (!(pv >= 0.01 && pv <= 1)) e.pointValue = `From ${f.currency || 'RM'} 0.01 to 1.00`
  else if (Math.abs(pv * 100 - Math.round(pv * 100)) > 1e-6) e.pointValue = 'Whole sen, e.g. 0.01'
  const dp = num(f.discountPinPct ?? 20)
  if (!(dp >= 0 && dp <= 100 && Number.isInteger(dp))) e.discountPinPct = 'Whole %, 0 to 100'
  const bl = num(f.bigMoneyLimit ?? 500)
  if (!(bl >= 50 && bl <= 100000)) e.bigMoneyLimit = 'From 50 to 100,000'
  const fc = num(f.floatCash ?? 50)
  if (!(fc >= 0 && fc <= 10000)) e.floatCash = 'From 0 to 10,000'
  const tm = num(f.targetMargin)
  if (!(tm >= 0 && tm < 90)) e.targetMargin = 'Between 0 and 89'
  const ex = num(f.expiryWarnDays)
  if (!(ex >= 1 && ex <= 365 && Number.isInteger(ex))) e.expiryWarnDays = 'Whole days, 1 to 365'
  return e
}
export const cleanSettings = (f) => ({
  storeName: String(f.storeName).trim(),
  currency: String(f.currency).trim(),
  paymentTypes: dedupe(f.paymentTypes),
  paymentKinds: Object.fromEntries(dedupe(f.paymentTypes).map((t) => [t, payKind(f, t)])),
  predefinedTickets: dedupe(f.predefinedTickets),
  cashRounding: Number(f.cashRounding) || 0,
  loyaltyPercent: Number(f.loyaltyPercent),
  pointValue: Number(f.pointValue),
  targetMargin: Number(f.targetMargin),
  expiryWarnDays: Number(f.expiryWarnDays),
  receiptHeader: String(f.receiptHeader || '').trim(),
  receiptFooter: String(f.receiptFooter || '').trim(),
  phone: String(f.phone || '').trim(),
  companyName: String(f.companyName || '').trim(),
  ssmNo: String(f.ssmNo || '').trim(),
  ...(f.bigMoneyLimit != null ? { bigMoneyLimit: Number(f.bigMoneyLimit) } : {}),
  ...(f.discountPinPct != null ? { discountPinPct: Number(f.discountPinPct) } : {}),
  ...(f.floatCash != null && f.floatCash !== '' ? { floatCash: Number(f.floatCash) } : {}),
})
const SET_TABS = [
  ['shop', 'Shop rules'],
  ['pos', 'Payments & POS'],
  ['alerts', 'Owner alerts'],
  ['device', 'This device'],
  ['cloud', 'Cloud & data'],
]
// wiping sales is the owner's call only, needs a backup first, the owner PIN and the shop name typed out.
// Receipt numbers keep counting up (never start again at 1), and the wipe is written in the audit log.
function DangerZone({ db, setDb, user }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [backed, setBacked] = useState(false)
  const owner = !!user && roleOf(db, user).fixed
  const openShifts = db.shifts.filter((x) => !x.closedAt).length
  const parked = (db.openTickets || []).length
  const why = !owner
    ? 'Only the owner can do this'
    : openShifts
      ? `Close ${openShifts} open shift${openShifts === 1 ? '' : 's'} first`
      : parked
        ? `${parked} parked ticket${parked === 1 ? ' is' : 's are'} still waiting — finish or delete ${parked === 1 ? 'it' : 'them'} first`
        : ''
  const name = db.settings.storeName || 'Sini Mart'
  const sales = db.receipts.filter((r) => r.type !== 'refund').length
  const backup = () => {
    downloadFile(
      `sinimart-backup-before-clear-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(db),
      'application/json',
    )
    setBacked(true)
  }
  const go = async () => {
    const ok = await askManagerPin({
      db,
      title: 'Owner PIN',
      why: 'Clearing all sales data needs the owner.',
      need: (e) => roleOf(db, e).fixed,
    })
    if (!ok) return
    setDb((d) => {
      const n = d.receipts.length
      d.receipts = []
      d.shifts = []
      d.stockMoves = []
      d.openTickets = []
      d.ticketHistory = []
      d.customers.forEach((c) => {
        c.visits = 0
        c.spent = 0
      })
      logAudit(d, {
        type: 'clear_sales',
        employeeId: ok.id,
        detail: `${n} receipts, all shifts and stock history removed (backup downloaded first)`,
        amount: 0,
      })
      return d
    })
    setOpen(false)
    setTyped('')
    setBacked(false)
    toast('Sales data cleared — receipt numbers carry on from #' + String(db.settings.nextReceiptNo).padStart(5, '0'))
  }
  const ready = backed && typed.trim().toLowerCase() === name.trim().toLowerCase()
  return (
    <div className="card card-pad danger-zone" style={{ marginTop: 14 }}>
      <h4 style={{ color: 'var(--danger)' }}>Danger zone</h4>
      <div className="muted small" style={{ marginBottom: 10 }}>
        Clearing sales removes every receipt, shift and stock history on all shops. Items, stock levels and customers
        stay. This can't be undone except by restoring a backup.
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn danger" disabled={!!why} onClick={() => setOpen(true)}>
          Clear sales data…
        </button>
        {why && <span className="why">{why}</span>}
      </div>
      {open && (
        <Modal
          title="Clear all sales data?"
          onClose={() => setOpen(false)}
          footer={
            <>
              {!ready && (
                <span className="why">{!backed ? 'Download the backup first' : `Type ${name} to confirm`}</span>
              )}
              <button className="btn danger" disabled={!ready} onClick={go}>
                CLEAR SALES DATA
              </button>
            </>
          }
        >
          <div className="rv-warn red">
            {sales} sale{sales === 1 ? '' : 's'}, {db.shifts.length} shift{db.shifts.length === 1 ? '' : 's'} and{' '}
            {db.stockMoves.length} stock movement{db.stockMoves.length === 1 ? '' : 's'} will be deleted on every shop.
          </div>
          <Field label="1. Download a backup first">
            <div className="row">
              <button className="btn" onClick={backup}>
                <Download size={16} />
                {backed ? (
                  <>
                    Backup downloaded <Check size={14} aria-hidden="true" />
                  </>
                ) : (
                  'Download backup'
                )}
              </button>
            </div>
          </Field>
          <Field label={`2. Type the shop name: ${name}`}>
            <input
              className="input"
              aria-label="Shop name to confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={name}
            />
          </Field>
          <div className="muted small">
            3. The owner enters the PIN. Receipt numbers carry on — they never start again at 1.
          </div>
        </Modal>
      )}
    </div>
  )
}
// counters and flags that only the app itself moves — a settings form never writes them
const SETTINGS_NEVER_FROM_FORM = ['nextReceiptNo', 'demo', 'liveSince', 'shiftRuleV2', 'lockDefault5']
export function SettingsPage({ db, setDb, cloud, user }) {
  const [tab, setTab] = useState(() => {
    try {
      return sessionStorage.getItem('sinimart-set-tab') || 'shop'
    } catch {
      return 'shop'
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem('sinimart-set-tab', tab)
    } catch {
      /* */
    }
  }, [tab])

  const s = db.settings
  const [f, setF0] = useState(s)
  // remember what the form started from, so saving writes only the fields that were changed here
  const base = useRef(s)
  const setF = (v, fresh) => {
    if (fresh) base.current = v
    setF0(v)
  }
  // the shop settings that arrive from the cloud after this page was opened show up here, as long as nothing was typed yet
  useEffect(() => {
    if (JSON.stringify(f) === JSON.stringify(base.current) && JSON.stringify(s) !== JSON.stringify(f)) setF(s, true)
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  const [tax, setTax] = useState(null)
  const fileRef = useRef()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const [errs, setErrs] = useState({})
  const save = () => {
    const e = settingsErrors(f)
    setErrs(e)
    if (Object.keys(e).length) {
      toast('Not saved — fix the fields marked in red')
      return
    }
    const clean = { ...f, ...cleanSettings(f) }
    const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null)
    const changed = Object.keys(clean).filter(
      (k) => !SETTINGS_NEVER_FROM_FORM.includes(k) && !same(clean[k], base.current[k]),
    )
    if (!changed.length) {
      toast('Nothing to save — no changes')
      return
    }
    // someone else (another device or tab) changed the same field after this page was opened
    const clash = changed.filter((k) => !same(db.settings[k], base.current[k]))
    const go = () => {
      setDb((d) => {
        for (const k of changed) d.settings[k] = clean[k]
        return d
      })
      base.current = { ...base.current, ...Object.fromEntries(changed.map((k) => [k, clean[k]])) }
      toast(`Settings saved (${changed.length} change${changed.length === 1 ? '' : 's'})`)
    }
    if (clash.length) {
      askConfirm(
        <>
          <b>This page is out of date</b>
          <p>
            {clash.length} field{clash.length === 1 ? ' was' : 's were'} changed somewhere else after you opened it.
            Save your version anyway?
          </p>
        </>,
        { ok: 'SAVE MINE' },
      ).then((ok) => ok && go())
      return
    }
    go()
  }
  // a tax needs a name nobody else uses and a rate from 0 to 100 %
  const taxNameErr =
    tax &&
    (!tax.name.trim()
      ? 'Type the name, e.g. SST'
      : db.taxes.some((t) => t.id !== tax.id && sameName(t.name, tax.name))
        ? `There is already a tax called ${tax.name.trim()}`
        : '')
  const taxRateErr =
    tax &&
    (tax.rate === '' || !isFinite(Number(tax.rate))
      ? 'Type the rate'
      : Number(tax.rate) < 0 || Number(tax.rate) > 100
        ? 'From 0 to 100 %'
        : '')
  const taxErr = tax ? taxNameErr || taxRateErr : ''
  const live = (k, v) => {
    setF({ ...f, [k]: v })
    base.current = { ...base.current, [k]: v }
    setDb((d) => {
      d.settings[k] = v
      return d
    })
  }
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="seg settings-tabs" role="tablist" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        {SET_TABS.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'on' : ''}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === 'cloud' && cloud && (
        <div className="card card-pad">
          <h4>Cloud sync — all shops & devices</h4>
          <CloudSync db={db} cloud={cloud} app="bo" />
        </div>
      )}
      {tab === 'shop' && (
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
      )}

      {tab === 'device' && (
        <div className="card card-pad">
          <DeviceSettings db={db} />
        </div>
      )}
      {tab === 'pos' && (
        <>
          <div className="card card-pad">
            <DuitNowCard db={db} setDb={setDb} />
          </div>
          <PosOptionsCard db={db} setDb={setDb} />
          <PriceLevelsCard db={db} setDb={setDb} />
        </>
      )}
      {tab === 'alerts' && <AlertsCard db={db} setDb={setDb} />}

      {tab === 'shop' && (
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
      )}

      {tab === 'shop' && (
        <div className="card card-pad">
          <div className="row" style={{ marginBottom: 8 }}>
            <h4 className="grow" style={{ margin: 0 }}>
              Taxes
            </h4>
            <button
              className="btn sm"
              onClick={() => setTax({ id: null, name: '', rate: '', inclusive: false, enabled: true })}
            >
              <Plus size={14} />
              Add tax
            </button>
          </div>
          {db.taxes.map((t) => (
            <div key={t.id} className="list-item" {...rowButton(() => setTax({ ...t, rate: t.badRate ? '' : t.rate }))}>
              <span className="grow">
                {t.name}
                {t.badRate && (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    Switched off: its rate ({t.rate}%) is not 0–100 %. Open it to set a correct rate, or delete it.
                  </div>
                )}
              </span>
              <span className="muted">
                {t.rate}% · {t.inclusive ? 'included in price' : 'added to price'} ·{' '}
                {db.items.filter((i) => i.taxIds.includes(t.id)).length} items
              </span>
            </div>
          ))}
          {!db.taxes.length && <div className="muted">No taxes</div>}
        </div>
      )}

      {tab === 'cloud' && (
        <div className="card card-pad">
          <h4>Data</h4>
          <div className="muted small" style={{ marginBottom: 12 }}>
            {cloud?.cfg?.orgId
              ? 'Everything is saved in the cloud. A backup file is still handy before big changes.'
              : 'All data is stored in this browser on this device. Back it up regularly — or turn on cloud sync.'}
            {db.settings.demo ? ' This device still has demo data — remove it in Settings → Go live.' : ''}
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={() =>
                downloadFile(
                  `sinimart-backup-${new Date().toISOString().slice(0, 10)}.json`,
                  JSON.stringify(db),
                  'application/json',
                )
              }
            >
              <Download size={16} />
              Backup
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const fl = e.target.files[0]
                if (!fl) return
                try {
                  const d = JSON.parse(await fl.text())
                  if (!d.items || !d.settings) throw 0
                  const md = migrate(d)
                  setDb(() => md)
                  setF(md.settings, true)
                  toast('Backup restored')
                } catch {
                  toast('Not a valid backup file')
                }
                e.target.value = ''
              }}
            />
            <button className="btn" onClick={() => fileRef.current.click()}>
              <Upload size={16} />
              Restore
            </button>
          </div>
        </div>
      )}
      {tab === 'cloud' && <DangerZone db={db} setDb={setDb} user={user} />}

      {tax && (
        <Modal
          title={tax.id ? 'Edit tax' : 'Create tax'}
          onClose={() => setTax(null)}
          footer={
            <>
              {tax.id && (
                <button
                  className="btn danger"
                  onClick={() => {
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
                    let id = v.id
                    if (id)
                      Object.assign(
                        d.taxes.find((t) => t.id === id),
                        v,
                      )
                    else {
                      id = uid('t_')
                      d.taxes.push({ ...v, id })
                    }
                    if (applyAll)
                      d.items.forEach((i) => {
                        if (
                          applyAll !== 'all' &&
                          i.categoryId !== applyAll &&
                          d.items.find((p) => p.id === i.parentId)?.categoryId !== applyAll
                        )
                          return
                        i.taxIds = i.taxIds || []
                        if (!i.taxIds.includes(id)) i.taxIds.push(id)
                      })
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
      )}
    </div>
  )
}
