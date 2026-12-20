// The item editor: one item with its prices per shop, pack sizes, variants, bundle parts, suppliers and history.
import { useState, useRef } from 'react'
import { uid, money, r2, fmtDT } from '../core/format'
import { levelsOf, parseCodes, findBarcode, findCode, searchItems } from './catalog'
import { supplierByName, pricesBySupplier, buyHistory, recordPurchase } from '../stock/supplierItems'
import { useImage, photoToDataUrl, putImage } from '../core/images'
import { toast, Modal, askConfirm, Field, SwitchRow, rowButton, ColorPick } from '../core/ui'
import { Trash2, ImagePlus, X, Plus } from 'lucide-react'
import { bundleCost } from '../stock/stockRules'
import { ITEM_NAME_MAX, sameName, NAME_MAX, nameCase } from '../core/valid'
import { ScanButton } from '../devices/Scanner'
import { ALL, storeName } from '../core/shops'
import { stockOf } from '../stock/levels'

// Item editor: per-shop stock & price, variants, photo
const comb = (opts) =>
  opts
    .filter((o) => o.name.trim() && o.values.length)
    .reduce((acc, o) => acc.flatMap((a) => o.values.map((v) => [...a, v])), [[]])
    .filter((x) => x.length)

// money shown with two decimals when the editor opens (21.9 → 21.90); empty stays empty
const m2 = (v) => (v === '' || v == null || !isFinite(Number(v)) ? (v ?? '') : Number(v).toFixed(2))

export function ItemModal({
  db,
  setDb,
  item,
  onClose,
  onSave,
  onDelete,
  showCost = true,
  allowVariants = true,
  stockNote = '',
  user = null,
}) {
  const [newCat, setNewCat] = useState(null) // a name being typed for a new category, or null
  const [supQ, setSupQ] = useState('') // a supplier being typed in "Also bought from"
  const [buyPrice, setBuyPrice] = useState({ supplier: '', price: '' })
  const [id] = useState(() => item.id || uid('i_'))
  const [f, setF] = useState(() => ({
    ...item,
    price: m2(item.price),
    cost: m2(item.cost),
    id,
    stockBy: { ...(item.stockBy || {}), ...(item.sharedStock ? { __total: stockOf(item, ALL) } : {}) },
    priceBy: Object.fromEntries(Object.entries(item.priceBy || {}).map(([k, v]) => [k, m2(v)])),
    lowBy: { ...(item.lowBy || {}) },
    levelPrices: { ...(item.levelPrices || {}) },
    units: (item.units || []).map((u) => ({ ...u })),
    unitName: item.unitName || 'PCS',
    barcodesText: (item.barcodes || []).join(', '),
    bundle: (item.bundle || []).map((c) => ({ ...c })),
  }))
  const [bq, setBq] = useState('')
  const levels = levelsOf(db)
  const supName = (id) => db.suppliers.find((x) => x.id === id)?.name || '?'
  const alsoIds = (f.supplierIds || []).filter((x) => x !== f.supplierId)
  const addSupplier = (name) => {
    const nm = name.trim()
    if (!nm) return
    let sp = supplierByName(db, nm)
    if (!sp) {
      sp = { id: uid('sp_'), name: nm, phone: '', note: '', contact: '', email: '', address: '', terms: '' }
      const made = sp
      setDb((d) => {
        d.suppliers.push(made)
        return d
      })
    }
    if (sp.id !== f.supplierId && !alsoIds.includes(sp.id)) setF({ ...f, supplierIds: [...alsoIds, sp.id] })
    setSupQ('')
  }
  const fmtPrice = (v) =>
    Number(v)
      .toFixed(4)
      .replace(/0{1,2}$/, '')
  const bundleOn = f.bundle?.length > 0 || f.isBundle
  const [vOn, setVOn] = useState(!!item.hasVariants)
  const [opts, setOpts] = useState(() => (item.options?.length ? item.options : [{ name: 'SIZE', values: [] }]))
  const [vars, setVars] = useState(() =>
    db.items
      .filter((x) => x.parentId === item.id)
      .map((v) => ({ ...v, stockBy: { ...(v.stockBy || {}) }, price: m2(v.price ?? '') })),
  )
  const photoRef = useRef()
  const img = useImage(f.image)
  const set = (k) => (e) =>
    setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e })
  const genBarcode = (prefix = '200') => {
    const base = prefix + String(Date.now() + Math.floor(Math.random() * 1000)).slice(-9)
    let sum = 0
    for (let i = 0; i < 12; i++) sum += Number(base[i]) * (i % 2 ? 3 : 1)
    return base + ((10 - (sum % 10)) % 10)
  }
  const syncVariants = (o) => {
    const combos = comb(o).map((c) => c.join(' / '))
    setVars((cur) =>
      combos.map(
        (name) =>
          cur.find((v) => v.variantName === name) || {
            id: uid('i_'),
            variantName: name,
            price: f.price,
            cost: f.cost,
            sku: '',
            barcode: '',
            stockBy: {},
          },
      ),
    )
  }
  const setOpt = (k, patch) => {
    const o = opts.map((x, j) => (j === k ? { ...x, ...patch } : x))
    setOpts(o)
    syncVariants(o)
  }
  const pickPhoto = async (file) => {
    try {
      const url = await photoToDataUrl(file)
      const key = 'img_' + id + '_' + Date.now().toString(36)
      await putImage(key, url)
      setF({ ...f, image: key })
    } catch {
      toast('Could not read that photo')
    }
  }
  const neg = (v) => v !== '' && v != null && Number(v) < 0
  // each problem is shown beside the field it belongs to
  const bad = (v) => v !== '' && v != null && (isNaN(Number(v)) || Number(v) < 0)
  const errs = {
    price: bad(f.price) ? "Price can't be negative" : Number(f.price) > 99999.99 ? 'The most is 99,999.99' : '',
    cost: bad(f.cost) ? "Cost can't be negative" : '',
    costPct:
      f.costPct === '' || f.costPct == null
        ? ''
        : !(Number(f.costPct) > 0 && Number(f.costPct) <= 100)
          ? 'Between 0 and 100'
          : '',
    shopPrice: Object.fromEntries(
      db.stores.map((x) => [
        x.id,
        bad(f.priceBy?.[x.id]) ? "Can't be negative" : Number(f.priceBy?.[x.id]) > 99999.99 ? 'Too high' : '',
      ]),
    ),
    sharedQty: !f.sharedStock
      ? ''
      : f.stockBy?.__total === '' || isNaN(Number(f.stockBy?.__total))
        ? 'Type the stock'
        : f.soldBy !== 'weight' && !Number.isInteger(Number(f.stockBy.__total))
          ? 'Whole number (sold by the piece)'
          : '',
    shopStock: Object.fromEntries(
      db.stores.map((x) => {
        const v = f.stockBy?.[x.id]
        return [
          x.id,
          v === '' || v == null
            ? ''
            : isNaN(Number(v))
              ? 'Not a number'
              : f.soldBy !== 'weight' && !Number.isInteger(Number(v))
                ? 'Whole number (sold by the piece)'
                : '',
        ]
      }),
    ),
    other: [
      ...Object.values(f.levelPrices || {}),
      ...(f.units || []).flatMap((u) => [u.price, u.cost]),
      ...(vOn ? vars.flatMap((v) => [v.price, v.cost]) : []),
    ].some(neg)
      ? "Pack, variant and price-level prices can't be negative"
      : '',
  }
  // pack sizes — 2 or more inside, each barcode belongs to one thing only
  const ownCodes = [f.barcode, ...parseCodes(f.barcodesText || '')].map((c) => String(c).trim()).filter(Boolean)
  const others = db.items.filter((i) => i.id !== f.id && i.parentId !== f.id)
  const taken = ownCodes.map((c) => ({ c, hit: findBarcode(others, c) })).find((x) => x.hit)
  errs.barcode = taken
    ? `${taken.c} is already the barcode of ${taken.hit.item.name}${taken.hit.unit ? ' (' + taken.hit.unit.name + ')' : ''}`
    : ''
  errs.packs = (f.units || []).map((u, k) => {
    const q = Number(u.qty),
      code = String(u.barcode || '').trim()
    if (!String(u.name || '').trim()) return 'Type the unit name, e.g. CARTON'
    if (u.qty === '' || !(q >= 2)) return `At least 2 ${f.unitName || 'PCS'} inside`
    if (f.soldBy !== 'weight' && !Number.isInteger(q)) return 'Whole number inside'
    if (code && ownCodes.includes(code)) return 'Same barcode as the item itself'
    if (code && (f.units || []).some((x, j) => j !== k && String(x.barcode || '').trim() === code))
      return 'Two pack sizes have this barcode'
    const other = code && findCode(others, code)
    if (other) return `Barcode already used by ${other.item.name}${other.unit ? ' (' + other.unit.name + ')' : ''}`
    return ''
  })
  const packWarn = (f.units || []).map((u) => {
    const q = Number(u.qty) || 1,
      p = u.price === '' || u.price == null ? null : Number(u.price),
      unitP = Number(f.price) || 0,
      cost = u.cost !== '' && u.cost != null ? Number(u.cost) : (Number(f.cost) || 0) * q
    if (p == null) return ''
    if (unitP && p < unitP)
      return `${u.name || 'Pack'} ${money(p, db.settings)} is cheaper than one ${f.unitName || 'PCS'} (${money(unitP, db.settings)})`
    if (cost && p < cost)
      return `${u.name || 'Pack'} ${money(p, db.settings)} is below its cost ${money(cost, db.settings)}`
    return ''
  })
  const priceErr =
    errs.barcode ||
    errs.price ||
    errs.cost ||
    errs.costPct ||
    Object.values(errs.shopPrice).find(Boolean) ||
    Object.values(errs.shopStock).find(Boolean) ||
    errs.other ||
    (errs.packs.find(Boolean) ? 'Pack sizes: ' + errs.packs.find(Boolean) : '')
  const itemWhy = !f.name.trim()
    ? 'Type the item name'
    : vOn && !vars.length
      ? 'Add at least one variant value'
      : priceErr
        ? 'Fix the field marked in red' + (errs.other ? ': ' + errs.other : '')
        : ''
  const valid = !itemWhy
  // the switch and number for "one combined stock for all shops" (an item, or the item that its variants share)
  const combinedStock = (
    <>
      <SwitchRow
        label="One combined stock for all shops"
        hint="The same stock number in every shop. A sale or delivery at any shop changes it. Use it for an item that is kept in one place for all shops."
        checked={!!f.sharedStock}
        onChange={(v) =>
          setF({
            ...f,
            sharedStock: v,
            stockBy: {
              ...f.stockBy,
              __total: v
                ? r2(Object.entries(f.stockBy).reduce((a, [k, x]) => (k === '__total' ? a : a + (Number(x) || 0)), 0))
                : undefined,
            },
          })
        }
      />
      {f.sharedStock && (
        <Field label={`Combined stock, all shops (${f.unitName})`}>
          <input
            className="input rv-n"
            type="number"
            step="any"
            aria-label="Combined stock"
            aria-invalid={!!errs.sharedQty}
            value={f.stockBy.__total ?? 0}
            onChange={(e) => setF({ ...f, stockBy: { ...f.stockBy, __total: e.target.value } })}
          />
          {errs.sharedQty && <div className="field-err">{errs.sharedQty}</div>}
        </Field>
      )}
    </>
  )
  return (
    <Modal
      wide
      title={item.id ? 'Edit item' : 'Create item'}
      onClose={onClose}
      footer={
        <>
          {item.id && onDelete && (
            <button className="btn danger" onClick={onDelete}>
              <Trash2 size={16} />
              Delete
            </button>
          )}
          <div style={{ flex: 1 }} />
          {itemWhy && <span className="why">{itemWhy}</span>}
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn primary"
            disabled={!valid}
            onClick={async () => {
              const pw = packWarn.filter(Boolean)
              if (
                pw.length &&
                !(await askConfirm(
                  <>
                    <b>Check the pack price{pw.length === 1 ? '' : 's'}</b>
                    {pw.map((w) => (
                      <p key={w}>{w}.</p>
                    ))}
                    <p>Save anyway?</p>
                  </>,
                  { ok: 'SAVE ANYWAY' },
                ))
              )
                return
              const { barcodesText, isBundle: _b, ...rest } = f
              const bundle = bundleOn
                ? f.bundle
                    .filter((c) => c.itemId && Number(c.qty) > 0)
                    .map((c) => ({ itemId: c.itemId, qty: Number(c.qty) }))
                : []
              onSave(
                {
                  ...rest,
                  name: nameCase(db, f.name.trim()),
                  options: vOn ? opts : [],
                  barcodes: parseCodes(barcodesText).filter((c) => c !== f.barcode),
                  bundle,
                  ...(bundle.length ? { trackStock: false, cost: bundleCost(db, { bundle }) } : {}),
                },
                vOn ? vars.map((v) => ({ ...v, variantName: nameCase(db, v.variantName) })) : null,
              )
            }}
          >
            SAVE
          </button>
        </>
      }
    >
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
                      <div className="small muted">
                        There is already a category called {dup.name} — it will be used.
                      </div>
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
      <Field label="Sold by">
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {[
            ['each', 'Each'],
            ['weight', 'Weight / volume'],
          ].map(([k, l]) => (
            <button key={k} className={f.soldBy === k ? 'on' : ''} onClick={() => setF({ ...f, soldBy: k })}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      <SwitchRow
        label="Available for sale"
        hint="Hidden items don't show on the sales screen"
        checked={f.available !== false}
        onChange={(v) => setF({ ...f, available: v })}
      />
      {!bundleOn && (
        <SwitchRow label="Track stock" checked={f.trackStock} onChange={(v) => setF({ ...f, trackStock: v })} />
      )}
      <SwitchRow
        label="Age check (18+)"
        hint="The cashier must confirm the customer is 18 or older — cigarettes, vape, lighters"
        checked={!!f.ageCheck}
        onChange={(v) => setF({ ...f, ageCheck: v })}
      />
      {db.taxes.length > 0 && (
        <Field label="Taxes" hint="Ticked taxes are charged on this item (switched-off taxes are not shown)">
          <div className="row" style={{ flexWrap: 'wrap', gap: 12 }}>
            {db.taxes
              .filter((t) => t.enabled !== false || (f.taxIds || []).includes(t.id))
              .map((t) => (
                <label key={t.id} className="check">
                  <input
                    type="checkbox"
                    checked={(f.taxIds || []).includes(t.id)}
                    onChange={(e) =>
                      setF({
                        ...f,
                        taxIds: e.target.checked
                          ? [...(f.taxIds || []), t.id]
                          : (f.taxIds || []).filter((x) => x !== t.id),
                      })
                    }
                  />
                  {t.name} {t.rate}%{t.inclusive ? ' (included)' : ''}
                  {t.enabled === false ? ' — switched off' : ''}
                </label>
              ))}
          </div>
        </Field>
      )}
      {!vOn && allowVariants && (
        <SwitchRow
          label="Bundle / hamper"
          hint="Made of other items — selling one takes each item inside out of stock"
          checked={bundleOn}
          onChange={(v) =>
            setF({
              ...f,
              isBundle: v,
              bundle: v ? (f.bundle.length ? f.bundle : []) : [],
              trackStock: v ? false : f.trackStock,
            })
          }
        />
      )}
      {allowVariants && !bundleOn && (
        <SwitchRow
          label="This item has variants"
          hint="Different sizes, flavours or colours — each with its own price, barcode and stock"
          checked={vOn}
          onChange={(v) => {
            setVOn(v)
            if (v) syncVariants(opts)
          }}
        />
      )}

      {!vOn ? (
        <>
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
          {bundleOn && (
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
                        {showCost && (
                          <td className="num">{money((ci?.cost || 0) * (Number(c.qty) || 0), db.settings)}</td>
                        )}
                        {db.stores.map((x) => (
                          <td key={x.id} className="num hide-sm">
                            {ci ? stockOf(ci, x.id) : '—'}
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
          )}
          {levels.length > 0 && (
            <Field label="Price levels (e.g. wholesale) — empty = normal price">
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                {levels.map((lv) => (
                  <label key={lv.id} className="small" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {lv.name}
                    <input
                      className="input rv-n"
                      style={{ width: 120 }}
                      type="number"
                      step="0.01"
                      placeholder={f.price === '' || f.price == null ? '' : String(f.price)}
                      value={f.levelPrices[lv.id] ?? ''}
                      onChange={(e) => setF({ ...f, levelPrices: { ...f.levelPrices, [lv.id]: e.target.value } })}
                    />
                  </label>
                ))}
              </div>
            </Field>
          )}
          {f.trackStock && !stockNote && db.stores.length > 1 && combinedStock}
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
        </>
      ) : (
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
                        db.stores.map((x) => [
                          x.id,
                          r2(vars.reduce((a, y) => a + (Number(y.stockBy?.[x.id]) || 0), 0)),
                        ]),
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
      )}
      <div className="grid2" style={{ marginTop: 6 }}>
        <Field label="Main supplier">
          <select
            className="input"
            value={f.supplierId || ''}
            onChange={(e) => setF({ ...f, supplierId: e.target.value || null })}
          >
            <option value="">—</option>
            {db.suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <div style={{ paddingTop: 18 }}>
          <SwitchRow
            label="Track expiry dates"
            hint="Ask for the expiry date when this item is received"
            checked={!!f.trackExpiry}
            onChange={(v) => setF({ ...f, trackExpiry: v })}
          />
        </div>
      </div>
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
      {item.id &&
        (() => {
          const mine = { ...item, supplierId: f.supplierId, supplierIds: f.supplierIds }
          const rows = pricesBySupplier(db, mine),
            log = buyHistory(db, item.id)
          const cheapest =
            rows.filter((r) => r.last).length > 1
              ? Math.min(...rows.filter((r) => r.last).map((r) => r.last.value))
              : null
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
                  Prices are added by themselves when stock is received from a supplier. Type one here for a price you
                  saw or paid at a shop (it does not change the stock or the item's cost).
                </div>
              </Field>
            )
          )
        })()}
      {item.id && (db.priceHistory || []).some((h) => h.itemId === item.id && h.field !== 'buy') && (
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
      )}
      <Field label="Tile colour on sales screen (used when there is no photo)">
        <ColorPick value={f.color} onChange={(c) => setF({ ...f, color: c })} allowNone />
      </Field>
    </Modal>
  )
}
