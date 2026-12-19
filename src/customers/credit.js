// Customer credit (hutang): the balance is the sum of the credit ledger.
import { r2, uid } from '../core/format'

// Customer credit (hutang): balance = sum of the credit ledger
export function balanceOf(db, customerId) {
  return r2(
    (db.creditTx || [])
      .filter((t) => t.customerId === customerId)
      .reduce((a, t) => a + (t.type === 'payment' ? -t.amount : t.amount), 0),
  )
}
export function addCredit(d, tx) {
  d.creditTx = d.creditTx || []
  d.creditTx.push({ id: uid('ct_'), at: Date.now(), ...tx, amount: r2(tx.amount) })
}
