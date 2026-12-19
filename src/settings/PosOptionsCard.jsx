// Settings → POS options.
import { Field } from '../core/ui'
import { lockMinutes } from '../core/model'

// POS options
export function PosOptionsCard({ db, setDb }) {
  const s = db.settings
  const set = (k, v) =>
    setDb((d) => {
      d.settings[k] = v
      return d
    })
  return (
    <div className="card card-pad">
      <h4>POS options</h4>
      <div className="grid2">
        <Field
          label="Lock the POS and Back Office after no use for"
          hint="A warning shows 30 seconds before. In the Back Office the screen comes back as it was after the PIN."
        >
          <select
            className="input"
            aria-label="Auto-lock"
            value={lockMinutes(s)}
            onChange={(e) => {
              const v = Number(e.target.value)
              set('autoLockMin', v)
              set('autoLockNeverOk', v === 0)
            }}
          >
            {[
              [1, '1 minute'],
              [2, '2 minutes'],
              [5, '5 minutes'],
              [10, '10 minutes'],
              [15, '15 minutes'],
              [30, '30 minutes'],
              [0, 'Never (not recommended)'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Receipt language">
          <select
            className="input"
            aria-label="Receipt language"
            value={s.receiptLang || ''}
            onChange={(e) => set('receiptLang', e.target.value)}
          >
            <option value="">Same as the till's screen language</option>
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
        </Field>
        <Field label={`Returns without a receipt need a manager above (${s.currency})`}>
          <select
            className="input"
            value={s.returnPinAbove ?? 50}
            onChange={(e) => set('returnPinAbove', Number(e.target.value))}
          >
            {[0, 20, 50, 100, 200, 500].map((v) => (
              <option key={v} value={v}>
                {v ? `${s.currency} ${v}` : 'Always'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Gift vouchers valid for">
          <select
            className="input"
            value={s.voucherMonths ?? 12}
            onChange={(e) => set('voucherMonths', Number(e.target.value))}
          >
            {[
              [3, '3 months'],
              [6, '6 months'],
              [12, '12 months'],
              [24, '24 months'],
              [0, 'No expiry'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="muted small">
        The ticket being rung up is kept when the POS locks, so the next person can carry on. Screen language is chosen
        on each POS (Printer & display).
      </div>
    </div>
  )
}
