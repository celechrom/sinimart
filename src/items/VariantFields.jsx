// Item editor: the variants of an item (options, the table of variants, one stock shared by them).
import { Field, SwitchRow } from '../core/ui'
import { nameCase } from '../core/valid'
import { Trash2, Plus } from 'lucide-react'
import { r2 } from '../core/format'
import { ScanButton } from '../devices/Scanner'

// (part of ItemModal)
export function VariantFields({
  f,
  set,
  opts,
  setOpt,
  db,
  setOpts,
  syncVariants,
  setF,
  vars,
  errs,
  combinedStock,
  showCost,
  setVars,
  genBarcode,
}) {
  return (
    <>
      <div className="grid2" style={{ marginTop: 14 }}>
        {f.trackStock && (
          <Field label="Low stock alert at (each variant)">
            <input className="input" type="number" step="any" value={f.lowStock} onChange={set('lowStock')} />
          </Field>
        )}
      </div>
      <Field label="Options (e.g. SIZE: 250ML, 500ML · FLAVOUR: ORIGINAL, CHOCOLATE)">
        {opts.map((o, k) => (
          <div key={k} className="row" style={{ marginBottom: 8 }}>
            <input
              className="input caps"
              style={{ width: 150 }}
              placeholder="Option"
              value={o.name}
              onChange={(e) => setOpt(k, { name: nameCase(db, e.target.value) })}
            />
            <input
              className="input grow caps"
              placeholder="Values, separated by commas"
              defaultValue={o.values.join(', ')}
              onBlur={(e) =>
                setOpt(k, {
                  values: [
                    ...new Set(
                      e.target.value
                        .split(',')
                        .map((x) => nameCase(db, x.trim()))
                        .filter(Boolean),
                    ),
                  ],
                })
              }
            />
            {opts.length > 1 && (
              <button
                className="iconbtn"
                aria-label="Remove"
                onClick={() => {
                  const o2 = opts.filter((_, j) => j !== k)
                  setOpts(o2)
                  syncVariants(o2)
                }}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        ))}
        {opts.length < 3 && (
          <button className="btn sm" onClick={() => setOpts([...opts, { name: '', values: [] }])}>
            <Plus size={14} />
            Add option
          </button>
        )}
      </Field>
      {f.trackStock && (
        <SwitchRow
          label="All variants share one stock"
          hint="One stock sold at different prices. Selling any variant takes it off the same number."
          checked={!!f.sharedVariants}
          onChange={(v) =>
            setF({
              ...f,
              sharedVariants: v,
              sharedStock: v ? f.sharedStock : false,
              // the numbers typed for the variants carry over as the one stock
              stockBy: v
                ? Object.fromEntries(
                    db.stores.map((x) => [x.id, r2(vars.reduce((a, y) => a + (Number(y.stockBy?.[x.id]) || 0), 0))]),
                  )
                : {},
            })
          }
        />
      )}
      {f.trackStock && f.sharedVariants && (
        <>
          {!f.sharedStock && (
            <Field label="Stock, all variants together">
              <div className="row" style={{ flexWrap: 'wrap' }}>
                {db.stores.map((x) => (
                  <label key={x.id} className="row small" style={{ gap: 6 }}>
                    {x.name.replace(/^sini mart /i, '')}
                    <input
                      className="input rv-n"
                      style={{ width: 90 }}
                      type="number"
                      step="any"
                      aria-label={'In stock at ' + x.name}
                      aria-invalid={!!errs.shopStock[x.id]}
                      value={f.stockBy[x.id] ?? 0}
                      onChange={(e) => setF({ ...f, stockBy: { ...f.stockBy, [x.id]: e.target.value } })}
                    />
                  </label>
                ))}
              </div>
              {Object.values(errs.shopStock).find(Boolean) && (
                <div className="field-err">{Object.values(errs.shopStock).find(Boolean)}</div>
              )}
            </Field>
          )}
          {db.stores.length > 1 && combinedStock}
        </>
      )}
      <div className="tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Variant</th>
              <th className="num">Price</th>
              {showCost && <th className="num">Cost</th>}
              <th>SKU</th>
              <th>Barcode</th>
              {f.trackStock &&
                !f.sharedVariants &&
                db.stores.map((x) => (
                  <th key={x.id} className="num" title={x.name}>
                    Stock {x.name.replace(/^sini mart /i, '')}
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {vars.map((v, k) => {
              const up = (p) => setVars(vars.map((x, j) => (j === k ? { ...x, ...p } : x)))
              return (
                <tr key={v.id}>
                  <td>
                    <b style={{ fontWeight: 600 }}>{v.variantName}</b>
                  </td>
                  <td className="num">
                    <input
                      aria-label="Price of this variant"
                      className="input rv-n"
                      type="number"
                      step="0.01"
                      value={v.price ?? ''}
                      onChange={(e) => up({ price: e.target.value })}
                    />
                  </td>
                  {showCost && (
                    <td className="num">
                      <input
                        aria-label="Cost of this variant"
                        className="input rv-n"
                        type="number"
                        step="0.01"
                        value={v.cost ?? ''}
                        onChange={(e) => up({ cost: e.target.value })}
                      />
                    </td>
                  )}
                  <td>
                    <input
                      className="input"
                      style={{ width: 100 }}
                      value={v.sku || ''}
                      placeholder="Auto"
                      onChange={(e) => up({ sku: e.target.value })}
                    />
                  </td>
                  <td>
                    <div className="row" style={{ gap: 4 }}>
                      <input
                        aria-label="Barcode of this variant"
                        className="input"
                        style={{ width: 140 }}
                        value={v.barcode || ''}
                        onChange={(e) => up({ barcode: e.target.value })}
                      />
                      <ScanButton onCode={(c) => up({ barcode: c })} />
                      <button className="btn sm" title="Generate" onClick={() => up({ barcode: genBarcode() })}>
                        #
                      </button>
                    </div>
                  </td>
                  {f.trackStock &&
                    !f.sharedVariants &&
                    db.stores.map((x) => (
                      <td key={x.id} className="num">
                        <input
                          aria-label={'Stock at ' + x.name}
                          className="input rv-n"
                          type="number"
                          step="any"
                          value={v.stockBy?.[x.id] ?? 0}
                          onChange={(e) => up({ stockBy: { ...v.stockBy, [x.id]: e.target.value } })}
                        />
                      </td>
                    ))}
                </tr>
              )
            })}
            {!vars.length && (
              <tr>
                <td colSpan={9} className="muted">
                  Type option values above to create variants
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
