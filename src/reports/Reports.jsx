import { useState, useMemo, useDeferredValue } from 'react'
import { Download, ArrowUpDown } from 'lucide-react'
import { money, r2, toCsv, downloadFile } from '../core/format'
import { useStore } from '../core/store'
import { SearchBox } from '../core/ui'
import { useMore } from '../core/more'
import { useRange, filterReceipts, Delta } from './reportkit'
import { storeName } from '../core/shops'
import { can } from '../core/perms'

// a column heading that sorts the table: sort = [column, 1 up | -1 down]
const SortHead = ({ sort, setSort, k, children, num }) => (
  <th className={num ? 'num' : ''} aria-sort={sort[0] === k ? (sort[1] > 0 ? 'ascending' : 'descending') : undefined}>
    <button className="th-sort" onClick={() => setSort([k, sort[0] === k ? -sort[1] : -1])}>
      {children} {sort[0] === k && <ArrowUpDown size={11} />}
    </button>
  </th>
)
// Sales by item
export function SalesByItem({ db, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const range = useRange('30')
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState(['net', -1])
  const showCost = can(db, user, 'bo.viewCost')
  // looked up once per line, so keep them by id instead of searching the whole item list each time
  const itemById = useMemo(() => new Map(db.items.map((i) => [i.id, i])), [db.items])
  const agg = (recs) => {
    const by = {}
    for (const r of recs) {
      for (const l of r.lines) {
        const k = l.itemId || l.name
        const it = itemById.get(l.itemId)
        const parent = it?.parentId ? itemById.get(it.parentId) : null
        by[k] ??= {
          name: (it && !l.unitQty ? it.name : null) || l.name,
          cat: (parent || it)?.categoryId || null,
          sku: it?.sku || '',
          qty: 0,
          gross: 0,
          disc: 0,
          net: 0,
          cost: 0,
        }
        const x = by[k]
        // each line carries its own sign: refunds and items brought back in an exchange are negative
        // quantities in the unit stock is counted in: a carton of 24 counts as 24
        x.qty = r2(x.qty + l.qty * (l.unitQty || 1))
        x.gross += l.gross
        x.disc += l.discountTotal || 0
        x.net += l.net ?? l.gross
        x.cost += (l.cost || 0) * l.qty
      }
    }
    return by
  }
  // added up once for the dates and shop chosen — not again for every letter typed in the search box
  const [cur, prev] = useMemo(
    () => [
      agg(filterReceipts(db, range, storeId)),
      agg(filterReceipts(db, { ...range, a: range.prevA, b: range.prevB }, storeId)),
    ],
    [db.receipts, itemById, storeId, range.a, range.b, range.prevA, range.prevB, range.label], // eslint-disable-line react-hooks/exhaustive-deps
  )
  let rows = Object.entries(cur).map(([k, x]) => ({
    k,
    ...x,
    profit: x.net - x.cost,
    margin: x.net ? (1 - x.cost / x.net) * 100 : 0,
    prevNet: prev[k]?.net || 0,
  }))
  if (cat !== 'all') rows = rows.filter((x) => x.cat === cat)
  // search by name, words in any order; the totals above then say how much of it was sold
  // the box shows each letter at once; the list follows a moment later, so typing never waits for it
  const typed = useDeferredValue(q)
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length) rows = rows.filter((x) => words.every((w) => x.name.toLowerCase().includes(w)))
  rows.sort((a, b) => (a[sort[0]] > b[sort[0]] ? 1 : a[sort[0]] < b[sort[0]] ? -1 : 0) * sort[1])
  const tot = rows.reduce((a, x) => ({ qty: a.qty + x.qty, net: a.net + x.net, profit: a.profit + x.profit }), {
    qty: 0,
    net: 0,
    profit: 0,
  })
  const catName = (id) => db.categories.find((c) => c.id === id)?.name || '—'
  // the first 100 rows are drawn; more come as the list is scrolled (totals and Export always cover every row)
  const [shown, more] = useMore(rows, [typed, cat, sort.join(), storeId, range.label].join('|'))
  return (
    <>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} ph="Item name" name="Search by item name" />
        {range.ui}
        <select aria-label="Category" className="input" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>
          {db.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              `sales-by-item-${storeName(db, storeId)}-${range.label}.csv`,
              toCsv([
                [
                  'Item',
                  'SKU',
                  'Category',
                  'Qty sold',
                  'Gross sales',
                  'Discounts',
                  'Net sales',
                  ...(showCost ? ['Cost of goods', 'Gross profit', 'Margin %'] : []),
                ],
                ...rows.map((x) => [
                  x.name,
                  x.sku,
                  catName(x.cat),
                  x.qty,
                  r2(x.gross),
                  r2(x.disc),
                  r2(x.net),
                  ...(showCost ? [r2(x.cost), r2(x.profit), x.margin.toFixed(1)] : []),
                ]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </div>
      <div className="card kpis">
        <div className="kpi">
          <div className="l">Items sold</div>
          <div className="v">{r2(tot.qty)}</div>
        </div>
        <div className="kpi">
          <div className="l">Net sales</div>
          <div className="v">{m(tot.net)}</div>
        </div>
        {showCost && (
          <div className="kpi">
            <div className="l">Gross profit</div>
            <div className="v">{m(tot.profit)}</div>
          </div>
        )}
        <div className="kpi">
          <div className="l">Different items</div>
          <div className="v">{rows.length}</div>
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <SortHead sort={sort} setSort={setSort} k="name">
                Item
              </SortHead>
              <th className="hide-sm">Category</th>
              <SortHead sort={sort} setSort={setSort} k="qty" num>
                Qty
              </SortHead>
              <SortHead sort={sort} setSort={setSort} k="net" num>
                Net sales
              </SortHead>
              <th className="num hide-sm">vs prev.</th>
              {showCost && (
                <>
                  <SortHead sort={sort} setSort={setSort} k="profit" num>
                    Profit
                  </SortHead>
                  <SortHead sort={sort} setSort={setSort} k="margin" num>
                    Margin
                  </SortHead>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((x) => (
              <tr key={x.k}>
                <td>{x.name}</td>
                <td className="hide-sm muted">{catName(x.cat)}</td>
                <td className="num">{x.qty}</td>
                <td className="num">{m(x.net)}</td>
                <td className="num hide-sm">
                  <Delta now={x.net} prev={x.prevNet} />
                </td>
                {showCost && (
                  <>
                    <td className="num">{m(x.profit)}</td>
                    <td className="num">{x.margin.toFixed(0)}%</td>
                  </>
                )}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted">
                  {words.length ? `No sales of “${typed.trim()}” in this period` : 'No sales in this period'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {more}
      </div>
    </>
  )
}

// Discounts report
export function DiscountsReport({ db }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const range = useRange('30')
  const recs = filterReceipts(db, range, storeId).filter((r) => r.type === 'sale')
  const by = {}
  for (const r of recs) {
    for (const id of r.discountIds || []) {
      by[id] ??= { n: 0, amt: 0 }
      by[id].n++
    }
    if (r.pointsRedeemed) {
      by.points ??= { n: 0, amt: 0 }
      by.points.n++
      by.points.amt += r.pointsRedeemed * (s.pointValue || 0.01)
    }
  }
  // spread receipt discount amount over its ticket discounts (line discounts are shown in total)
  for (const r of recs) {
    const ids = r.discountIds || []
    const pts = r.pointsRedeemed ? r.pointsRedeemed * (s.pointValue || 0.01) : 0
    const rest = Math.max(0, r.discountTotal - pts)
    if (ids.length) for (const id of ids) by[id].amt += rest / ids.length
    else if (rest > 0) {
      by.line ??= { n: 0, amt: 0 }
      by.line.n++
      by.line.amt += rest
    }
  }
  const name = (id) =>
    id === 'points'
      ? 'Loyalty points redeemed'
      : id === 'line'
        ? 'Item discounts'
        : db.discounts.find((d) => d.id === id)?.name || 'Deleted discount'
  const rows = Object.entries(by)
    .map(([id, x]) => ({ id, ...x }))
    .sort((a, b) => b.amt - a.amt)
  return (
    <>
      <div className="toolbar">
        {range.ui}
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              `discounts-${range.label}.csv`,
              toCsv([['Discount', 'Times applied', 'Amount'], ...rows.map((x) => [name(x.id), x.n, r2(x.amt)])]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Discount</th>
              <th className="num">Times applied</th>
              <th className="num">Amount discounted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((x) => (
              <tr key={x.id}>
                <td>{name(x.id)}</td>
                <td className="num">{x.n}</td>
                <td className="num">{m(x.amt)}</td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={3} className="muted">
                  No discounts given in this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  )
}
