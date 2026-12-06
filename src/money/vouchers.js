// Gift vouchers: codes, balances and the voucher ledger.
import { r2, isoDay, uid } from '../core/format'

export function voucherBalance(db, v) {
  if (!v) return 0
  return r2(Number(v.value) + (db.voucherTx || []).filter((t) => t.voucherId === v.id).reduce((a, t) => a + t.amount, 0))
}
export function findVoucher(db, code) {
  const c = String(code || '').trim().toUpperCase()
  return (db.vouchers || []).find((v) => v.code === c) || null
}
export function voucherState(db, v, now = Date.now()) {
  if (!v) return 'not found'
  if (v.void) return 'cancelled'
  if (v.expiry && isoDay(now) > v.expiry) return 'expired'
  if (voucherBalance(db, v) <= 0.004) return 'used up'
  return 'active'
}
export function newVoucherCode(db) {
  for (;;) {
    const c = 'GV' + String(Math.floor(Math.random() * 1e8)).padStart(8, '0')
    if (!findVoucher(db, c)) return c
  }
}
export function addVoucherTx(d, tx) { d.voucherTx = d.voucherTx || []; d.voucherTx.push({ id: uid('vt_'), at: Date.now(), ...tx, amount: r2(tx.amount) }) }
