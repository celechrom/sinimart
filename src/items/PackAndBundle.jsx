// Item editor: pack sizes sold from the same stock, and the items inside a bundle or hamper.
import { Field, rowButton } from '../core/ui'
import { money, uid } from '../core/format'
import { availOf } from '../stock/onTickets'
import { Trash2, Plus } from 'lucide-react'
import { findCode, searchItems } from './catalog'
import { bundleCost } from '../stock/stockRules'
import { nameCase } from '../core/valid'
import { ScanButton } from '../devices/Scanner'

// (part of ItemModal)
export function BundleItems({ bundleOn, showCost, db, id, f, setF, bq, setBq }) {
  return (
    bundleOn && (
      <Field label="Items inside this bundle / hamper">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Qty</th>
              {showCost && <th className="num">Cost</th>}
              {db.stores.map((x) => (
                <th key={x.id} className="num hide-sm" title={x.name}>
                  Stock {x.name.replace(/^sini mart /i, '')}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {f.bundle.map((c, k) => {
              const ci = db.items.find((i) => i.id === c.itemId)
              return (
                <tr key={c.itemId}>
                  <td>{ci?.name || '?'}</td>
                  <td className="num">
                    <input
                      aria-label="Quantity in the bundle"
                      className="input rv-n"
                      type="number"
                      min="1"
                      step="any"
                      value={c.qty}
                      onChange={(e) =>
                        setF({
                          ...f,
                          bundle: f.bundle.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)),
                        })
                      }
                    />
                  </td>
                  {showCost && <td className="num">{money((ci?.cost || 0) * (Number(c.qty) || 0), db.settings)}</td>}
                  {db.stores.map((x) => (
                    <td key={x.id} className="num hide-sm">
                      {ci ? availOf(db, ci, x.id) : '—'}
                      {ci?.sharedStock && <div className="muted small">shared</div>}
                    </td>
                  ))}
                  <td>
                    <button
                      className="iconbtn"
                      aria-label="Remove"
                      onClick={() => setF({ ...f, bundle: f.bundle.filter((_, j) => j !== k) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              )
            })}
            {!f.bundle.length && (
              <tr>
                <td colSpan={8} className="muted">
                  Add the items that go inside
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <div style={{ position: 'relative', marginTop: 8 }}>
          <input
            className="input"
            aria-label="Add an item"
            placeholder="Add item — search or scan barcode"
            value={bq}
            onChange={(e) => setBq(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const hit = findCode(
                  db.items.filter((i) => !i.hasVariants && !i.bundle?.length),
                  bq,
                )
                if (hit) {
                  setF({
                    ...f,
                    bundle: [
                      ...f.bundle.filter((c) => c.itemId !== hit.item.id),
                      { itemId: hit.item.id, qty: hit.unit?.qty || 1 },
                    ],
                  })
                  setBq('')
                }
              }
            }}
          />
          {bq && (
            <div
              className="card"
              style={{ position: 'absolute', left: 0, right: 0, top: 46, zIndex: 5, padding: '4px 0' }}
            >
              {searchItems(
                db.items.filter((i) => !i.hasVariants && !i.bundle?.length && i.id !== id),
                bq,
                8,
              ).map((i) => (
                <div
                  key={i.id}
                  className="list-item"
                  style={{ padding: '10px 12px' }}
                  {...rowButton(() => {
                    setF({
                      ...f,
                      bundle: [...f.bundle.filter((c) => c.itemId !== i.id), { itemId: i.id, qty: 1 }],
                    })
                    setBq('')
                  })}
                >
                  <span className="grow">{i.name}</span>
                  <span className="muted small">{money(i.price, db.settings)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        {showCost && (
          <div className="muted small" style={{ marginTop: 6 }}>
            Cost of the bundle: <b>{money(bundleCost(db, f), db.settings)}</b> · items bought separately:{' '}
            {money(
              f.bundle.reduce(
                (a, c) => a + (db.items.find((i) => i.id === c.itemId)?.price || 0) * (Number(c.qty) || 0),
                0,
              ),
              db.settings,
            )}
          </div>
        )}
      </Field>
    )
  )
}

// (part of ItemModal)
export function PackSizes({ f, setF, db, showCost, errs, packWarn, genBarcode }) {
  return (
    <Field label="Pack sizes (sold from the same stock)">
      <div className="row" style={{ marginBottom: 8 }}>
        <span className="small muted">Stock counted in</span>
        <input
          aria-label="Stock counted in"
          className="input caps"
          style={{ width: 100 }}
          value={f.unitName}
          onChange={(e) => setF({ ...f, unitName: nameCase(db, e.target.value) || 'PCS' })}
        />
        <span className="small muted">— stock is counted in this unit</span>
      </div>
      {f.units.length > 0 && (
        <table className="tbl">
          <thead>
            <tr>
              <th>Unit</th>
              <th className="num">{f.unitName} inside</th>
              <th className="num">Selling price</th>
              {showCost && <th className="num">Purchase cost</th>}
              <th>Barcode</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {f.units.map((u, k) => {
              const up = (p) => setF({ ...f, units: f.units.map((x, j) => (j === k ? { ...x, ...p } : x)) })
              const each = Number(u.price) / (Number(u.qty) || 1)
              return (
                <tr key={u.id}>
                  <td>
                    <input
                      aria-label="Pack name"
                      className="input caps"
                      style={{ width: 100 }}
                      value={u.name}
                      onChange={(e) => up({ name: nameCase(db, e.target.value) })}
                    />
                  </td>
                  <td className="num">
                    <input
                      className="input rv-n"
                      type="number"
                      min="2"
                      step={f.soldBy === 'weight' ? 'any' : 1}
                      aria-label={(u.name || 'Pack') + ' inside'}
                      aria-invalid={!!errs.packs[k]}
                      value={u.qty}
                      onChange={(e) => up({ qty: e.target.value })}
                    />
                    {errs.packs[k] && <div className="field-err">{errs.packs[k]}</div>}
                    {!errs.packs[k] && packWarn[k] && (
                      <div className="small" style={{ color: 'var(--warn)' }}>
                        {packWarn[k]}
                      </div>
                    )}
                  </td>
                  <td className="num">
                    <input
                      className="input rv-n"
                      style={{ width: 96 }}
                      type="number"
                      step="0.01"
                      placeholder="not sold"
                      value={u.price ?? ''}
                      onChange={(e) => up({ price: e.target.value })}
                    />
                    {u.price !== '' && u.price != null && f.price ? (
                      <div className="small muted">
                        {each.toFixed(2)}/{f.unitName} · {Math.round((1 - each / f.price) * 100)}% off
                      </div>
                    ) : null}
                  </td>
                  {showCost && (
                    <td className="num">
                      <input
                        className="input rv-n"
                        style={{ width: 96 }}
                        type="number"
                        step="0.01"
                        placeholder={f.cost ? (f.cost * (Number(u.qty) || 1)).toFixed(2) : ''}
                        value={u.cost ?? ''}
                        onChange={(e) => up({ cost: e.target.value })}
                      />
                    </td>
                  )}
                  <td>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        aria-label="Pack barcode"
                        className="input"
                        style={{ width: 140 }}
                        value={u.barcode || ''}
                        onChange={(e) => up({ barcode: e.target.value })}
                      />
                      <ScanButton onCode={(c) => up({ barcode: c })} />
                      <button className="btn sm" title="Generate" onClick={() => up({ barcode: genBarcode() })}>
                        #
                      </button>
                    </div>
                  </td>
                  <td>
                    <button
                      className="iconbtn"
                      aria-label="Remove"
                      onClick={() => setF({ ...f, units: f.units.filter((_, j) => j !== k) })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {[
          ['CARTON', 24],
          ['CARTON', 12],
          ['PACK', 6],
          ['DOZEN', 12],
          ['BOX', 10],
        ].map(([n, q]) => (
          <button
            key={n + q}
            className="btn sm"
            onClick={() =>
              setF({
                ...f,
                units: [...f.units, { id: uid('u_'), name: n, qty: q, price: '', cost: '', barcode: '' }],
              })
            }
          >
            <Plus size={12} />
            {n} {q}
          </button>
        ))}
        <button
          className="btn sm"
          onClick={() =>
            setF({
              ...f,
              units: [...f.units, { id: uid('u_'), name: '', qty: 2, price: '', cost: '', barcode: '' }],
            })
          }
        >
          <Plus size={12} />
          Other
        </button>
      </div>
      <div className="muted small">{`Scanning a carton's barcode at the POS sells the whole carton; stock goes down by the ${f.unitName} inside. Purchase orders and invoices can use cartons too.`}</div>
    </Field>
  )
}
