// The void log (audit log) of sensitive actions.
import { uid } from './format'
import { openShiftOf } from './shifts'

// Audit log (voids, deletions, overrides, no-sale)
// Every entry is stamped with the shift that was open for it (this till's, or the shop's only one in Back Office), so running totals can count one shift only
export function logAudit(d, e) {
  d.auditLog = d.auditLog || []
  const sh = e.storeId ? openShiftOf(d, e.storeId) : null
  d.auditLog.push({ id: uid('au_'), at: Date.now(), ...(sh ? { shiftId: sh.id } : {}), ...e })
}
