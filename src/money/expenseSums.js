// Expenses (bills the shops pay) and the monthly profit & loss: the sums.
import { toCsv, fmtDate, r2 } from '../core/format'
import { ALL, storeName } from '../core/shops'

export const EXPENSE_CATS = [
  'Rent',
  'Electricity',
  'Water',
  'Internet & phone',
  'Wages & EPF/SOCSO',
  'Repairs & maintenance',
  'Cleaning',
  'Transport & fuel',
  'Shop supplies',
  'Bank & card fees',
  'Licences & tax',
  'Marketing',
  'Other',
]
export const expenseCats = (db) => [...new Set([...(db.settings.expenseCats || []), ...EXPENSE_CATS])]
export const monthRange = (month) => {
  const [y, m] = month.split('-').map(Number)
  return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()]
}
export function expensesIn(db, a, b, storeId) {
  return (db.expenses || []).filter(
    (x) => x.date >= a && x.date < b && (storeId === ALL || !x.storeId || x.storeId === storeId),
  )
}
export function expensesCsv(db, list) {
  return toCsv([
    ['Date', 'Shop', 'Category', 'Paid to', 'Bill no.', 'Paid by', 'Tax', 'Amount', 'Note'],
    ...list.map((x) => [
      fmtDate(x.date),
      x.storeId ? storeName(db, x.storeId) : 'All shops',
      x.category,
      x.vendor,
      x.invoiceNo,
      x.method,
      x.tax || 0,
      x.amount,
      x.note,
    ]),
  ])
}
// Profit & loss
// columns: each shop + shared + total. Shared expenses (no shop) are split by sales.
export function profitLoss(db, rows, expenses, shops) {
  const col = (id) => ({ id, net: 0, cost: 0, receipts: 0, exp: {}, expTotal: 0 })
  const cols = Object.fromEntries(shops.map((s) => [s.id, col(s.id)]))
  for (const r of rows || []) {
    const c = cols[r.storeId]
    if (!c) continue
    c.net = r2(c.net + r.net)
    c.cost = r2(c.cost + r.cost)
    c.receipts += r.receipts
  }
  const salesAll = Object.values(cols).reduce((t, c) => t + c.net, 0)
  const cats = new Set()
  for (const x of expenses) {
    const amt = Number(x.amount) || 0,
      cat = x.category || 'Other'
    cats.add(cat)
    if (x.storeId && cols[x.storeId]) {
      const c = cols[x.storeId]
      c.exp[cat] = r2((c.exp[cat] || 0) + amt)
    } else if (!x.storeId) {
      const list = Object.values(cols)
      const n = list.length || 1
      for (const c of list) c.exp[cat] = r2((c.exp[cat] || 0) + amt * (salesAll > 0 ? c.net / salesAll : 1 / n))
    }
  }
  const out = Object.values(cols).map((c) => {
    c.expTotal = r2(Object.values(c.exp).reduce((t, v) => t + v, 0))
    c.gross = r2(c.net - c.cost)
    c.margin = c.net ? r2((c.gross / c.net) * 100) : 0
    c.profit = r2(c.gross - c.expTotal)
    return c
  })
  const tot = col('total')
  for (const c of out) {
    tot.net = r2(tot.net + c.net)
    tot.cost = r2(tot.cost + c.cost)
    tot.receipts += c.receipts
    for (const [k, v] of Object.entries(c.exp)) tot.exp[k] = r2((tot.exp[k] || 0) + v)
  }
  tot.expTotal = r2(Object.values(tot.exp).reduce((t, v) => t + v, 0))
  tot.gross = r2(tot.net - tot.cost)
  tot.margin = tot.net ? r2((tot.gross / tot.net) * 100) : 0
  tot.profit = r2(tot.gross - tot.expTotal)
  return { cols: out, total: tot, cats: [...cats].sort() }
}
export function plCsv(db, pl) {
  const cols = [...pl.cols, pl.total],
    name = (c) => (c.id === 'total' ? 'All shops' : storeName(db, c.id))
  const line = (l, f) => [l, ...cols.map(f)]
  return toCsv([
    ['', ...cols.map(name)],
    line('Net sales', (c) => c.net),
    line('Cost of goods sold', (c) => c.cost),
    line('Gross profit', (c) => c.gross),
    line('Gross margin %', (c) => c.margin),
    ...pl.cats.map((k) => line('Expense: ' + k, (c) => c.exp[k] || 0)),
    line('Total expenses', (c) => c.expTotal),
    line('Net profit', (c) => c.profit),
  ])
}
