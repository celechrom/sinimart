import { MoneyInput } from '../core/MoneyInput'
// The item editor: one item with its prices per shop, pack sizes, variants, bundle parts, suppliers and history.
import { useState, useRef } from 'react'
import { uid, money, r2 } from '../core/format'
import { levelsOf, parseCodes, findBarcode, findCode } from './catalog'
import { supplierByName } from '../stock/supplierItems'
import { useImage, photoToDataUrl, putImage } from '../core/images'
import { toast, Modal, askConfirm, Field, SwitchRow, ColorPick } from '../core/ui'
import { Trash2 } from 'lucide-react'
import { bundleCost } from '../stock/stockRules'
import { nameCase } from '../core/valid'
import { ALL } from '../core/shops'
import { onTickets, leftOf } from '../stock/onTickets'
import { VariantFields } from './VariantFields'
import { BundleItems, PackSizes } from './PackAndBundle'
import {
  ItemMainFields,
  PriceFields,
  ShopPriceTable,
  OtherSuppliers,
  ItemSupplierPrices,
  PriceHistory,
} from './ItemFields'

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
  // the stock as people see it: without what is on unpaid tickets (saving adds that back, Items.jsx)
  const [held] = useState(() => onTickets(db))
  const seen = (x) => ({
    ...(x.stockBy || {}),
    ...(x.id && x.trackStock && !x.stockFrom
      ? Object.fromEntries(db.stores.map((s) => [s.id, leftOf({ ...x, sharedStock: false }, s.id, held)]))
      : {}),
    ...(x.sharedStock ? { __total: leftOf(x, ALL, held) } : {}),
  })
  const [f, setF] = useState(() => ({
    ...item,
    price: m2(item.price),
    cost: item.cost ?? '', // as it is kept: a cost can have four decimals
    id,
    stockBy: seen(item),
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
    db.items.filter((x) => x.parentId === item.id).map((v) => ({ ...v, stockBy: seen(v), price: m2(v.price ?? '') })),
  )
  // Only the stock numbers that were changed here are saved: a sale or a ticket at a till while this form is open
  // must not be undone by the number it was opened with. When the way the stock is kept changes, every number is.
  const [opened] = useState(() => new Map([[id, f.stockBy], ...vars.map((v) => [v.id, v.stockBy])]))
  const sameStockKind =
    !!item.id &&
    vOn === !!item.hasVariants &&
    ['trackStock', 'sharedStock', 'sharedVariants'].every((k) => !!f[k] === !!item[k])
  const changedStock = (key, stockBy) => {
    const was = opened.get(key)
    if (!sameStockKind || !was) return stockBy
    return Object.fromEntries(Object.entries(stockBy || {}).filter(([k, v]) => String(v) !== String(was[k])))
  }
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
      guard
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
                  stockBy: changedStock(id, f.stockBy),
                  name: nameCase(db, f.name.trim()),
                  options: vOn ? opts : [],
                  barcodes: parseCodes(barcodesText).filter((c) => c !== f.barcode),
                  bundle,
                  ...(bundle.length ? { trackStock: false, cost: bundleCost(db, { bundle }) } : {}),
                },
                vOn
                  ? vars.map((v) => ({
                      ...v,
                      stockBy: changedStock(v.id, v.stockBy),
                      variantName: nameCase(db, v.variantName),
                    }))
                  : null,
              )
            }}
          >
            SAVE
          </button>
        </>
      }
    >
      <ItemMainFields
        f={f}
        setF={setF}
        db={db}
        setNewCat={setNewCat}
        set={set}
        setDb={setDb}
        newCat={newCat}
        img={img}
        photoRef={photoRef}
        pickPhoto={pickPhoto}
      />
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
          <PriceFields db={db} f={f} set={set} errs={errs} showCost={showCost} setF={setF} genBarcode={genBarcode} />
          <BundleItems
            bundleOn={bundleOn}
            showCost={showCost}
            db={db}
            id={id}
            f={f}
            setF={setF}
            bq={bq}
            setBq={setBq}
          />
          {levels.length > 0 && (
            <Field label="Price levels (e.g. wholesale) — empty = normal price">
              <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
                {levels.map((lv) => (
                  <label key={lv.id} className="small" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {lv.name}
                    <MoneyInput
                      className="input rv-n"
                      style={{ width: 120 }}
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
          <ShopPriceTable f={f} db={db} stockNote={stockNote} errs={errs} setF={setF} />
          <PackSizes
            f={f}
            setF={setF}
            db={db}
            showCost={showCost}
            errs={errs}
            packWarn={packWarn}
            genBarcode={genBarcode}
          />
        </>
      ) : (
        <VariantFields
          f={f}
          set={set}
          opts={opts}
          setOpt={setOpt}
          db={db}
          setOpts={setOpts}
          syncVariants={syncVariants}
          setF={setF}
          vars={vars}
          errs={errs}
          combinedStock={combinedStock}
          showCost={showCost}
          setVars={setVars}
          genBarcode={genBarcode}
        />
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
      <OtherSuppliers
        alsoIds={alsoIds}
        supName={supName}
        setF={setF}
        f={f}
        supQ={supQ}
        setSupQ={setSupQ}
        addSupplier={addSupplier}
        db={db}
      />
      <ItemSupplierPrices
        item={item}
        f={f}
        db={db}
        alsoIds={alsoIds}
        supName={supName}
        fmtPrice={fmtPrice}
        buyPrice={buyPrice}
        setBuyPrice={setBuyPrice}
        setDb={setDb}
        user={user}
      />
      <PriceHistory item={item} db={db} />
      <Field label="Tile colour on sales screen (used when there is no photo)">
        <ColorPick value={f.color} onChange={(c) => setF({ ...f, color: c })} allowNone />
      </Field>
    </Modal>
  )
}
