import { MoneyInput } from '../core/MoneyInput'
// Back Office → Bulk pricing.
import { useState } from 'react'
import { TrendingUp } from 'lucide-react'
import { logAudit } from '../core/audit'
import { money, MAX_PRICE, r2, fmtDT } from '../core/format'
import { useStore } from '../core/store'
import { askConfirm, toast } from '../core/ui'
import { matchesText, priceOf } from './catalog'
import { roundPrice, recordPrice } from './priceHistory'
import { supplierIdsOf } from '../stock/supplierItems'
import { ALL, storeName } from '../core/shops'
import { byId } from '../core/lookup'

// Bulk pricing + cost-increase alerts
export function BulkPricing({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [cat, setCat] = useState('all'),
    [sup, setSup] = useState('all'),
    [q, setQ] = useState('')
  const [method, setMethod] = useState('percent'),
    [val, setVal] = useState(5),
    [rnd, setRnd] = useState(s.priceRounding || '0.10')
  const [target, setTarget] = useState(storeId === ALL ? 'base' : storeId)
  const [picked, setPicked] = useState({})
  const alerts = (db.priceAlerts || []).filter((a) => byId(db.items).has(a.id))
  const items = db.items.filter(
    (i) =>
      !i.hasVariants &&
      i.price != null &&
      (cat === 'all' || i.categoryId === cat || byId(db.items).get(i.parentId)?.categoryId === cat) &&
      (sup === 'all' || supplierIdsOf(db, i).includes(sup)) &&
      matchesText(i, q),
  )
  const cur = (i) => (target === 'base' ? i.price : priceOf(i, target))
  // the number is checked first; a price never becomes 0, negative, NaN or endless
  const v = Number(val)
  const valErr =
    val === '' || !isFinite(v)
      ? 'Type a number'
      : method === 'percent'
        ? v < -90 || v > 500
          ? 'Between -90 and +500 %'
          : ''
        : method === 'amount'
          ? Math.abs(v) > 1000
            ? `At most ${s.currency} 1,000 up or down`
            : ''
          : method === 'margin'
            ? v < 0 || v >= 90
              ? 'Margin from 0 to 89 %'
              : ''
            : v <= 0
              ? 'More than 0'
              : v > MAX_PRICE
                ? 'Too big'
                : ''
  const newPrice = (i) => {
    const p = cur(i)
    const n =
      method === 'percent'
        ? p * (1 + v / 100)
        : method === 'amount'
          ? p + v
          : method === 'margin'
            ? i.cost
              ? i.cost / (1 - v / 100)
              : p
            : v
    const out = roundPrice(n, rnd)
    return isFinite(out) && out > 0 && out <= MAX_PRICE ? r2(out) : null
  }
  const all = valErr ? [] : items.map((i) => ({ i, old: cur(i), now: newPrice(i) }))
  const bad = all.filter((r) => r.now == null)
  const rows = all.filter((r) => r.now != null && Math.abs(r.now - r.old) > 0.004)
  const sel = rows.filter((r) => picked[r.i.id] !== false)
  const below = sel.filter((r) => r.i.cost > 0 && r.now < r.i.cost)
  const drop = sel.filter((r) => r.now < r.old).sort((a, b) => (b.old - b.now) / b.old - (a.old - a.now) / a.old)[0]
  const last = db.lastBulkPrice
  const confirmApply = async () => {
    const msg = (
      <>
        <b>
          Change {sel.length} price{sel.length === 1 ? '' : 's'}?
        </b>
        {below.length > 0 && (
          <p style={{ color: 'var(--danger)' }}>
            {below.length} item{below.length === 1 ? '' : 's'} would sell below cost (e.g. {below[0].i.name}: cost{' '}
            {m(below[0].i.cost)}, new price {m(below[0].now)}).
          </p>
        )}
        {drop && (
          <p>
            Biggest drop: {drop.i.name} {m(drop.old)} → {m(drop.now)} ({Math.round((1 - drop.now / drop.old) * 100)}%
            less).
          </p>
        )}
        <p className="muted small">You can undo this change straight after.</p>
      </>
    )
    if (await askConfirm(msg, { ok: below.length ? 'CHANGE ANYWAY' : 'CHANGE PRICES' })) apply(sel, 'Bulk update')
  }
  const undo = async () => {
    if (!last) return
    if (
      !(await askConfirm(
        <>
          <b>Undo the last bulk change?</b>
          <p>
            {last.list.length} price{last.list.length === 1 ? '' : 's'} from {fmtDT(last.at)} go back. Prices changed
            again since then are left alone.
          </p>
        </>,
        { ok: 'UNDO' },
      ))
    )
      return
    let n = 0
    setDb((d) => {
      const b = d.lastBulkPrice
      if (!b) return d
      for (const x of b.list) {
        const it = d.items.find((y) => y.id === x.id)
        if (!it) continue
        const nowP = x.storeId ? it.priceBy?.[x.storeId] : it.price
        if (Math.abs((nowP ?? -1) - x.now) > 0.004) continue
        if (x.storeId) {
          it.priceBy = it.priceBy || {}
          if (x.old == null) delete it.priceBy[x.storeId]
          else it.priceBy[x.storeId] = x.old
        } else it.price = x.old
        recordPrice(d, {
          itemId: it.id,
          field: 'price',
          old: x.now,
          value: x.old ?? it.price,
          by: user.id,
          source: 'Undo bulk update',
          ...(x.storeId ? { storeId: x.storeId } : {}),
        })
        n++
      }
      logAudit(d, {
        type: 'bulk_price_undo',
        employeeId: user.id,
        detail: `${n} of ${b.list.length} prices put back`,
        amount: 0,
      })
      delete d.lastBulkPrice
      return d
    })
    toast(`Undone — ${n} price${n === 1 ? '' : 's'} put back`)
  }
  const apply = (list, source) => {
    setDb((d) => {
      if (source !== 'alert')
        d.lastBulkPrice = {
          at: Date.now(),
          by: user.id,
          list: list.map(({ i, now }) => {
            const it = d.items.find((x) => x.id === i.id)
            const sid = target === 'base' ? null : target
            return { id: i.id, now, storeId: sid, old: sid ? (it?.priceBy?.[sid] ?? null) : it?.price }
          }),
        }
      if (source !== 'alert')
        logAudit(d, {
          type: 'bulk_price',
          employeeId: user.id,
          detail: `${list.length} prices (${target === 'base' ? 'all shops' : storeName(d, target)})`,
          amount: 0,
        })
      for (const { i, now } of list) {
        const it = d.items.find((x) => x.id === i.id)
        if (!it) continue
        if (target === 'base' || source === 'alert') {
          recordPrice(d, { itemId: it.id, field: 'price', old: it.price, value: now, by: user.id, source })
          it.price = now
        } else {
          it.priceBy = it.priceBy || {}
          recordPrice(d, {
            itemId: it.id,
            field: 'price',
            old: priceOf(it, target),
            value: now,
            by: user.id,
            source,
            storeId: target,
          })
          it.priceBy[target] = now
        }
        if (source === 'alert') d.priceAlerts = (d.priceAlerts || []).filter((a) => a.id !== it.id)
      }
      return d
    })
    toast(`${list.length} price${list.length > 1 ? 's' : ''} updated — new tags are in Price tags → "Prices changed"`)
  }
  return (
    <>
      {alerts.length > 0 && (
        <div className="card card-pad" style={{ borderLeft: '4px solid var(--warn)' }}>
          <h4>
            <TrendingUp size={16} color="var(--warn)" /> Cost went up on {alerts.length} item
            {alerts.length > 1 ? 's' : ''}
          </h4>
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Old cost</th>
                <th className="num">New cost</th>
                <th className="num">Price</th>
                <th className="num">Margin now</th>
                <th className="num">Suggested</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {alerts.map((a) => {
                const it = byId(db.items).get(a.id)
                return (
                  <tr key={a.id}>
                    <td>{it?.name}</td>
                    <td className="num">{m(a.oldCost)}</td>
                    <td className="num" style={{ color: 'var(--danger)' }}>
                      {m(a.newCost)}
                    </td>
                    <td className="num">{m(it?.price)}</td>
                    <td className="num">{it?.price ? Math.round((1 - a.newCost / it.price) * 100) : 0}%</td>
                    <td className="num">
                      <b>{m(a.suggested)}</b>
                    </td>
                    <td className="right">
                      <button className="btn sm primary" onClick={() => apply([{ i: it, now: a.suggested }], 'alert')}>
                        Use
                      </button>{' '}
                      <button
                        className="btn sm ghost"
                        onClick={() =>
                          setDb((d) => {
                            d.priceAlerts = d.priceAlerts.filter((x) => x.id !== a.id)
                            return d
                          })
                        }
                      >
                        Keep price
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="small muted">
            Suggested prices keep at least your target margin of {s.targetMargin}% (Settings).
          </div>
        </div>
      )}
      <div className="card card-pad">
        <h4>Change many prices at once</h4>
        <div className="toolbar">
          <select aria-label="Category" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">All categories</option>
            {db.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select aria-label="Supplier" className="input" value={sup} onChange={(e) => setSup(e.target.value)}>
            <option value="all">All suppliers</option>
            {db.suppliers.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
          <input
            className="input"
            aria-label="Search items by name"
            placeholder="Name contains…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            aria-label="Which price to change"
            className="input"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="base">Normal price (all shops)</option>
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                Shop price: {x.name}
              </option>
            ))}
          </select>
        </div>
        <div className="toolbar">
          <div className="seg">
            {[
              ['percent', '+/- %'],
              ['amount', `+/- ${s.currency}`],
              ['margin', 'Target margin %'],
              ['set', 'Set price'],
            ].map(([k, l]) => (
              <button key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>
                {l}
              </button>
            ))}
          </div>
          <MoneyInput
            off={method === 'percent' || method === 'margin'}
            className="input"
            style={{ width: 100 }}
            aria-label="Change by"
            aria-invalid={!!valErr}
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
          <select aria-label="Rounding" className="input" value={rnd} onChange={(e) => setRnd(e.target.value)}>
            <option value="none">No rounding</option>
            <option value="0.05">Round up to 0.05</option>
            <option value="0.10">Round up to 0.10</option>
            <option value="0.50">Round up to 0.50</option>
            <option value=".90">End in .90</option>
            <option value=".99">End in .99</option>
          </select>
          <div style={{ flex: 1 }} />
          {(valErr || !sel.length) && <span className="why">{valErr || 'No price would change'}</span>}
          <button className="btn primary" disabled={!!valErr || !sel.length} onClick={confirmApply}>
            APPLY TO {sel.length}
          </button>
        </div>
        {valErr && (
          <div className="field-err" style={{ marginBottom: 8 }}>
            {valErr}
          </div>
        )}
        {bad.length > 0 && (
          <div className="rv-warn red">
            {bad.length} item{bad.length === 1 ? '' : 's'} would drop to {s.currency} 0 or less — left out.
          </div>
        )}
        {below.length > 0 && (
          <div className="rv-warn">
            {below.length} ticked item{below.length === 1 ? '' : 's'} would sell below cost.
          </div>
        )}
        {last && (
          <div className="row small" style={{ marginBottom: 8 }}>
            <span className="muted">
              Last bulk change: {last.list.length} price{last.list.length === 1 ? '' : 's'}, {fmtDT(last.at)}
            </span>
            <button className="btn sm ghost" onClick={undo}>
              Undo it
            </button>
          </div>
        )}
        <div className="tbl-wrap" style={{ maxHeight: 420 }}>
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ width: 30 }} />
                <th>Item</th>
                <th className="num">Cost</th>
                <th className="num">Now</th>
                <th className="num">New</th>
                <th className="num">New margin</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 300).map(({ i, old, now }) => (
                <tr key={i.id}>
                  <td>
                    <label className="tick">
                      <input
                        aria-label={'Include ' + i.name}
                        type="checkbox"
                        checked={picked[i.id] !== false}
                        onChange={(e) => setPicked({ ...picked, [i.id]: e.target.checked })}
                        style={{ accentColor: 'var(--brand)' }}
                      />
                    </label>
                  </td>
                  <td>{i.name}</td>
                  <td className="num">{m(i.cost)}</td>
                  <td className="num">{m(old)}</td>
                  <td className="num">
                    <b style={{ color: now > old ? 'var(--ok)' : 'var(--danger)' }}>{m(now)}</b>
                  </td>
                  <td className="num">{now ? Math.round((1 - i.cost / now) * 100) : 0}%</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No price would change with these settings
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
