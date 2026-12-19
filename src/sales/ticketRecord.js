// What SAVE keeps of the ticket on the selling screen: the saved-ticket record.
import { uid } from '../core/format'
import { uniqueName, clip, TICKET_NAME_MAX } from '../core/valid'
import { unionPayments } from './ticketPayments'
import { withLog } from './ticketEvents'

// ticket: what is on the screen · name: as typed (none = the time) · comment: none = the ticket's own.
// Payments already taken on the ticket are never dropped: the saved record's and the screen's are put together.
export function ticketRecord({ ticket, db, user, storeId }, name, comment = ticket.comment || '') {
  // two parked tickets never share a name: "COUNTER 1" taken → "COUNTER 1 (2)"
  const nm = uniqueName(
    clip(
      name || 'Ticket ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
      TICKET_NAME_MAX,
    ),
    db.openTickets.filter((t) => t.id !== ticket.openId && (t.storeId || storeId) === storeId).map((t) => t.name),
  )
  const started = ticket.log?.find((e) => e.type === 'create')
  const payments = unionPayments(db.openTickets.find((t) => t.id === ticket.openId)?.payments, ticket.payments)
  return {
    storeId,
    id: ticket.openId || uid('ot_'),
    name: nm,
    comment,
    lines: ticket.lines,
    discountIds: ticket.discountIds,
    discountVals: ticket.discountVals || {},
    customerId: ticket.customerId,
    pointsRedeemedPts: 0,
    createdAt: started?.at || Date.now(),
    employeeId: started?.by || user.id,
    priceLevelId: ticket.priceLevelId || null,
    ageOk: !!ticket.ageOk,
    payments,
    log: withLog(ticket, user, { type: 'save', name: nm }).log,
    updatedAt: Date.now(),
    updatedBy: user.id,
  }
}
