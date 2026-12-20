// Item editor: the parts of the form (name and photo, prices, per-shop prices, suppliers, price history).
import { Field, toast, Modal } from '../core/ui'
import { X, Plus, ImagePlus } from 'lucide-react'
import { fmtDT, uid } from '../core/format'
import { storeName } from '../core/shops'
import { ScanButton } from '../devices/Scanner'
import { ITEM_NAME_MAX, nameCase, sameName, NAME_MAX } from '../core/valid'
import { pricesBySupplier, buyHistory, recordPurchase } from '../stock/supplierItems'

// (part of ItemModal)
export function OtherSuppliers({ alsoIds, supName, setF, f, supQ, setSupQ, addSupplier, db }) {
  return (
    <Field label="Also bought from (other suppliers)">
      {alsoIds.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
          {alsoIds.map((id) => (
            <span key={id} className="badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {supName(id)}
              <button
                type="button"
                className="iconbtn"
                aria-label={'Remove ' + supName(id)}
                style={{ width: 20, height: 20, minWidth: 0 }}
                onClick={() => setF({ ...f, supplierIds: alsoIds.filter((x) => x !== id) })}
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="row">
        <input
          className="input grow"
          aria-label="Add a supplier"
          list="item-sup-list"
          placeholder="Type a supplier (e.g. Aeon, Lotus, Etika)"
          value={supQ}
          onChange={(e) => setSupQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              addSupplier(supQ)
            }
          }}
        />
        <datalist id="item-sup-list">
          {db.suppliers
            .filter((x) => x.id !== f.supplierId && !alsoIds.includes(x.id))
            .map((x) => (
              <option key={x.id} value={x.name} />
            ))}
        </datalist>
        <button type="button" className="btn" disabled={!supQ.trim()} onClick={() => addSupplier(supQ)}>
          <Plus size={14} />
          ADD SUPPLIER
        </button>
      </div>
    </Field>
  )
}

// (part of ItemModal)
export function PriceHistory({ item, db }) {
  return (
    item.id &&
    (db.priceHistory || []).some((h) => h.itemId === item.id && h.field !== 'buy') && (
      <Field label="Price & cost history">
        <div className="tbl-wrap" style={{ maxHeight: 160 }}>
          <table className="tbl">
            <tbody>
              {db.priceHistory
                .filter((h) => h.itemId === item.id && h.field !== 'buy')
                .slice(-12)
                .reverse()
                .map((h) => (
                  <tr key={h.id}>
                    <td className="small">{fmtDT(h.at)}</td>
                    <td className="small">
                      {h.field === 'price' ? 'Price' : 'Cost'}
                      {h.storeId ? ' · ' + storeName(db, h.storeId) : ''}
                    </td>
                    <td className="num small">
                      {h.old == null ? '—' : Number(h.old).toFixed(2)} →{' '}
                      <b>{h.value == null ? '—' : Number(h.value).toFixed(2)}</b>
                    </td>
                    <td className="small muted">{h.source}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Field>
    )
  )
}

// (part of ItemModal)
export function PriceFields({ db, f, set, errs, showCost, setF, genBarcode }) {
  return (
    <div className="grid2" style={{ marginTop: 14 }}>
      <Field label={`Price (${db.settings.currency}) — empty = ask at sale`}>
        <input
          className="input"
          type="number"
          step="0.01"
          min="0"
          value={f.price ?? ''}
          onChange={set('price')}
          placeholder="Variable"
        />
        {errs.price && <span className="field-err">{errs.price}</span>}
      </Field>
      {showCost && (
        <Field label="Cost" error={errs.cost}>
          <input className="input" type="number" step="0.01" value={f.cost} onChange={set('cost')} />
        </Field>
      )}
      {showCost && (
        <Field label="Cost as % of selling price (optional, e.g. 97.5 for top-up)" error={errs.costPct}>
          <input
            aria-label="Cost as % of selling price"
            className="input"
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={f.costPct ?? ''}
            onChange={set('costPct')}
            placeholder="Empty = use Cost"
          />
        </Field>
      )}
      <Field label="SKU">
        <input className="input" value={f.sku} onChange={set('sku')} placeholder="Automatic when saved" />
      </Field>
      <Field label="Barcode" error={errs.barcode}>
        <div className="row">
          <input
            aria-label="Barcode"
            className="input grow"
            value={f.barcode}
            onChange={set('barcode')}
            inputMode="numeric"
          />
          <ScanButton onCode={(c) => setF((x) => ({ ...x, barcode: c }))} />
          <button className="btn sm" onClick={() => setF({ ...f, barcode: genBarcode() })}>
            Generate
          </button>
        </div>
      </Field>
      <Field label="Other barcodes (same product, other packaging) — separate with commas">
        <div className="row">
          <input
            aria-label="Other barcodes"
            className="input grow"
            value={f.barcodesText}
            onChange={set('barcodesText')}
            placeholder="e.g. 9556001000011, 9300601000011"
          />
          <ScanButton
            onCode={(c) =>
              setF((x) => ({ ...x, barcodesText: [x.barcodesText, c].filter((t) => t && t.trim()).join(', ') }))
            }
          />
        </div>
      </Field>
      {f.trackStock && (
        <Field label="Low stock alert at">
          <input className="input" type="number" step="any" value={f.lowStock} onChange={set('lowStock')} />
        </Field>
      )}
    </div>
  )
}

// (part of ItemModal)
export function ItemMainFields({ f, setF, db, setNewCat, set, setDb, newCat, img, photoRef, pickPhoto }) {
  return (
    <div className="row ie-head" style={{ alignItems: 'flex-start', gap: 18 }}>
      <div className="ie-fields" style={{ flex: 1 }}>
        <div className="grid2">
          <Field label="Name">
            <input
              autoFocus
              className="input caps"
              maxLength={ITEM_NAME_MAX}
              value={f.name}
              onChange={(e) => setF({ ...f, name: nameCase(db, e.target.value) })}
            />
          </Field>
          <Field label="Category">
            <select
              className="input"
              value={f.categoryId || ''}
              onChange={(e) => {
                if (e.target.value === '__new') setNewCat('')
                else set('categoryId')(e)
              }}
            >
              <option value="">No category</option>
              {db.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {setDb && <option value="__new">+ New category…</option>}
            </select>
          </Field>
          {newCat !== null &&
            (() => {
              const nm = newCat.trim(),
                dup = db.categories.find((c) => sameName(c.name, nm)),
                why = !nm ? 'Type a name' : nm.length > NAME_MAX ? `At most ${NAME_MAX} characters` : ''
              const save = () => {
                if (why) return
                if (dup) {
                  setF((x) => ({ ...x, categoryId: dup.id }))
                  setNewCat(null)
                  return
                }
                const id = uid('c_')
                setDb((d) => {
                  d.categories.push({ id, name: nm })
                  return d
                })
                setF((x) => ({ ...x, categoryId: id }))
                setNewCat(null)
                toast('Category added')
              }
              return (
                <Modal
                  title="New category"
                  onClose={() => setNewCat(null)}
                  onEnter={save}
                  footer={
                    <>
                      {why && <span className="why">{why}</span>}
                      <button className="btn primary" disabled={!!why} onClick={save}>
                        {dup ? 'USE EXISTING' : 'ADD'}
                      </button>
                    </>
                  }
                >
                  <Field label="Name">
                    <input
                      autoFocus
                      className="input caps"
                      maxLength={NAME_MAX}
                      value={newCat}
                      onChange={(e) => setNewCat(nameCase(db, e.target.value))}
                    />
                  </Field>
                  {dup && (
                    <div className="small muted">There is already a category called {dup.name} — it will be used.</div>
                  )}
                </Modal>
              )
            })()}
        </div>
        <Field label="Description (optional)">
          <input className="input" value={f.description || ''} onChange={set('description')} />
        </Field>
      </div>
      <div className="ie-photo" style={{ width: 120, textAlign: 'center' }}>
        <button
          type="button"
          aria-label={img ? 'Change photo' : undefined}
          style={{
            width: 120,
            height: 120,
            padding: 0,
            color: 'inherit',
            borderRadius: 10,
            border: '1px dashed var(--line)',
            overflow: 'hidden',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--surface-2)',
            cursor: 'pointer',
          }}
          onClick={() => photoRef.current.click()}
        >
          {img ? (
            <img src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <span className="muted small">
              <ImagePlus size={28} aria-hidden="true" />
              <br />
              Add photo
            </span>
          )}
        </button>
        <input
          ref={photoRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            if (e.target.files[0]) pickPhoto(e.target.files[0])
            e.target.value = ''
          }}
        />
        {img && (
          <button className="btn sm ghost" onClick={() => setF({ ...f, image: null })}>
            <X size={12} />
            Remove
          </button>
        )}
      </div>
    </div>
  )
}

// (part of ItemModal)
export function ShopPriceTable({ f, db, stockNote, errs, setF }) {
  return (
    <Field label="Per shop">
      <table className="tbl">
        <thead>
          <tr>
            <th>Shop</th>
            {f.trackStock && <th className="num">{`In stock (${f.unitName})`}</th>}
            <th className="num">Price at this shop</th>
            {f.trackStock && <th className="num">Low stock alert</th>}
          </tr>
        </thead>
        <tbody>
          {db.stores.map((x) => (
            <tr key={x.id}>
              <td>{x.name}</td>
              {f.trackStock && (
                <td className="num">
                  {stockNote ? (
                    <span className="muted small">{stockNote}</span>
                  ) : f.sharedStock ? (
                    <span className="muted small">shared</span>
                  ) : (
                    <>
                      <input
                        className="input rv-n"
                        type="number"
                        step="any"
                        aria-label={'In stock at ' + x.name}
                        aria-invalid={!!errs.shopStock[x.id]}
                        value={f.stockBy[x.id] ?? 0}
                        onChange={(e) => setF({ ...f, stockBy: { ...f.stockBy, [x.id]: e.target.value } })}
                      />
                      {errs.shopStock[x.id] && <div className="field-err">{errs.shopStock[x.id]}</div>}
                    </>
                  )}
                </td>
              )}
              <td className="num">
                <input
                  className="input rv-n"
                  style={{ width: 110 }}
                  type="number"
                  step="0.01"
                  aria-label={'Price at ' + x.name}
                  aria-invalid={!!errs.shopPrice[x.id]}
                  placeholder={f.price === '' || f.price == null ? 'Variable' : String(f.price)}
                  value={f.priceBy[x.id] ?? ''}
                  onChange={(e) => setF({ ...f, priceBy: { ...f.priceBy, [x.id]: e.target.value } })}
                />
                {errs.shopPrice[x.id] && <div className="field-err">{errs.shopPrice[x.id]}</div>}
              </td>
              {f.trackStock && (
                <td className="num">
                  <input
                    className="input rv-n"
                    type="number"
                    step="any"
                    placeholder={String(f.lowStock)}
                    value={f.lowBy[x.id] ?? ''}
                    onChange={(e) => setF({ ...f, lowBy: { ...f.lowBy, [x.id]: e.target.value } })}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">Leave a shop's price or alert empty to use the normal one.</div>
    </Field>
  )
}

// (part of ItemModal)
export function ItemSupplierPrices({ item, f, db, alsoIds, supName, fmtPrice, buyPrice, setBuyPrice, setDb, user }) {
  return (
    item.id &&
    (() => {
      const mine = { ...item, supplierId: f.supplierId, supplierIds: f.supplierIds }
      const rows = pricesBySupplier(db, mine),
        log = buyHistory(db, item.id)
      const cheapest =
        rows.filter((r) => r.last).length > 1 ? Math.min(...rows.filter((r) => r.last).map((r) => r.last.value)) : null
      const names = [f.supplierId, ...alsoIds].filter(Boolean).map(supName)
      const cur = db.settings.currency || 'RM'
      return (
        (rows.length > 0 || log.length > 0) && (
          <Field label="Price history by supplier">
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Supplier</th>
                    <th className="num">Last price</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id || r.name}>
                      <td>
                        {r.name}
                        {cheapest != null && r.last && r.last.value === cheapest && (
                          <span className="badge green" style={{ marginLeft: 6 }}>
                            Lowest
                          </span>
                        )}
                      </td>
                      <td className="num">
                        {r.last ? (
                          <b>
                            {cur} {fmtPrice(r.last.value)}
                          </b>
                        ) : (
                          <span className="muted small">no price yet</span>
                        )}
                      </td>
                      <td className="small muted">{r.last ? fmtDT(r.last.at) : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {log.length > 0 && (
              <div className="tbl-wrap" style={{ maxHeight: 200, marginTop: 8 }}>
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Supplier</th>
                      <th className="num">Qty</th>
                      <th className="num">Price each</th>
                      <th className="num">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {log.slice(0, 20).map((h, k) => {
                      const prev = log[k + 1],
                        d = prev ? Math.round((h.value - prev.value) * 10000) / 10000 : null
                      return (
                        <tr key={h.id}>
                          <td className="small">{fmtDT(h.at)}</td>
                          <td className="small">
                            {h.supplier || '—'}
                            <div className="muted" style={{ fontSize: 11 }}>
                              {h.source}
                            </div>
                          </td>
                          <td className="num small">{h.qty ?? ''}</td>
                          <td className="num">
                            <b>{fmtPrice(h.value)}</b>
                          </td>
                          <td
                            className="num small"
                            style={{ color: d > 0 ? 'var(--danger)' : d < 0 ? 'var(--ok)' : undefined }}
                          >
                            {d == null ? '' : d === 0 ? '—' : (d > 0 ? '▲ +' : '▼ ') + fmtPrice(d)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
              <select
                className="input"
                aria-label="Supplier of this price"
                style={{ width: 'auto' }}
                value={buyPrice.supplier}
                onChange={(e) => setBuyPrice({ ...buyPrice, supplier: e.target.value })}
              >
                <option value="">Supplier…</option>
                {names.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <input
                className="input rv-n"
                aria-label="Price each"
                type="number"
                min="0"
                step="0.01"
                placeholder="Price each"
                style={{ width: 120 }}
                value={buyPrice.price}
                onChange={(e) => setBuyPrice({ ...buyPrice, price: e.target.value })}
              />
              <button
                type="button"
                className="btn"
                disabled={!buyPrice.supplier || !(Number(buyPrice.price) > 0)}
                onClick={() => {
                  setDb((d) => {
                    recordPurchase(d, {
                      itemId: item.id,
                      supplier: buyPrice.supplier,
                      unitCost: Number(buyPrice.price),
                      source: 'Typed in',
                      by: user?.id,
                    })
                    return d
                  })
                  setBuyPrice({ ...buyPrice, price: '' })
                  toast('Price saved')
                }}
              >
                SAVE PRICE
              </button>
            </div>
            <div className="muted small" style={{ marginTop: 4 }}>
              Prices are added by themselves when stock is received from a supplier. Type one here for a price you saw
              or paid at a shop (it does not change the stock or the item's cost).
            </div>
          </Field>
        )
      )
    })()
  )
}
