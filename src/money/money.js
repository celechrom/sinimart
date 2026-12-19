// Everything that moves money, in one place: sales and exchanges, refunds, hutang payments and their reversal,
// gift vouchers, pay ins and pay outs, bills paid from the drawer. Each function changes the shop data it is given
// (a draft from setDb) and writes the same records every time: the receipt or ledger line, the cash drawer move,
// the void-log line. Questions to the cashier (confirm, manager PIN) stay on the screens; the writing happens here.
import { r2, uid, money, roundCash } from '../core/format'
import { openShiftOf, refundShiftOf } from '../core/shifts'
import { logAudit } from '../core/audit'
import { archiveTicket } from '../sales/ticketArchive'
import { addCredit, balanceOf } from '../customers/credit'
import { addVoucherTx, newVoucherCode } from './voucherLedger'
import { stockForLine } from '../stock/stockRules'
import { pointsForRefund, applyRefundPoints, addRefunded } from '../sales/refunds'
import { CREDIT, isCashPay } from './payKinds'
import { unionPayments, paidOf } from '../sales/ticketPayments'
import { ALL, storeName } from '../core/shops'
import { roleOf } from '../core/perms'

// Shifts and the cash drawer
// cashiers and managers use the till only while a shift is open in their shop (Settings); the owner always can
export const mustOpenShift = (db, user, shift, training) =>
  db.settings.requireShift !== false && !roleOf(db, user).fixed && !shift && !training
export const ownerWithoutShift = (db, user, shift, training) =>
  db.settings.requireShift !== false && roleOf(db, user).fixed && !shift && !training
// cash only goes in or out of a drawer while a shift is open in that shop (Settings can turn this off)
export const cashNeedsShift = (db, storeId, training) =>
  db.settings.cashNeedsShift !== false && !training && !openShiftOf(db, storeId)
// the same for cash given back on a refund of this receipt
export const refundNeedsShift = (db, orig, training) =>
  db.settings.cashNeedsShift !== false && !training && !refundShiftOf(db, orig)
// cash into or out of a drawer: the given shift, or the shop's open one. Returns the move, or null without a shift.
export function drawerMove(d, { shift, storeId, kind, amount, note, by, ...extra }) {
  const sh = shift || openShiftOf(d, storeId)
  if (!sh) return null
  const mv = { id: uid(), kind, amount, note, at: Date.now(), by, ...extra }
  sh.moves.push(mv)
  return mv
}
// a pay in or pay out at the till; approvedBy when a manager allowed a big one
export function payInOut(d, { shiftId, kind, amount, note, user, approvedBy }) {
  const sh = d.shifts.find((x) => x.id === shiftId)
  drawerMove(d, {
    shift: sh,
    kind,
    amount,
    note,
    by: user.id,
    ...(approvedBy && approvedBy.id !== user.id ? { approvedBy: approvedBy.id } : {}),
  })
  if (kind === 'out')
    logAudit(d, {
      type: 'payout',
      storeId: sh.storeId,
      employeeId: user.id,
      detail: note + (approvedBy && approvedBy.id !== user.id ? ' (approved by ' + approvedBy.name + ')' : ''),
      amount,
    })
}

// Sales and refunds
// a sale or an exchange at the till: stock, returned items, points, hutang, vouchers used, the receipt.
// number(d) gives the receipt number. Returns the items whose stock changed (for low-stock alerts).
export function recordSale(d, { receipt, lines, ticket, payments, ptsUsed, pointsEarned, storeId, user, number }) {
  const freshPaid = ticket.openId ? d.openTickets.find((t) => t.id === ticket.openId)?.payments : undefined
  // receipt number taken from the freshest copy (back office may have issued refunds)
  receipt.no = number(d)
  const touched = []
  for (const l of lines) {
    // faulty / expired returns go to the Damaged list, not back on the shelf
    if (l.qty < 0 && l.damaged) {
      d.damaged = d.damaged || []
      d.damaged.push({
        id: uid('dm_'),
        at: receipt.date,
        itemId: l.itemId,
        storeId,
        qty: Math.abs(l.qty * (l.unitQty || 1)),
        reason: ticket.returnReason || 'Damaged',
        receiptNo: receipt.no,
        by: user.id,
      })
      d.stockMoves.push({
        id: uid('m_'),
        date: receipt.date,
        itemId: l.itemId,
        storeId,
        qty: 0,
        reason: 'Returned damaged (kept apart)',
        note: '#' + receipt.no + ' · ' + Math.abs(l.qty) + ' pcs',
        by: user.id,
      })
      continue
    }
    touched.push(...stockForLine(d, l, storeId, { date: receipt.date, note: '#' + receipt.no, by: user.id }))
  }
  // a big manual discount is written in the Void log
  if (ticket.discountBy)
    logAudit(d, {
      type: 'big_discount',
      storeId,
      employeeId: user.id,
      detail:
        `#${receipt.no}: ${d.settings.currency} ${ticket.discountOk.toFixed(2)} off (${ticket.discountPct}%)` +
        (ticket.discountBy !== user.id
          ? ` — approved by ${d.employees.find((e) => e.id === ticket.discountBy)?.name || '?'}`
          : ''),
      amount: ticket.discountOk,
    })
  // items brought back from an earlier receipt (exchange)
  const backBy = {}
  for (const l of lines) {
    if (!l.returnOf) continue
    const o = d.receipts.find((r) => r.id === l.returnOf.receiptId)
    const ol = o?.lines[l.returnOf.idx]
    if (ol) {
      ol.refundedNet = r2(
        (ol.refundedNet ?? ((ol.net ?? ol.gross) * (ol.refundedQty || 0)) / ol.qty) + Math.abs(l.price * l.qty),
      )
      ol.refundedQty = r2((ol.refundedQty || 0) + Math.abs(l.qty))
      o.refunded = o.lines.every((x) => x.qty < 0 || (x.refundedQty || 0) >= x.qty)
    }
    if (o) backBy[o.id] = r2((backBy[o.id] || 0) + Math.abs(l.net))
  }
  // the returned value counts against what the customer paid on that receipt; its points are taken back
  for (const [id, amount] of Object.entries(backBy)) {
    const o = d.receipts.find((r) => r.id === id)
    const pts = pointsForRefund(o, amount, o.refunded)
    applyRefundPoints(d, o, pts)
    addRefunded(d, id, amount)
  }
  // returns without a receipt are the riskiest refunds: they go in the void log
  const noRec = lines.filter((l) => l.qty < 0 && !l.returnOf)
  if (noRec.length)
    logAudit(d, {
      type: 'return_no_receipt',
      storeId,
      employeeId: user.id,
      detail:
        `#${receipt.no}: ` +
        noRec.map((l) => `${Math.abs(l.qty)} × ${l.name}`).join(', ') +
        (ticket.returnReason ? ` — ${ticket.returnReason}` : '') +
        (ticket.returnApprovedBy && ticket.returnApprovedBy !== user.id
          ? ` (approved by ${d.employees.find((e) => e.id === ticket.returnApprovedBy)?.name || '?'})`
          : ''),
      amount: r2(noRec.reduce((a, l) => a + l.net, 0)),
    })
  // takings by card / QR / e-wallet while no shift is open are listed for the owner
  if (!openShiftOf(d, storeId)) {
    const nc = r2(
      payments.filter((p) => p.type !== CREDIT && !isCashPay(d.settings, p.type)).reduce((a, p) => a + p.amount, 0),
    )
    if (nc > 0)
      logAudit(d, {
        type: 'no_shift_sale',
        storeId,
        employeeId: user.id,
        detail: `#${receipt.no}: non-cash takings with no shift open`,
        amount: nc,
      })
  }
  if (ticket.customerId) {
    const c = d.customers.find((x) => x.id === ticket.customerId)
    if (c) {
      c.points = Math.max(0, c.points - ptsUsed + pointsEarned)
      c.visits++
      c.spent = r2(c.spent + receipt.total)
      c.lastVisit = receipt.date
    }
  }
  // credit (hutang) / prepaid part of the payment goes on the customer's account
  const owed = r2(payments.filter((p) => p.type === CREDIT).reduce((a, p) => a + p.amount, 0))
  if (owed !== 0 && ticket.customerId) {
    addCredit(d, {
      customerId: ticket.customerId,
      type: 'charge',
      amount: owed,
      receiptId: receipt.id,
      receiptNo: receipt.no,
      storeId,
      employeeId: user.id,
    })
    receipt.creditBalance = balanceOf(d, ticket.customerId)
  }
  // gift vouchers used
  for (const p of payments)
    if (p.voucherId)
      addVoucherTx(d, {
        voucherId: p.voucherId,
        amount: -p.amount,
        receiptId: receipt.id,
        receiptNo: receipt.no,
        storeId,
        employeeId: user.id,
      })
  if (ticket.openId) {
    archiveTicket(d, { ...ticket, storeId }, 'paid', {
      by: user.id,
      storeId,
      receiptNo: receipt.no,
      total: receipt.total,
    })
    d.openTickets = d.openTickets.filter((t) => t.id !== ticket.openId)
  }
  // money the customer paid earlier on this saved ticket (part payments): listed on the receipt, never counted again
  // (a payment another till put on the saved ticket after this sale was started is listed too, and the owner is told it was not asked for)
  const earlier = unionPayments(ticket.payments, freshPaid)
  if (earlier.length) receipt.priorPayments = earlier.map(({ no, at, amount, types }) => ({ no, at, amount, types }))
  const extra = r2(paidOf({ payments: earlier }) - paidOf(ticket))
  if (extra > 0.004)
    logAudit(d, {
      type: 'ticket_overpaid',
      storeId,
      employeeId: user.id,
      detail: `#${receipt.no} on ${ticket.name}: ${money(extra, d.settings)} was paid on the ticket from another till while this sale was open`,
      amount: extra,
      ticket: ticket.name,
    })
  d.receipts.push(receipt)
  return touched
}

// a refund from Back Office (receipt rec, built from the plan p): what goes back and how, stock, points, the receipt.
// number(d) gives the receipt number when this device numbers receipts itself.
export function recordRefund(d, { orig, rec, p, parts, pts, amount, user, number }) {
  if (number) rec.no = number(d)
  const o = d.receipts.find((r) => r.id === orig.id)
  p.lines.forEach((l, k) => {
    const ol = o.lines[l.idx]
    ol.refundedNet = r2((ol.refundedNet ?? ((ol.net ?? ol.gross) * (ol.refundedQty || 0)) / ol.qty) - p.rl[k].net)
    ol.refundedQty = r2((ol.refundedQty || 0) + l.rq)
  })
  o.refunded = o.lines.every((l) => l.qty <= 0 || (l.refundedQty || 0) >= l.qty)
  addRefunded(d, orig.id, amount)
  // cash given back comes out of the drawer of the shop's open shift
  rec.shiftId = refundShiftOf(d, orig)?.id || null
  for (const l of p.lines)
    stockForLine(d, { ...l, qty: l.rq }, orig.storeId, {
      date: rec.date,
      note: '#' + rec.no,
      by: user.id,
      sign: 1,
      reason: 'Refund',
    })
  for (const x of parts) {
    // a voucher gets back only what was spent from it
    if (x.voucherId)
      addVoucherTx(d, {
        voucherId: x.voucherId,
        amount: x.amount,
        receiptId: rec.id,
        receiptNo: rec.no,
        storeId: orig.storeId,
        employeeId: user.id,
      })
    // credit (hutang) / prepaid: the customer owes less, or gets the prepaid back
    if (x.type === CREDIT && orig.customerId)
      addCredit(d, {
        customerId: orig.customerId,
        type: 'charge',
        amount: -x.amount,
        receiptId: rec.id,
        receiptNo: rec.no,
        storeId: orig.storeId,
        employeeId: user.id,
        note: 'Refund',
      })
  }
  if (orig.customerId) {
    const c = d.customers.find((x) => x.id === orig.customerId)
    if (c) {
      c.spent = r2(c.spent - amount)
      if (p.final) c.visits = Math.max(0, (c.visits || 0) - 1)
    }
  }
  applyRefundPoints(d, orig, pts)
  logAudit(d, {
    type: 'refund',
    storeId: orig.storeId,
    employeeId: user.id,
    detail: `#${orig.no} → #${rec.no} (${parts.map((x) => x.type + ' ' + money(x.amount, d.settings)).join(', ')})`,
    amount: -amount,
  })
  d.receipts.push(rec)
}

// Hutang (customer credit)
// a payment or top up. At the till (drawer: true) cash goes into the shop's open shift; Back Office records it only.
export function receiveCreditPayment(d, { customer, amount, method, storeId, user, approvedBy, drawer = true }) {
  const bal = balanceOf(d, customer.id)
  const other = approvedBy && approvedBy.id !== user.id
  addCredit(d, {
    customerId: customer.id,
    type: 'payment',
    amount,
    method,
    storeId: storeId === ALL ? null : storeId,
    employeeId: user.id,
    ...(drawer ? { note: bal > 0 ? '' : 'Top up' } : {}),
    ...(other ? { approvedBy: approvedBy.id } : {}),
  })
  if (drawer && isCashPay(d.settings, method))
    drawerMove(d, {
      storeId,
      kind: 'in',
      amount,
      note: (bal > 0 ? 'Credit repayment: ' : 'Prepaid top up: ') + customer.name,
      by: user.id,
    })
  logAudit(d, {
    type: 'topup',
    ...(drawer ? { storeId } : {}),
    employeeId: user.id,
    detail: drawer
      ? `${customer.name}: ${method}${other ? ' (approved by ' + approvedBy.name + ')' : ''}`
      : `${customer.name}: ${method} (Back Office)`,
    amount,
  })
}
// taking back a payment made by mistake: the customer owes it again and the cash comes out of the drawer
export function reverseCreditPayment(d, { tx, customer, storeId, user, approvedBy }) {
  const o = (d.creditTx || []).find((x) => x.id === tx.id)
  if (!o || o.reversed) return
  o.reversed = true
  addCredit(d, {
    customerId: customer.id,
    type: 'payment',
    amount: -tx.amount,
    method: tx.method,
    storeId,
    employeeId: user.id,
    note: 'Reversed',
    reversalOf: tx.id,
  })
  if (isCashPay(d.settings, tx.method))
    drawerMove(d, { storeId, kind: 'out', amount: tx.amount, note: 'Reversed top up: ' + customer.name, by: user.id })
  logAudit(d, {
    type: 'topup_reverse',
    storeId,
    employeeId: user.id,
    detail: `${customer.name}: ${tx.method}${approvedBy && approvedBy.id !== user.id ? ' (approved by ' + approvedBy.name + ')' : ''}`,
    amount: -tx.amount,
  })
}

// Gift vouchers
// count vouchers of one value, paid by method; cash goes into the open shift, rounded like any cash sale. Returns the vouchers.
export function sellVouchers(
  d,
  { count, value, method, storeId, user, approvedBy, expiry, buyer = '', phone = '', note = '' },
) {
  const list = []
  for (let i = 0; i < count; i++) {
    const v = {
      id: uid('gv_'),
      code: newVoucherCode({ ...d, vouchers: [...(d.vouchers || []), ...list] }),
      value,
      issuedAt: Date.now(),
      expiry,
      storeId,
      soldBy: user.id,
      method,
      buyer,
      phone,
      note,
      paid: true,
    }
    list.push(v)
  }
  d.vouchers = [...(d.vouchers || []), ...list]
  const total = r2(value * count)
  if (isCashPay(d.settings, method))
    drawerMove(d, {
      storeId,
      kind: 'in',
      amount: roundCash(total, d.settings.cashRounding),
      note: 'Gift voucher ' + list.map((v) => v.code).join(', '),
      by: user.id,
    })
  logAudit(d, {
    type: 'voucher_sold',
    storeId,
    employeeId: user.id,
    detail:
      `${count} × ${money(value, d.settings)} by ${method}` +
      (approvedBy && approvedBy.id !== user.id ? ` (approved by ${approvedBy.name})` : ''),
    amount: total,
  })
  return list
}

// Bills paid from the drawer
// saves an expense; one paid from a shop's cash drawer is a pay out in its open shift, and editing it keeps the two the same.
// Returns a note for the message on screen.
export function saveExpense(d, { row, drawer, user }) {
  const amt = row.amount
  let note = ''
  d.expenses = d.expenses || []
  const old = d.expenses.find((x) => x.id === row.id)
  const sh = d.shifts.find((x) => x.id === old?.payoutShiftId) || (drawer ? openShiftOf(d, row.storeId) : null)
  const mv = sh?.moves?.find((m) => m.expenseId === row.id)
  if (mv && !sh.closedAt) {
    if (drawer) {
      mv.amount = amt
      mv.note = 'Expense: ' + (row.vendor || row.category)
    } else {
      sh.moves = sh.moves.filter((m) => m !== mv)
      delete row.payoutShiftId
    }
  } else if (!mv && drawer && sh && !sh.closedAt) {
    drawerMove(d, {
      shift: sh,
      kind: 'out',
      amount: amt,
      note: 'Expense: ' + (row.vendor || row.category),
      by: user.id,
      expenseId: row.id,
    })
    row.payoutShiftId = sh.id
    logAudit(d, {
      type: 'payout',
      storeId: row.storeId,
      employeeId: user.id,
      detail: 'Expense: ' + (row.vendor || row.category),
      amount: amt,
    })
    note = ` — ${money(amt, d.settings)} paid out of the drawer at ${storeName(d, row.storeId)}`
  } else if (mv && sh.closedAt && old && old.amount !== amt)
    note = ' — that shift is closed, so its drawer was not changed'
  const i = d.expenses.findIndex((x) => x.id === row.id)
  if (i >= 0) d.expenses[i] = row
  else d.expenses.push(row)
  return note
}
