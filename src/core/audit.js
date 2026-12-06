// The void log (audit log) of sensitive actions.
import { uid } from './format'

// ----- audit log (voids, deletions, overrides, no-sale) -----
// Every entry is stamped with the shift that was open at its shop, so running totals can count one shift only (round 5)
export function logAudit(d, e) {
  d.auditLog = d.auditLog || []
  const sh = e.storeId ? (d.shifts || []).find((x) => !x.closedAt && x.storeId === e.storeId) : null
  d.auditLog.push({ id: uid('au_'), at: Date.now(), ...(sh ? { shiftId: sh.id } : {}), ...e })
}
