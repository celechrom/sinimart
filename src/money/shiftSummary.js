// The cash drawer of a shift: expected cash and the shift report.
import { r2, money, fmtDT } from '../core/format'
import { storeName } from '../core/model'
import { tillName } from '../core/shifts'
import { isCashPay } from './payKinds'

// The cash the owner leaves in the drawer for the next shift (Settings → "Usual starting cash"; RM 50 until it is set).
export const usualFloat = (settings) => {
  const v = settings?.floatCash
  const n = Number(v)
  return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? n : 50
}
// Does a new shift's starting cash need a manager? The owner collects the takings after a shift, so starting with 0 or with the usual
// float is normal and never questioned. Any other amount must match what the last shift counted (within RM 2), or a manager approves it.
export function floatDiffers(start, lastCount, usual) {
  const s = Number(start) || 0
  if (s === 0 || Math.abs(s - usual) < 0.005) return false
  return Math.abs(s - (Number(lastCount) || 0)) > 2
}

// Shift summary (cash drawer)
export const DENOMS = [100, 50, 20, 10, 5, 1, 0.5, 0.2, 0.1, 0.05]
export function summarizeShift(db, sh) {
  const rec = db.receipts.filter((r) => r.shiftId === sh.id)
  const cashOf = (r) => r.payments.filter((p) => isCashPay(db.settings, p.type)).reduce((a, p) => a + p.amount, 0)
  // cash in vs cash given back (a return without a receipt is a sale with negative cash: it is a refund)
  const cashSales = r2(rec.reduce((a, r) => a + Math.max(0, cashOf(r)), 0))
  const cashRefunds = r2(rec.reduce((a, r) => a + Math.max(0, -cashOf(r)), 0))
  const payIn = r2(sh.moves.filter((x) => x.kind === 'in').reduce((a, x) => a + x.amount, 0))
  const payOut = r2(sh.moves.filter((x) => x.kind === 'out').reduce((a, x) => a + x.amount, 0))
  const expected = r2(sh.startCash + cashSales - cashRefunds + payIn - payOut)
  const byPay = {}
  for (const r of rec) for (const p of r.payments) byPay[p.type] = r2((byPay[p.type] || 0) + p.amount)
  const net = r2(rec.reduce((a, r) => a + r.subtotal - r.discountTotal, 0))
  const gross = r2(
    rec
      .filter((r) => r.type === 'sale')
      .reduce((a, r) => a + r.lines.filter((l) => l.qty > 0).reduce((b, l) => b + l.gross, 0), 0),
  )
  const returns = r2(
    -rec.reduce(
      (a, r) =>
        a + (r.type === 'refund' ? r.subtotal : r.lines.filter((l) => l.qty < 0).reduce((b, l) => b + l.gross, 0)),
      0,
    ),
  )
  const disc = r2(rec.reduce((a, r) => a + r.discountTotal, 0))
  const tax = r2(rec.reduce((a, r) => a + r.taxAdded + r.taxIncluded, 0))
  const rounding = r2(rec.reduce((a, r) => a + (Number(r.rounding) || 0), 0))
  return {
    cashSales,
    cashRefunds,
    payIn,
    payOut,
    expected,
    byPay,
    net,
    gross,
    returns,
    disc,
    tax,
    rounding,
    count: rec.filter((r) => r.type === 'sale').length,
  }
}
export function shiftText(db, sh) {
  const s = db.settings,
    m = (n) => money(n, s),
    x = summarizeShift(db, sh)
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  const L = [
    `${storeName(db, sh.storeId)}${sh.deviceId ? ' · ' + tillName(db, sh.deviceId) : ''} — shift ${sh.closedAt ? 'closed' : 'report'}`,
    `${fmtDT(sh.openedAt)}${sh.closedAt ? ' → ' + fmtDT(sh.closedAt) : ''} · ${emp(sh.closedBy || sh.openedBy)}`,
    '',
    `Net sales: ${m(x.net)} (${x.count} receipts)`,
    ...Object.entries(x.byPay).map(([k, v]) => `  ${k}: ${m(v)}`),
    '',
    `Expected cash: ${m(x.expected)}`,
  ]
  if (sh.closedAt) {
    const diff = r2(sh.actualCash - x.expected)
    L.push(
      `Counted cash: ${m(sh.actualCash)}`,
      `Difference: ${diff > 0 ? '+' : ''}${m(diff)}${Math.abs(diff) >= 0.01 ? ' ⚠️' : ' ✅'}`,
    )
  }
  return L.join('\n')
}
