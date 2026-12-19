import { createContext, useContext } from 'react'
import { Store } from 'lucide-react'
import { readText, writeText } from './device'
import { ALL } from './shops'

// The shop this screen works on. POS: the device's shop. Back Office: chosen shop or "all".
export const StoreCtx = createContext({ storeId: null, setStoreId: () => {} })
export const useStore = () => useContext(StoreCtx)

const KEY = (app) => 'sinimart-' + app + '-store'
export const loadDeviceStore = (app) => readText(KEY(app))
export const saveDeviceStore = (app, id) => writeText(KEY(app), id)

export function StorePicker({ db, stores, onPick, title = 'Which shop is this device in?', footer }) {
  return (
    <div className="login">
      <div className="login-card" style={{ width: 380 }}>
        <Store size={40} color="var(--brand)" />
        <h2 style={{ margin: '8px 0 4px' }}>{title}</h2>
        <div className="muted small" style={{ marginBottom: 16 }}>
          Sales, stock and shifts on this device will be recorded for this shop.
        </div>
        {stores.map((s) => (
          <button
            key={s.id}
            className="btn block"
            style={{ marginBottom: 10, padding: 16, fontSize: 16 }}
            onClick={() => onPick(s.id)}
          >
            {s.name}
          </button>
        ))}
        {!stores.length && <div className="muted">You are not assigned to any shop. Ask the owner.</div>}
        {footer}
        <div className="muted small">{db.settings.storeName}</div>
      </div>
    </div>
  )
}

// Back Office shop switcher (topbar)
export function StoreSwitch({ db, value, onChange, allowAll = true }) {
  return (
    <select className="store-switch" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Shop">
      {allowAll && <option value={ALL}>All shops</option>}
      {db.stores.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
        </option>
      ))}
    </select>
  )
}

// For actions that need one specific shop while "All shops" is selected
export function RequireStore({ db, children, label = 'this' }) {
  const { storeId, setStoreId } = useStore()
  if (storeId && storeId !== ALL) return children
  return (
    <div className="card card-pad" style={{ maxWidth: 520 }}>
      <b>Choose a shop for {label}</b>
      <div className="muted small" style={{ margin: '4px 0 12px' }}>
        This works on one shop at a time.
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {db.stores.map((s) => (
          <button key={s.id} className="btn" onClick={() => setStoreId(s.id)}>
            {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}
