// Back Office → Item list and the item editor.
import { useState, useRef } from 'react'
import { ChevronDown, ChevronRight, ScanLine, Sparkles, Plus, Upload, ClipboardPaste, Download } from 'lucide-react'
import { autoSkus } from '../core/data'
import { money, downloadFile, toCsv, parseTable, uid, r2 } from '../core/format'
import { useImage, deleteImage } from '../core/images'
import { useMore } from '../core/more'
import { useStore } from '../core/store'
import { textOn, initials, toast, askConfirm, Toolbar, SearchBox, Modal, Field, rowButton } from '../core/ui'
import { askScan } from '../devices/Scanner'
import { matchesText, levelsOf, findCode, priceOf } from './catalog'
import { packFactors, importItemRows, packGroups, previewItemImport, mapHeaders, warningGroups } from './itemImport'
import { costPctOf } from '../sales/ticket'
import { fixPastCost } from './costPct'
import { recordPrice, queueTag } from './priceHistory'
import { baseUnit, fmtQty } from './units'
import { lowLevel } from '../stock/stockRules'
import { ItemModal } from './ItemModal'
import { PackSizes } from './PackSizes'
import { NewItemFromPhoto } from '../ai/NewItemFromPhoto'
import { ALL, storeName } from '../core/shops'
import { can } from '../core/perms'
import { stockOf, addStock, setStock, holderOf } from '../stock/levels'

export function ItemThumb({ db, item, size = 32 }) {
  const img = useImage(item.image)
  if (img)
    return (
      <img src={img} alt="" loading="lazy" decoding="async" className="thumb" style={{ width: size, height: size }} />
    )
  const color = item.color || db.categories.find((c) => c.id === item.categoryId)?.color || '#9e9e9e'
  return (
    <span
      className="dot"
      data-notr
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        background: color,
        color: textOn(color),
        fontSize: 11,
        fontWeight: 700,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {initials(item.name)}
    </span>
  )
}

// posMode: the Item list on the POS — everyone can find, add and edit items there; importing, pasting
// and deleting stay with roles that manage items; everyone can enter the cost in the item window, but the
// cost and margin columns and the cost in Export show only to roles that may see item cost
export function Items({ db, setDb, user, cloud, posMode = false }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const canBulk = can(db, user, 'bo.items')
  const canEdit = posMode || canBulk
  const showCost = can(db, user, 'bo.viewCost') || (posMode && can(db, user, 'pos.viewCost'))
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('all')
  const [stock, setStockF] = useState('all')
  const [edit, setEdit] = useState(null)
  const [fromPhoto, setFromPhoto] = useState(false)
  const [open, setOpen] = useState({})
  const fileRef = useRef()
  const st = (i) => stockOf(holderOf(db.items, i), storeId)
  const kids = (id) => db.items.filter((x) => x.parentId === id)
  const matchQ = (i) => matchesText(i, q)
  const lowOf = (i) => i.trackStock && st(i) <= (storeId === ALL ? i.lowStock : lowLevel(i, storeId)) && st(i) > 0
  const outOf = (i) => i.trackStock && st(i) <= 0
  const rows = db.items
    .filter((i) => !i.parentId)
    .filter((i) => {
      const group = i.hasVariants ? kids(i.id) : [i]
      if (cat !== 'all' && i.categoryId !== cat) return false
      if (stock === 'low' && !group.some(lowOf)) return false
      if (stock === 'out' && !group.some(outOf)) return false
      return matchQ(i) || group.some(matchQ)
    })
  const [shownRows, moreRows] = useMore(rows, [q, cat, stock, storeId, db.items.length].join('|'))

  const catName = (id) => db.categories.find((c) => c.id === id)?.name || '—'

  const exportCsv = () =>
    downloadFile(
      'items.csv',
      toCsv([
        [
          'Handle',
          'Name',
          'Variant',
          'Holds',
          'Category',
          'SKU',
          'Barcode',
          'Other barcodes',
          'Price',
          'Cost',
          'Sold by weight',
          'Track stock',
          'Low stock',
          'Available for sale',
          'Age check',
          ...db.stores.flatMap((x) => [`Stock: ${x.name}`, `Price: ${x.name}`]),
          ...levelsOf(db).map((lv) => `Price level: ${lv.name}`),
        ],
        ...db.items
          .filter((i) => !i.hasVariants)
          .flatMap((i) => {
            const p = i.parentId ? db.items.find((x) => x.id === i.parentId) : null
            // pack sizes: the item's row is its stock unit (Holds 1), then one row per size with what it holds
            const packs = !p && i.units?.length ? i.units : []
            const yn = (v) => (v ? 'Y' : 'N')
            return [
              [
                i.id,
                p ? p.name : i.name,
                packs.length ? baseUnit(i) : i.variantName || '',
                packs.length ? 1 : '',
                catName((p || i).categoryId),
                i.sku,
                i.barcode,
                (i.barcodes || []).join(' '),
                i.price ?? '',
                showCost ? i.cost : '',
                yn(i.soldBy === 'weight'),
                yn(i.trackStock),
                i.lowStock,
                yn(i.available !== false),
                yn(i.ageCheck),
                ...db.stores.flatMap((x) => [stockOf(i, x.id), i.priceBy?.[x.id] ?? '']),
                ...levelsOf(db).map((lv) => i.levelPrices?.[lv.id] ?? ''),
              ],
              ...packs.map((u) => [
                i.id,
                '',
                u.name,
                u.qty,
                '',
                '',
                u.barcode || '',
                '',
                u.price ?? '',
                showCost ? (u.cost ?? '') : '',
                '',
                '',
                '',
                yn(i.available !== false),
                yn(i.ageCheck),
                ...db.stores.flatMap((x) => ['', u.priceBy?.[x.id] ?? '']),
                ...levelsOf(db).map(() => ''),
              ]),
            ]
          }),
      ]),
    )
  const importCsv = async (file) => importRows(parseTable(await file.text()))
  // every import is shown first: what will be added/updated, which rows are skipped and why, which shop gets the stock
  const [preview, setPreview] = useState(null)
  const recheck = useRef(null)
  // big files take a few seconds: show what is happening (the screen paints first, then the work runs)
  const [busy, setBusy] = useState(null)
  const later = (label, fn) => {
    setBusy(label)
    requestAnimationFrame(() =>
      setTimeout(() => {
        try {
          fn()
        } finally {
          setBusy(null)
        }
      }, 30),
    )
  }
  const packsOf = (groups, answers) =>
    Object.fromEntries(
      groups
        .map((g) => [g, packFactors(g, answers[g.handle])])
        .filter(([g, f]) => f && answers[g.handle]?.on !== false)
        .map(([g, f]) => [g.handle, { base: answers[g.handle].base, factors: f }]),
    )
  const runImport = ({ rows, target, groups, answers, stockMode }) => {
    const res = importItemRows(db, setDb, rows, target, packsOf(groups, answers), { stockMode })
    if (res.error) return toast(res.error)
    toast(
      `Import done: ${res.added} added, ${res.updated} updated${res.problems.length ? `, ${res.problems.length} skipped` : ''}${res.warnings.length ? `, ${res.warnings.length} changed (see the check)` : ''}`,
    )
  }
  const importRows = (rows) => later(`Checking ${Math.max(0, rows.length - 1)} rows…`, () => checkRows(rows))
  const checkRows = (rows) => {
    const target = storeId === ALL ? db.stores[0].id : storeId
    const groups = packGroups(db, rows)
    const answers = Object.fromEntries(groups.map((g) => [g.handle, { ...g.answers, on: true }]))
    const res = previewItemImport(db, rows, target, packsOf(groups, answers), { stockMode: 'replace' })
    if (res.error) return toast(res.error)
    setPreview({ rows, target, res, groups, answers, stockMode: 'replace' })
  }
  const [paste, setPaste] = useState(null)
  const scanCheck = async () => {
    const code = await askScan()
    if (!code) return
    const c = String(code).trim()
    const hit = findCode(db.items, c),
      it = hit?.item
    if (it) {
      const p = it.parentId ? db.items.find((x) => x.id === it.parentId) || it : it
      toast(
        `Found: ${it.name}${hit.unit ? ` (${hit.unit.name})` : ''} · ${money(hit.unit?.price ?? it.price ?? p.price, db.settings)}${it.trackStock ? ' · stock ' + fmtQty(it, stockOf(it, storeId)) : ''}`,
      )
      if (canEdit) setEdit({ ...p, price: p.price ?? '' })
      return
    }
    if (!canEdit) return toast(`Barcode ${c} is not in the system`)
    if (await askConfirm(`Barcode ${c} is not in the system yet. Add it as a new item now?`))
      setEdit({ ...newItem(), barcode: c })
  }
  const newItem = () => ({
    id: null,
    name: '',
    categoryId: db.categories[0]?.id || null,
    description: '',
    price: '',
    cost: '',
    sku: '',
    barcode: '',
    trackStock: true,
    lowStock: 5,
    soldBy: 'each',
    taxIds: [],
    color: null,
    available: true,
    addedAt: Date.now(),
    stockBy: {},
    priceBy: {},
    image: null,
  })

  const save = (it, variants) => {
    let fixedLines = 0,
      fixedPct = null
    setDb((d) => {
      const now = Date.now()
      const writeStock = (target, newBy) => {
        if (target.sharedStock) {
          // one combined number: any change is written once, at the shop being used
          const before = stockOf(target, ALL),
            after = Number(newBy?.__total ?? before) || 0,
            sid = storeId === ALL ? d.stores[0].id : storeId
          if (target.trackStock && after !== before) {
            d.stockMoves.push({
              id: uid('m_'),
              date: now,
              itemId: target.id,
              storeId: sid,
              qty: r2(after - before),
              reason: 'Item edit',
              note: 'Combined stock',
            })
            addStock(target, sid, r2(after - before))
          }
          return
        }
        for (const x of d.stores) {
          const before = stockOf(target, x.id),
            after = Number(newBy?.[x.id] ?? before) || 0
          if (target.trackStock && after !== before)
            d.stockMoves.push({
              id: uid('m_'),
              date: now,
              itemId: target.id,
              storeId: x.id,
              qty: r2(after - before),
              reason: 'Item edit',
              note: '',
            })
          setStock(target, x.id, after)
        }
      }
      const num = (v) => (v === '' || v == null ? null : r2(Number(v)))
      const clean = (x) => ({
        ...x,
        price: num(x.price),
        cost: r2(Number(x.cost) || 0),
        costPct: costPctOf(x.costPct),
        supplierIds: [...new Set(x.supplierIds || [])].filter((id) => id && id !== x.supplierId),
        lowStock: Number(x.lowStock) || 0,
        priceBy: Object.fromEntries(
          Object.entries(x.priceBy || {})
            .filter(([, v]) => v !== '' && v != null)
            .map(([k, v]) => [k, r2(Number(v))]),
        ),
        lowBy: Object.fromEntries(
          Object.entries(x.lowBy || {})
            .filter(([, v]) => v !== '' && v != null)
            .map(([k, v]) => [k, Number(v)]),
        ),
        levelPrices: Object.fromEntries(
          Object.entries(x.levelPrices || {})
            .filter(([, v]) => v !== '' && v != null)
            .map(([k, v]) => [k, r2(Number(v))]),
        ),
        units: (x.units || [])
          .filter((u) => u.name && Number(u.qty) > 0)
          .map((u) => ({ ...u, qty: Number(u.qty), price: num(u.price), cost: num(u.cost) })),
      })
      const history = (before, after) => {
        if (!before) return
        recordPrice(d, {
          itemId: after.id,
          field: 'price',
          old: before.price,
          value: after.price,
          by: user.id,
          source: 'Item edit',
        })
        recordPrice(d, {
          itemId: after.id,
          field: 'cost',
          old: before.cost,
          value: after.cost,
          by: user.id,
          source: 'Item edit',
        })
        for (const st of d.stores)
          if ((before.priceBy?.[st.id] ?? null) !== (after.priceBy?.[st.id] ?? null))
            recordPrice(d, {
              itemId: after.id,
              field: 'price',
              old: before.priceBy?.[st.id] ?? before.price,
              value: after.priceBy?.[st.id] ?? after.price,
              by: user.id,
              source: 'Shop price',
              storeId: st.id,
            })
      }
      let parent = d.items.find((x) => x.id === it.id)
      const base = clean({ ...it, hasVariants: !!variants })
      const newBy = base.stockBy
      delete base.stockBy
      if (parent) {
        const old = { ...parent }
        Object.assign(parent, base)
        parent.stockBy = old.stockBy || {}
        if (!variants) history(old, parent)
      } else {
        parent = { ...base, stockBy: {} }
        d.items.push(parent)
        queueTag(d, parent.id)
      }
      if (!variants) {
        delete parent.sharedVariants
        writeStock(parent, newBy)
      } else {
        // variants that share one stock: the item holds the number; otherwise each variant has its own and the item none
        const pooled = !!it.sharedVariants && !!it.trackStock
        if (pooled) parent.sharedVariants = true
        else delete parent.sharedVariants
        if (pooled) writeStock(parent, newBy)
        else {
          const none = Object.fromEntries([['__total', 0], ...d.stores.map((x) => [x.id, 0])])
          writeStock(parent, none) // anything it held goes out by stock moves, so the history still adds up
          parent.stockBy = {}
          delete parent.sharedStock
        }
        parent.trackStock = it.trackStock
        const keep = new Set()
        for (const v of variants) {
          let vi = d.items.find((x) => x.id === v.id)
          const vb = clean({
            ...v,
            parentId: parent.id,
            name: `${parent.name} (${v.variantName})`,
            categoryId: parent.categoryId,
            soldBy: parent.soldBy,
            trackStock: parent.trackStock,
            lowStock: parent.lowStock,
            available: parent.available,
            taxIds: parent.taxIds,
            color: parent.color,
            image: v.image || null,
          })
          const vBy = vb.stockBy
          delete vb.stockBy
          if (vi) {
            const before = { ...vi }
            Object.assign(vi, vb)
            history(before, vi)
          } else {
            vi = { ...vb, stockBy: {} }
            d.items.push(vi)
            queueTag(d, vi.id)
          }
          if (pooled) {
            vi.stockFrom = parent.id
            delete vi.sharedStock
            writeStock(vi, Object.fromEntries(d.stores.map((x) => [x.id, 0]))) // its own numbers move into the item's
          } else {
            delete vi.stockFrom
            writeStock(vi, vBy)
          }
          keep.add(vi.id)
        }
        d.items = d.items.filter((x) => x.parentId !== parent.id || keep.has(x.id))
        // the item holds the stock, so the stock value (inventory report) is worked out at its cost: the variants' cost
        if (pooled && Number(variants[0]?.cost) > 0) parent.cost = r2(Number(variants[0].cost))
      }
      if (!variants && costPctOf(parent.costPct)) {
        fixedPct = costPctOf(parent.costPct)
        fixedLines = fixPastCost(d, parent.id, fixedPct)
      }
      autoSkus(d)
      return d
    })
    setEdit(null)
    toast(
      fixedLines
        ? `Item saved · ${fixedLines} earlier sale line${fixedLines === 1 ? '' : 's'} now cost ${fixedPct}% of the price`
        : 'Item saved',
    )
  }
  const remove = async (it) => {
    if (!(await askConfirm(`Delete ${it.name}${it.hasVariants ? ' and all its variants' : ''}?`))) return
    setDb((d) => {
      d.items = d.items.filter((x) => x.id !== it.id && x.parentId !== it.id)
      return d
    })
    if (it.image) deleteImage(it.image)
    setEdit(null)
  }
  const ItemRow = ({ i, child }) => {
    const margin = costPctOf(i.costPct)
      ? `${Math.round((100 - costPctOf(i.costPct)) * 10) / 10}%`
      : i.price
        ? Math.round((1 - i.cost / priceOf(i, storeId)) * 100) + '%'
        : '—'
    const sv = st(i),
      low = lowOf(i),
      out = outOf(i)
    const vs = i.hasVariants ? kids(i.id) : null
    // variants that share one stock: the item's own number (the sum would count it once per variant)
    const pool = vs && i.sharedVariants
    const total = vs && !pool ? r2(vs.reduce((a, v) => a + st(v), 0)) : sv
    const prices = vs ? vs.map((v) => (storeId === ALL ? v.price : priceOf(v, storeId))).filter((x) => x != null) : null
    return (
      <tr
        className={canEdit ? 'click' : ''}
        {...(canEdit
          ? rowButton(() => {
              const p = child ? db.items.find((x) => x.id === i.parentId) : i
              setEdit({ ...p, price: p.price ?? '' })
            })
          : {})}
      >
        <td>
          <div className="row" style={{ gap: 10, paddingLeft: child ? 34 : 0 }}>
            {vs ? (
              <button
                className="iconbtn"
                style={{ padding: 2 }}
                onClick={(e) => {
                  e.stopPropagation()
                  setOpen({ ...open, [i.id]: !open[i.id] })
                }}
              >
                {open[i.id] ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
              </button>
            ) : (
              !child && <span style={{ width: 20 }} />
            )}
            <ItemThumb db={db} item={i} />
            <div>
              <span data-notr>{child ? i.variantName : i.name}</span>
              {vs && <span className="badge gray" style={{ marginLeft: 6 }}>{`${vs.length} variants`}</span>}
              {i.available === false && (
                <span className="badge gray" style={{ marginLeft: 6 }}>
                  hidden
                </span>
              )}
              {!vs && (
                <div className="small muted">
                  {i.sku}
                  {i.barcode ? ' · ' + i.barcode : ''}
                </div>
              )}
            </div>
          </div>
        </td>
        <td className="hide-sm" data-notr>
          {child ? '' : catName(i.categoryId)}
        </td>
        <td className="num">
          {vs
            ? prices.length
              ? Math.min(...prices) === Math.max(...prices)
                ? m(prices[0])
                : `${m(Math.min(...prices))} – ${m(Math.max(...prices))}`
              : '—'
            : i.price == null
              ? 'Variable'
              : m(storeId === ALL ? i.price : priceOf(i, storeId))}
          {i.soldBy === 'weight' ? '/kg' : ''}
          {!vs && storeId !== ALL && i.priceBy?.[storeId] != null && (
            <span className="badge" style={{ marginLeft: 4 }}>
              shop price
            </span>
          )}
        </td>
        {showCost && (
          <td className="num hide-sm">
            {vs ? '' : costPctOf(i.costPct) ? `${costPctOf(i.costPct)}% of price` : m(i.cost)}
          </td>
        )}
        {showCost && <td className="num hide-sm">{vs ? '' : margin}</td>}
        <td className="num">
          {i.trackStock ? (
            <>
              <span
                style={{
                  color: (!vs || pool) && out ? 'var(--danger)' : (!vs || pool) && low ? 'var(--warn)' : undefined,
                  fontWeight: (!vs || pool) && (low || out) ? 700 : 400,
                }}
              >
                {total}
              </span>
              {!vs && i.units?.length > 0 && Math.abs(total) >= Math.min(...i.units.map((u) => u.qty)) && (
                <div className="small muted">{fmtQty(i, total)}</div>
              )}
            </>
          ) : (
            '—'
          )}
        </td>
      </tr>
    )
  }

  return (
    <>
      {busy && (
        <div className="busy" role="status" aria-live="polite">
          <div className="card busy-card">
            <span className="spinner" />
            {busy}
          </div>
        </div>
      )}
      <Toolbar>
        <button
          className="btn"
          onClick={scanCheck}
          title="Scan a barcode: opens the item if it exists, or adds it if not"
        >
          <ScanLine size={16} />
          SCAN BARCODE
        </button>
        {canEdit && (
          <button className="btn" onClick={() => setFromPhoto(true)} title="AI fills in the item from a photo">
            <Sparkles size={16} />
            FROM PHOTO
          </button>
        )}
        {canEdit && (
          <button className="btn primary" onClick={() => setEdit(newItem())}>
            <Plus size={16} />
            ADD ITEM
          </button>
        )}
        <select aria-label="Category" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>
          {db.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select aria-label="Stock level" className="input" value={stock} onChange={(e) => setStockF(e.target.value)}>
          <option value="all">All stock</option>
          <option value="low">Low stock</option>
          <option value="out">Out of stock</option>
        </select>
        <SearchBox value={q} onChange={setQ} ph="Name, SKU, barcode" name="Search items" />
        <div style={{ flex: 1 }} />
        {canBulk && (
          <>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.tsv"
              hidden
              onChange={(e) => {
                if (e.target.files[0]) importCsv(e.target.files[0])
                e.target.value = ''
              }}
            />
            <button className="btn" onClick={() => fileRef.current.click()}>
              <Upload size={16} />
              Import CSV
            </button>
            <button className="btn" onClick={() => setPaste('')}>
              <ClipboardPaste size={16} />
              Paste from Excel
            </button>
          </>
        )}
        <button className="btn" onClick={exportCsv}>
          <Download size={16} />
          Export
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item name</th>
              <th className="hide-sm">Category</th>
              <th className="num">Price</th>
              {showCost && <th className="num hide-sm">Cost</th>}
              {showCost && <th className="num hide-sm">Margin</th>}
              <th className="num">{`Stock · ${storeName(db, storeId)}`}</th>
            </tr>
          </thead>
          <tbody>
            {shownRows.map((i) => [
              <ItemRow key={i.id} i={i} />,
              ...(i.hasVariants && open[i.id] ? kids(i.id).map((v) => <ItemRow key={v.id} i={v} child />) : []),
            ])}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="muted">
                  {db.items.length
                    ? 'No items match. Clear the search or the filters.'
                    : canEdit
                      ? 'No items yet. Press ADD ITEM to add one.'
                      : 'No items yet.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {moreRows}
      </div>
      <div className="muted small">
        <span>{`${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}</span>
        {canBulk && (
          <>
            {' '}
            · Import reads columns such as Name, Category, SKU, Barcode, Price, Cost, Stock (English or Malay headings,
            Loyverse exports too), plus "Stock: &lt;shop name&gt;" and "Price: &lt;shop name&gt;"
          </>
        )}
      </div>
      {paste != null && (
        <Modal
          wide
          title="Paste items from Excel or Google Sheets"
          onClose={() => setPaste(null)}
          footer={
            <button
              className="btn primary"
              disabled={!paste.trim()}
              onClick={() => {
                importRows(parseTable(paste))
                setPaste(null)
              }}
            >
              CHECK & IMPORT
            </button>
          }
        >
          <div className="muted small" style={{ marginBottom: 8 }}>
            In Excel, select your item list <b>including the heading row</b> (e.g. Name, Barcode, Price, Cost, Category,
            Stock), copy, and paste here. Existing items are matched by barcode or SKU and updated. You see a check of
            every row before anything is saved.
          </div>
          <textarea
            className="input"
            rows={12}
            style={{ fontFamily: 'monospace', fontSize: 12 }}
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            placeholder={
              'Name\tBarcode\tPrice\tCost\tCategory\tStock\nMILO 1KG\t9556001000059\t21.90\t17.20\tDRINKS\t24'
            }
          />
          {paste.trim() &&
            (() => {
              const t = parseTable(paste)
              const map = mapHeaders(t[0] || [])
              return (
                <div className="small" style={{ marginTop: 8 }}>
                  {t.length - 1} rows · columns found:{' '}
                  {Object.keys(map).length ? (
                    Object.entries(map)
                      .map(([k]) => k)
                      .join(', ')
                  ) : (
                    <span style={{ color: 'var(--danger)' }}>none — the first row must be the headings</span>
                  )}
                </div>
              )
            })()}
        </Modal>
      )}
      {preview &&
        (() => {
          const res = preview.res
          const hasStock = res.stockRows > 0
          return (
            <Modal
              wide
              title="Check the import"
              onClose={() => setPreview(null)}
              footer={
                <>
                  <div className="grow small muted">
                    {res.problems.length
                      ? `${res.problems.length} row${res.problems.length > 1 ? 's are' : ' is'} skipped — fix them and import again later.`
                      : 'No problems found.'}
                  </div>
                  <button
                    className="btn primary"
                    disabled={!(res.added + res.updated)}
                    onClick={() => {
                      const p = preview
                      setPreview(null)
                      later(`Importing ${res.added + res.updated} items…`, () => runImport(p))
                    }}
                  >
                    IMPORT {res.added + res.updated} ITEM{res.added + res.updated === 1 ? '' : 'S'}
                  </button>
                </>
              }
            >
              <div className="kpis-row">
                <b>{res.added}</b> new · <b>{res.updated}</b> updated · <b>{res.problems.length}</b> skipped ·{' '}
                {res.rows} rows
                {res.merged ? (
                  <>
                    {' '}
                    · <b>{res.merged}</b> with pack sizes
                  </>
                ) : (
                  ''
                )}
              </div>
              {hasStock && (
                <Field label="Stock in the file goes to">
                  {storeId === ALL ? (
                    <select
                      className="input"
                      value={preview.target}
                      onChange={(e) =>
                        setPreview({
                          ...preview,
                          target: e.target.value,
                          res: previewItemImport(
                            db,
                            preview.rows,
                            e.target.value,
                            packsOf(preview.groups, preview.answers),
                            { stockMode: preview.stockMode },
                          ),
                        })
                      }
                    >
                      {db.stores.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <b>{storeName(db, preview.target)}</b>
                  )}
                  <span className="small muted">Columns named "Stock: shop name" go to that shop.</span>
                </Field>
              )}
              {preview.groups.length > 0 && (
                <PackSizes
                  db={db}
                  preview={preview}
                  onChange={(answers) => {
                    setPreview((p) => ({ ...p, answers }))
                    clearTimeout(recheck.current)
                    recheck.current = setTimeout(
                      () =>
                        setPreview((p) =>
                          p
                            ? {
                                ...p,
                                res: previewItemImport(db, p.rows, p.target, packsOf(p.groups, p.answers), {
                                  stockMode: p.stockMode,
                                }),
                              }
                            : p,
                        ),
                      700,
                    )
                  }}
                />
              )}
              {res.changes?.some((c) => c.stock.length) && (
                <Field label="Items you already have — stock in the file">
                  <div className="seg" style={{ flexWrap: 'wrap' }}>
                    {[
                      ['replace', 'Replace (file is a stock count)'],
                      ['add', 'Add (file is a delivery)'],
                      ['keep', "Don't change their stock"],
                    ].map(([k, l]) => (
                      <button
                        key={k}
                        type="button"
                        className={preview.stockMode === k ? 'on' : ''}
                        onClick={() =>
                          setPreview({
                            ...preview,
                            stockMode: k,
                            res: previewItemImport(
                              db,
                              preview.rows,
                              preview.target,
                              packsOf(preview.groups, preview.answers),
                              { stockMode: k },
                            ),
                          })
                        }
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </Field>
              )}
              {res.changes?.length > 0 && (
                <div className="pay-card">
                  <b>
                    {res.changes.length} existing item{res.changes.length === 1 ? '' : 's'} will change
                  </b>
                  <div className="tbl-wrap" style={{ maxHeight: 280, marginTop: 6 }}>
                    <table className="tbl small">
                      <thead>
                        <tr>
                          <th>Item</th>
                          <th className="num">Price</th>
                          <th className="num">Stock</th>
                        </tr>
                      </thead>
                      <tbody>
                        {res.changes.slice(0, 300).map((c) => (
                          <tr key={c.id}>
                            <td className="clip-cell">
                              {c.name}
                              {c.oldName ? <div className="muted">was {c.oldName}</div> : null}
                            </td>
                            <td className="num">
                              {c.oldPrice !== c.newPrice ? (
                                <>
                                  <s className="muted">{c.oldPrice == null ? 'open' : money(c.oldPrice, s)}</s> →{' '}
                                  <b>{c.newPrice == null ? 'open' : money(c.newPrice, s)}</b>
                                </>
                              ) : (
                                <span className="muted">same</span>
                              )}
                            </td>
                            <td className="num">
                              {c.stock.length ? (
                                c.stock.map((x) => (
                                  <div key={x.shop} style={{ color: x.new < x.old ? 'var(--danger)' : undefined }}>
                                    {db.stores.length > 1 ? storeName(db, x.shop) + ': ' : ''}
                                    {x.old} → <b>{x.new}</b>
                                  </div>
                                ))
                              ) : (
                                <span className="muted">same</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {res.changes.length > 300 && <div className="small muted">…and {res.changes.length - 300} more</div>}
                </div>
              )}
              {res.problems.length > 0 && (
                <div className="pay-card">
                  <b>Skipped rows</b>
                  <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {res.problems.slice(0, 100).map((p, i) => (
                      <li key={i}>
                        Row {p.row}: {p.msg}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {res.warnings.length > 0 && (
                <div className="pay-card">
                  <b>Imported with a change</b>
                  <ul className="small" style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {warningGroups(res.warnings).map((g) => (
                      <li key={g.kind}>
                        <b>{g.list.length}</b> item{g.list.length > 1 ? 's' : ''} with {g.text} — e.g.{' '}
                        {g.list
                          .slice(0, 3)
                          .map((w) => `${w.name} (${w.detail})`)
                          .join('; ')}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Modal>
          )
        })()}
      {fromPhoto && (
        <NewItemFromPhoto
          db={db}
          cloud={cloud}
          onClose={() => setFromPhoto(false)}
          onUse={(x) => {
            setFromPhoto(false)
            setEdit({ ...newItem(), ...x })
          }}
        />
      )}
      {edit && (
        <ItemModal
          db={db}
          setDb={setDb}
          user={user}
          item={edit}
          onClose={() => setEdit(null)}
          onSave={save}
          onDelete={canBulk ? () => remove(edit) : null}
          showCost={showCost || posMode}
        />
      )}
    </>
  )
}
