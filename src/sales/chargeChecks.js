// What is asked before a ticket goes to the pay screen.
import { money, r2 } from '../core/format'
import { calcTicket, discValue } from './ticket'
import { askReason, askManagerPin, isManagerUser, bigMoneyOk, bigLimit } from '../staff/ManagerPin'

// Items coming back without a receipt need a reason (and a manager above the limit); a big manual discount needs a
// manager. Gives the ticket back with the answers written on it — the same ticket when nothing was asked — or null
// when the cashier backed out.
//   calc: the ticket's totals as the screen shows them · calcIn: the ticket as it was given to calcTicket
export async function chargeChecks({ db, user, ticket, calc, calcIn, storeId }) {
  const s = db.settings
  const m = (n) => money(n, s)
  let t = ticket
  // returns without a receipt: a reason always, and a manager's PIN above the limit
  const noRec = ticket.lines.filter((l) => l.qty < 0 && !l.returnOf)
  if (noRec.length && !ticket.returnReason) {
    const value = r2(noRec.reduce((a, l) => a + Math.abs(l.price * l.qty), 0))
    const reason = await askReason({
      title: 'Return without a receipt',
      why: `${noRec.length} item${noRec.length === 1 ? '' : 's'} worth ${m(value)} coming back. Why?`,
      options: ['Faulty / damaged', 'Expired', 'Wrong item bought', 'Changed mind'],
    })
    if (!reason) return null
    const limit = Number(s.returnPinAbove ?? 50)
    let by = user
    if (value > limit && !isManagerUser(db, user)) {
      by = await askManagerPin({
        db,
        title: 'Manager approval',
        why: `Returns without a receipt above ${m(limit)} need a manager.`,
      })
      if (!by) return null
    }
    // above the money limit (with earlier returns this shift) only the owner approves
    const big = await bigMoneyOk(db, user, value, `A return without a receipt of ${m(value)}`, {
      storeId,
      owner: true,
      out: true,
    })
    if (!big) return null
    if (big.id !== user.id) by = big
    // faulty or expired items are kept apart (Stock & valuation → Damaged), never back on the shelf
    const damaged = /faulty|damaged|expired|rosak|luput/i.test(reason)
    t = {
      ...t,
      returnReason: reason,
      returnApprovedBy: by.id,
      lines: t.lines.map((l) => (l.qty < 0 && !l.returnOf ? { ...l, damaged } : l)),
    }
  }
  // big manual discounts (more than the set % of the bill, more than the money limit, or 100 %)
  // need a manager; they are written in the Void log and the owner is told
  const plain = calcTicket({ ...calcIn, discountIds: [], lines: t.lines.map((l) => ({ ...l, discountIds: [] })) }, db, {
    storeId,
  })
  const manual = r2(plain.total - calc.total)
  if (manual > 0.004 && !(t.discountOk >= manual - 0.004)) {
    const used = [
      ...(t.discountIds || []).map((id) => [id, t.discountVals]),
      ...t.lines.flatMap((l) => (l.discountIds || []).map((id) => [id, l.discountVals])),
    ]
    const free = used.some(([id, vals]) => {
      const d = db.discounts.find((x) => x.id === id)
      return d && d.type === 'percent' && Number(discValue(d, vals)) >= 100
    })
    const pct = plain.total > 0 ? Math.round((manual / plain.total) * 100) : 100
    const pctLim = Number(s.discountPinPct ?? 20)
    if (free || pct > pctLim || manual > bigLimit(db)) {
      let by = user
      if (!isManagerUser(db, user)) {
        by = await askManagerPin({
          db,
          title: 'Manager approval',
          why: `Discount of ${m(manual)} (${pct}% of ${m(plain.total)}). Discounts above ${pctLim}% or ${m(bigLimit(db))} need a manager.`,
        })
        if (!by) return null
      }
      t = { ...t, discountOk: manual, discountBy: by.id, discountPct: pct }
    }
  }
  return t
}
