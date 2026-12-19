// Ticket archive: a permanent copy of a saved ticket every time it is saved, replaced, deleted,
// merged, cleared or paid. A saved (open) ticket only keeps its newest version and is gone once it is
// deleted or paid, so this is the way to see what a ticket held earlier, and to bring it back.
// Rows are plain documents in the synced collection `ticketHistory` (each copy has its own id, so one
// till can never overwrite another till's copy).
import { r2, uid } from '../core/format'
import { calcTicket } from './ticket'
import { logAudit } from '../core/audit'
import { uniqueName, clip, TICKET_NAME_MAX } from '../core/valid'

const copy = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)))

// why a copy was kept
export const WHY = {
  save: 'Saved',
  replaced: 'Earlier copy',
  delete: 'Deleted',
  merged: 'Merged away',
  merge: 'Merged ticket',
  clear: 'Cleared',
  paid: 'Paid',
  part_paid: 'Part paid',
}
// these always leave a row (they mark something that happened); the others skip a copy that is already kept
const EVENTS = new Set(['delete', 'merged', 'clear', 'paid', 'part_paid'])

function totalOf(t, d, storeId) {
  try {
    const c = calcTicket(t, d, { storeId })
    return { total: r2(c.total), n: c.qty }
  } catch {
    const ls = t.lines || []
    return {
      total: r2(ls.reduce((a, l) => a + (Number(l.price) || 0) * (Number(l.qty) || 0), 0)),
      n: ls.reduce((a, l) => a + (Number(l.qty) || 0), 0),
    }
  }
}

// Keep a copy of ticket t (a saved ticket, or the ticket on the till screen when it has an openId).
// opts: by (who did it), storeId, receiptNo / total (when paid), into (merged into which ticket).
export function archiveTicket(d, t, why, opts = {}) {
  if (!t || !(t.lines || []).length) return null
  d.ticketHistory = d.ticketHistory || []
  const storeId = t.storeId || opts.storeId || null
  const ticketId = t.openId || t.id || null
  const savedAt = t.updatedAt || null
  if (!EVENTS.has(why) && ticketId && d.ticketHistory.some((h) => h.ticketId === ticketId && h.savedAt === savedAt))
    return null
  const log = copy(t.log || [])
  // what happened on the ticket since the copy before this one
  let prev = null
  for (const h of d.ticketHistory) if (h.ticketId === ticketId && (!prev || h.at > prev.at)) prev = h
  const from = prev && prev.logLen <= log.length ? prev.logLen : 0
  const { total, n } = totalOf(t, d, storeId)
  const rec = {
    id: uid('th_'),
    at: Date.now(),
    ticketId,
    storeId,
    name: t.name || '',
    why,
    by: opts.by || null,
    owner: t.employeeId || log.find((e) => e.type === 'create')?.by || null,
    createdAt: t.createdAt || log[0]?.at || null,
    savedAt,
    comment: t.comment || '',
    customerId: t.customerId || null,
    discountIds: copy(t.discountIds || []),
    discountVals: copy(t.discountVals || {}),
    priceLevelId: t.priceLevelId || null,
    ageOk: !!t.ageOk,
    lines: copy(t.lines),
    payments: copy(t.payments || []),
    n,
    total: opts.total != null ? r2(opts.total) : total,
    logLen: log.length,
    changes: log.slice(from),
  }
  if (opts.receiptNo) rec.receiptNo = opts.receiptNo
  if (opts.into) rec.into = opts.into
  d.ticketHistory.push(rec)
  return rec
}

// the copies of one ticket, oldest first
export const copiesOf = (db, ticketId) =>
  (db.ticketHistory || []).filter((h) => h.ticketId === ticketId).sort((a, b) => a.at - b.at)

// the copy kept just before h (for "was 12 items, now 1")
export function copyBefore(db, h) {
  const all = db.ticketHistory || []
  const pos = all.indexOf(h)
  let prev = null
  all.forEach((x, i) => {
    // earlier by time (the order they were kept in when the time is the same)
    if (x.ticketId !== h.ticketId || x === h || x.why === 'paid' || x.why === 'delete') return
    if (!(x.at < h.at || (x.at === h.at && i < pos))) return
    if (!prev || x.at >= prev.at) prev = x
  })
  return prev
}
// true when the copy holds clearly less than the one before it (items or money gone)
export const shrank = (db, h) => {
  if (h.why !== 'save' && h.why !== 'replaced') return null
  const p = copyBefore(db, h)
  return p && (p.total > h.total + 0.005 || p.n > h.n) ? p : null
}

// Put a kept copy back as a saved ticket of its shop (a new ticket, so it never clashes with a copy that is still there).
// Paid copies cannot be brought back: the sale is already a receipt.
export function restoreTicket(d, h, user, storeId) {
  if (!h || h.why === 'paid') return null
  const sid = h.storeId || storeId
  const now = Date.now()
  const name = uniqueName(
    clip(h.name || 'Restored ticket', TICKET_NAME_MAX),
    d.openTickets.filter((t) => (t.storeId || sid) === sid).map((t) => t.name),
  )
  const rec = {
    storeId: sid,
    id: uid('ot_'),
    name,
    comment: h.comment || '',
    lines: copy(h.lines),
    discountIds: copy(h.discountIds || []),
    discountVals: copy(h.discountVals || {}),
    customerId: h.customerId || null,
    pointsRedeemedPts: 0,
    createdAt: now,
    employeeId: user.id,
    priceLevelId: h.priceLevelId || null,
    ageOk: !!h.ageOk,
    payments: copy(h.payments || []),
    log: [{ at: now, by: user.id, type: 'restore', name: h.name || '', from: h.at }],
    updatedAt: now,
    updatedBy: user.id,
    restoredFrom: h.id,
  }
  d.openTickets.push(rec)
  logAudit(d, {
    type: 'restore_ticket',
    storeId: sid,
    employeeId: user.id,
    detail: `${h.name || 'Ticket'} brought back as ${name}: ${h.n} item${h.n === 1 ? '' : 's'}`,
    amount: h.total,
    ticket: name,
  })
  archiveTicket(d, rec, 'save', { by: user.id, storeId: sid })
  return rec
}
