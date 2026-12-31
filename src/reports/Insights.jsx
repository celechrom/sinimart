// Reports beyond the day-to-day: monthly & yearly (full history from the cloud),
// slow-moving stock, and the accounting export.
import { useEffect, useMemo, useState } from 'react'
import { Download, CloudDownload, AlertTriangle, RefreshCw } from 'lucide-react'
import { money, r2, isoDay, toCsv, downloadFile, fmtDate, fmtDT, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { fmtQty } from '../items/units'
import { dailySalesRows, dailySalesCsv, purchaseRows } from './accounting'
import { soldQty, lastSold, daysLeft } from '../stock/salesSpeed'
import { isBundle } from '../stock/stockRules'
import { cloudReport, localSince } from '../core/cloud'
import { expensesCsv, expensesIn, plCsv, profitLoss } from '../money/expenseSums'
import { storeName, ALL } from '../core/shops'
import { can } from '../core/perms'
import { holdsStock } from '../stock/levels'
import { availOf } from '../stock/onTickets'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// daily rows from the cloud, in the same shape as dailySalesRows()
async function cloudDaily(cloud, a, b, storeId) {
  const [days, pays] = await Promise.all([
    cloudReport(cloud, 'sales_daily', a, b, storeId),
    cloudReport(cloud, 'sales_payments', a, b, storeId),
  ])
  const key = (x) => String(x.day).slice(0, 10) + '|' + x.store_id
  const pay = {}
  for (const p of pays) {
    ;(pay[key(p)] ??= {})[p.type] = Number(p.amount)
  }
  return days.map((x) => ({
    day: String(x.day).slice(0, 10),
    storeId: x.store_id,
    receipts: Number(x.receipts),
    gross: Number(x.gross),
    returns: Number(x.returns),
    disc: Number(x.discounts),
    net: Number(x.net),
    rounding: Number(x.rounding),
    total: Number(x.total),
    cost: Number(x.cost),
    pay: pay[key(x)] || {},
  }))
}
export function useDaily(db, cloud, a, b, storeId) {
  const since = localSince(cloud)
  const needCloud = !!cloud?.cfg?.orgId && a < since
  const [st, setSt] = useState({ rows: null, err: null, loading: false, n: 0 })
  useEffect(() => {
    if (!needCloud) return
    let alive = true
    // eslint-disable-next-line react-hooks/set-state-in-effect -- shows "loading" while the cloud is asked
    setSt((x) => ({ ...x, loading: true, err: null }))
    cloudDaily(cloud, a, b, storeId)
      .then((rows) => alive && setSt({ rows, err: null, loading: false }))
      .catch((e) => alive && setSt({ rows: null, err: e.message, loading: false }))
    return () => {
      alive = false
    }
  }, [needCloud, a, b, storeId, st.n]) // eslint-disable-line
  const local = useMemo(
    () =>
      dailySalesRows(
        db,
        db.receipts.filter((r) => r.date >= a && r.date < b && (storeId === ALL || r.storeId === storeId)),
      ),
    [db, a, b, storeId],
  )
  return {
    rows: needCloud ? st.rows : local,
    fromCloud: needCloud,
    loading: st.loading,
    err: st.err,
    retry: () => setSt((x) => ({ ...x, n: x.n + 1 })),
    since,
  }
}

// Monthly & yearly
export function MonthlyReport({ db, user, cloud }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const showProfit = can(db, user, 'bo.viewCost')
  const thisYear = new Date(rightNow()).getFullYear()
  const [year, setYear] = useState(thisYear)
  const a = new Date(year - 1, 0, 1).getTime(),
    b = new Date(year + 1, 0, 1).getTime()
  const { rows, fromCloud, loading, err, retry } = useDaily(db, cloud, a, b, storeId)
  const by = {}
  for (const x of rows || []) {
    const d = new Date(x.day + 'T00:00:00'),
      y = d.getFullYear(),
      mo = d.getMonth()
    const k = y + '-' + mo
    const t = (by[k] ??= { net: 0, cost: 0, receipts: 0, shops: {} })
    t.net += x.net
    t.cost += x.cost
    t.receipts += x.receipts
    t.shops[x.storeId] = (t.shops[x.storeId] || 0) + x.net
  }
  const months = MONTHS.map((name, mo) => ({ name, mo, cur: by[year + '-' + mo], prev: by[year - 1 + '-' + mo] }))
  const total = (y) =>
    months.reduce(
      (acc, x) => {
        const t = y === year ? x.cur : x.prev
        if (t) {
          acc.net += t.net
          acc.cost += t.cost
          acc.receipts += t.receipts
        }
        return acc
      },
      { net: 0, cost: 0, receipts: 0 },
    )
  const T = total(year),
    P = total(year - 1)
  const max = Math.max(1, ...months.map((x) => x.cur?.net || 0))
  const pct = (now, prev) =>
    prev ? `${now >= prev ? '▲' : '▼'} ${Math.abs(Math.round(((now - prev) / Math.abs(prev)) * 100))}%` : '—'
  const exportCsv = () =>
    downloadFile(
      `monthly-${year}-${storeName(db, storeId)}.csv`,
      toCsv([
        [
          'Month',
          ...(storeId === ALL ? db.stores.map((x) => x.name) : []),
          'Net sales',
          ...(showProfit ? ['Cost of goods', 'Gross profit'] : []),
          'Receipts',
          `Net sales ${year - 1}`,
        ],
        ...months.map((x) => [
          `${x.name} ${year}`,
          ...(storeId === ALL ? db.stores.map((st) => r2(x.cur?.shops[st.id] || 0)) : []),
          r2(x.cur?.net || 0),
          ...(showProfit ? [r2(x.cur?.cost || 0), r2((x.cur?.net || 0) - (x.cur?.cost || 0))] : []),
          x.cur?.receipts || 0,
          r2(x.prev?.net || 0),
        ]),
      ]),
    )
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {[thisYear - 2, thisYear - 1, thisYear].map((y) => (
            <button key={y} className={year === y ? 'on' : ''} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        {fromCloud && (
          <span className="small muted">
            <CloudDownload size={14} /> full history from the cloud
          </span>
        )}
        <button className="btn" onClick={exportCsv} disabled={!rows}>
          <Download size={16} />
          Export
        </button>
      </div>
      {!fromCloud && db.receipts.length > 0 && cloud && !cloud.cfg?.orgId && (
        <div className="muted small" style={{ marginBottom: 8 }}>
          Showing the sales saved on this device.
        </div>
      )}
      {err && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <AlertTriangle size={16} />
          {err}
          <button className="btn sm" onClick={retry}>
            <RefreshCw size={14} />
            Try again
          </button>
        </div>
      )}
      {loading && <div className="muted">Loading from the cloud…</div>}
      <div className="card kpis">
        <div className="kpi">
          <div className="l">Net sales {year}</div>
          <div className="v">{m(T.net)}</div>
          <div className="small muted">
            {m(P.net)} in {year - 1}{' '}
            <span className={'delta ' + (T.net >= P.net ? 'up' : 'down')}>{pct(T.net, P.net)}</span>
          </div>
        </div>
        {showProfit && (
          <div className="kpi">
            <div className="l">Gross profit {year}</div>
            <div className="v">{m(T.net - T.cost)}</div>
            <div className="small muted">{T.net ? Math.round((1 - T.cost / T.net) * 100) : 0}% margin</div>
          </div>
        )}
        <div className="kpi">
          <div className="l">Receipts</div>
          <div className="v">{T.receipts.toLocaleString()}</div>
          <div className="small muted">avg {m(T.receipts ? T.net / T.receipts : 0)}</div>
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Month</th>
              {storeId === ALL &&
                db.stores.map((x) => (
                  <th key={x.id} className="num hide-sm">
                    {x.name.replace(/^sini mart /i, '')}
                  </th>
                ))}
              <th className="num">Net sales</th>
              {showProfit && <th className="num hide-sm">Gross profit</th>}
              <th className="num hide-sm">Receipts</th>
              <th className="num">vs {year - 1}</th>
              <th style={{ width: '22%' }} className="hide-sm" />
            </tr>
          </thead>
          <tbody>
            {months.map((x) => (
              <tr key={x.mo}>
                <td>{x.name}</td>
                {storeId === ALL &&
                  db.stores.map((st) => (
                    <td key={st.id} className="num hide-sm">
                      {x.cur?.shops[st.id] ? m(x.cur.shops[st.id]) : '—'}
                    </td>
                  ))}
                <td className="num">
                  <b>{x.cur ? m(x.cur.net) : '—'}</b>
                </td>
                {showProfit && <td className="num hide-sm">{x.cur ? m(x.cur.net - x.cur.cost) : '—'}</td>}
                <td className="num hide-sm">{x.cur?.receipts || '—'}</td>
                <td className="num">
                  <span className={'delta ' + ((x.cur?.net || 0) >= (x.prev?.net || 0) ? 'up' : 'down')}>
                    {x.cur && x.prev ? pct(x.cur.net, x.prev.net) : '—'}
                  </span>
                </td>
                <td className="hide-sm">
                  <div className="minibar">
                    <i style={{ width: ((x.cur?.net || 0) / max) * 100 + '%' }} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

// Slow-moving stock
export function SlowMovers({ db, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const showCost = can(db, user, 'bo.viewCost')
  const [filter, setFilter] = useState('30')
  const [sort, setSort] = useState('value')
  const first = db.stockMoves.reduce((a, x) => (x.date < a ? x.date : a), rightNow())
  const history = Math.min(90, Math.max(1, Math.round((rightNow() - first) / 86400000)))
  const rows = db.items
    .filter((i) => holdsStock(i) && !isBundle(i))
    .map((i) => {
      const stock = availOf(db, i, storeId)
      const s30 = soldQty(db, i.id, storeId, 30),
        s90 = soldQty(db, i.id, storeId, 90)
      const last = lastSold(db, i.id, storeId)
      const idle = last ? Math.floor((rightNow() - last) / 86400000) : null
      return {
        i,
        stock,
        s30,
        s90,
        last,
        idle,
        value: r2(Math.max(0, stock) * (i.cost || 0)),
        left: daysLeft(stock, s30, 30),
      }
    })
    .filter(
      (x) =>
        x.stock > 0 &&
        (filter === 'all' ||
          (filter === 'cover'
            ? x.left == null || x.left > 90
            : x.idle == null
              ? history >= Number(filter)
              : x.idle >= Number(filter))),
    )
    .sort((a, b) =>
      sort === 'value'
        ? b.value - a.value
        : sort === 'idle'
          ? (b.idle ?? 1e9) - (a.idle ?? 1e9)
          : (b.left ?? 1e9) - (a.left ?? 1e9),
    )
  const tied = r2(rows.reduce((a, x) => a + x.value, 0))
  return (
    <>
      <div className="toolbar">
        <div className="seg">
          {[
            ['30', 'No sale 30+ days'],
            ['60', '60+ days'],
            ['90', '90+ days'],
            ['cover', 'Over 90 days of stock'],
            ['all', 'All items'],
          ].map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
        <select aria-label="Sort by" className="input" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="value">Most money tied up</option>
          <option value="idle">Longest without a sale</option>
          <option value="left">Most days of stock</option>
        </select>
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              `slow-moving-${storeName(db, storeId)}.csv`,
              toCsv([
                [
                  'Item',
                  'In stock',
                  ...(showCost ? ['Stock value at cost'] : []),
                  'Sold 30 days',
                  'Sold 90 days',
                  'Last sold',
                  'Days of stock left',
                ],
                ...rows.map((x) => [
                  x.i.name,
                  x.stock,
                  ...(showCost ? [x.value] : []),
                  x.s30,
                  x.s90,
                  x.last ? isoDay(x.last) : `over ${history} days`,
                  x.left ?? 'not selling',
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
          <div className="l">Items in this list · {storeName(db, storeId)}</div>
          <div className="v">{rows.length}</div>
        </div>
        {showCost && (
          <div className="kpi">
            <div className="l">Money tied up in them (cost)</div>
            <div className="v">{m(tied)}</div>
          </div>
        )}
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">In stock</th>
              {showCost && <th className="num">Value</th>}
              <th className="num hide-sm">Sold 30d</th>
              <th className="num hide-sm">Sold 90d</th>
              <th className="num">Last sold</th>
              <th className="num">Stock lasts</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 500).map((x) => (
              <tr key={x.i.id}>
                <td>{x.i.name}</td>
                <td className="num">{fmtQty(x.i, x.stock)}</td>
                {showCost && <td className="num">{m(x.value)}</td>}
                <td className="num hide-sm">{x.s30}</td>
                <td className="num hide-sm">{x.s90}</td>
                <td className="num">
                  {x.last ? `${x.idle} days ago` : <span className="muted">over {history} days</span>}
                </td>
                <td className="num" style={{ color: x.left == null || x.left > 90 ? 'var(--danger)' : undefined }}>
                  {x.left == null ? 'not selling' : x.left + ' days'}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted">
                  Nothing here — everything is selling
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Based on sales in the last {history} days at {storeName(db, storeId)}. Ideas: put slow items on a promotion
        (Items → Promotions), move them to a shop where they sell (Transfers), or stop re-ordering.
      </div>
    </>
  )
}

// Accounting export
export function AccountingExport({ db, cloud }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const now = new Date(rightNow())
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const [y, mo] = month.split('-').map(Number)
  const a = new Date(y, mo - 1, 1).getTime(),
    b = new Date(y, mo, 1).getTime()
  const { rows, fromCloud, loading, err, retry } = useDaily(db, cloud, a, b, storeId)
  const inShop = (id) => storeId === ALL || id === storeId
  const purchases = purchaseRows(db, a, b, storeId)
  const cash = db.shifts
    .filter((sh) => inShop(sh.storeId))
    .flatMap((sh) => sh.moves.filter((x) => x.at >= a && x.at < b).map((x) => ({ ...x, storeId: sh.storeId })))
  const credit = (db.creditTx || []).filter((t) => t.at >= a && t.at < b && (!t.storeId || inShop(t.storeId)))
  const vouchersSold = (db.vouchers || []).filter(
    (v) => v.issuedAt >= a && v.issuedAt < b && (!v.storeId || inShop(v.storeId)),
  )
  const vouchersUsed = (db.voucherTx || []).filter((t) => t.at >= a && t.at < b && (!t.storeId || inShop(t.storeId)))
  const tag = `${month}-${storeId === ALL ? 'all-shops' : storeName(db, storeId).replace(/\s+/g, '-').toLowerCase()}`
  const sum = (list, f) => r2(list.reduce((acc, x) => acc + f(x), 0))
  const tot = rows
    ? {
        net: sum(rows, (x) => x.net),
        total: sum(rows, (x) => x.total),
        cost: sum(rows, (x) => x.cost),
        receipts: sum(rows, (x) => x.receipts),
      }
    : null
  const files = [
    [
      'Daily sales',
      'One line per day per shop: gross, returns, discounts, net, each payment type, cost and profit',
      () => downloadFile(`sales-${tag}.csv`, dailySalesCsv(db, rows || [])),
      !rows,
    ],
    [
      'Purchases',
      'Stock received from suppliers (scanned invoices and purchase orders)',
      () =>
        downloadFile(
          `purchases-${tag}.csv`,
          toCsv([
            ['Date', 'Shop', 'Supplier', 'Invoice / PO', 'Source', 'Amount'],
            ...purchases.map((x) => [x.date, storeName(db, x.storeId), x.supplier, x.ref, x.source, x.amount]),
          ]),
        ),
      false,
    ],
    [
      'Cash in / out',
      'Pay-ins and pay-outs from the cash drawer (supplier payments, top ups, voucher sales)',
      () =>
        downloadFile(
          `cash-movements-${tag}.csv`,
          toCsv([
            ['Date & time', 'Shop', 'In / out', 'Amount', 'Note', 'By'],
            ...cash.map((x) => [
              fmtDT(x.at),
              storeName(db, x.storeId),
              x.kind === 'in' ? 'In' : 'Out',
              x.kind === 'in' ? x.amount : -x.amount,
              x.note,
              db.employees.find((e) => e.id === x.by)?.name || '',
            ]),
          ]),
        ),
      false,
    ],
    [
      'Credit & prepaid',
      'Customer accounts: sales on credit, payments and top ups',
      () =>
        downloadFile(
          `customer-accounts-${tag}.csv`,
          toCsv([
            ['Date & time', 'Shop', 'Customer', 'Type', 'Receipt', 'Method', 'Amount'],
            ...credit.map((t) => [
              fmtDT(t.at),
              t.storeId ? storeName(db, t.storeId) : '',
              db.customers.find((c) => c.id === t.customerId)?.name || '',
              t.type === 'payment' ? (t.note === 'Top up' ? 'Top up' : 'Payment') : 'Credit sale',
              t.receiptNo || '',
              t.method || '',
              t.type === 'payment' ? -t.amount : t.amount,
            ]),
          ]),
        ),
      false,
    ],
    [
      'Expenses',
      'Bills paid: rent, utilities, wages, repairs… (Money → Expenses)',
      () => downloadFile(`expenses-${tag}.csv`, expensesCsv(db, expensesIn(db, a, b, storeId))),
      !expensesIn(db, a, b, storeId).length,
    ],
    [
      'Profit & loss',
      'Net sales, cost of goods, gross profit, expenses and net profit per shop',
      () =>
        downloadFile(
          `profit-and-loss-${tag}.csv`,
          plCsv(db, profitLoss(db, rows, expensesIn(db, a, b, ALL), db.stores)),
        ),
      !rows,
    ],
    [
      'Gift vouchers',
      'Vouchers sold (money owed to customers) and vouchers spent',
      () =>
        downloadFile(
          `gift-vouchers-${tag}.csv`,
          toCsv([
            ['Date & time', 'Shop', 'Voucher', 'Type', 'Paid by', 'Receipt', 'Amount'],
            ...vouchersSold.map((v) => [
              fmtDT(v.issuedAt),
              v.storeId ? storeName(db, v.storeId) : '',
              v.code,
              v.paid ? 'Sold' : 'Free',
              v.method,
              '',
              v.paid ? v.value : 0,
            ]),
            ...vouchersUsed.map((t) => [
              fmtDT(t.at),
              t.storeId ? storeName(db, t.storeId) : '',
              (db.vouchers || []).find((v) => v.id === t.voucherId)?.code || '',
              t.amount < 0 ? 'Spent' : 'Refunded to voucher',
              '',
              t.receiptNo || '',
              -t.amount,
            ]),
          ]),
        ),
      false,
    ],
  ]
  return (
    <div style={{ maxWidth: 860 }}>
      <div className="toolbar">
        <input
          aria-label="Month"
          className="input"
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <span className="muted">{storeName(db, storeId)}</span>
        {fromCloud && (
          <span className="small muted">
            <CloudDownload size={14} /> sales from the cloud
          </span>
        )}
      </div>
      {err && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <AlertTriangle size={16} />
          {err}
          <button className="btn sm" onClick={retry}>
            <RefreshCw size={14} />
            Try again
          </button>
        </div>
      )}
      {loading && <div className="muted">Loading from the cloud…</div>}
      {tot && (
        <div className="card kpis">
          <div className="kpi">
            <div className="l">Net sales {fmtDate(a).slice(3)}</div>
            <div className="v">{m(tot.net)}</div>
          </div>
          <div className="kpi">
            <div className="l">Collected</div>
            <div className="v">{m(tot.total)}</div>
          </div>
          <div className="kpi">
            <div className="l">Purchases</div>
            <div className="v">{m(sum(purchases, (x) => x.amount))}</div>
          </div>
          <div className="kpi">
            <div className="l">Receipts</div>
            <div className="v">{tot.receipts}</div>
          </div>
        </div>
      )}
      <div className="card">
        {files.map(([t, d, fn, dis]) => (
          <div key={t} className="list-item" style={{ cursor: 'default' }}>
            <div className="grow">
              <b>{t}</b>
              <div className="small muted">{d}</div>
            </div>
            <button className="btn" disabled={dis} onClick={fn}>
              <Download size={16} />
              CSV
            </button>
          </div>
        ))}
      </div>
      <div className="muted small">
        CSV files open in Excel and import into AutoCount, SQL Account, Xero and most accounting software (map the
        columns once). Purchases, cash, credit and voucher lists come from this device's history
        {localSince(cloud) ? ` (last ${cloud.cfg.retentionDays || 90} days)` : ''}.
      </div>
    </div>
  )
}
