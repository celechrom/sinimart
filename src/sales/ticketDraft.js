// The ticket being rung up: an empty one, and keeping it on the device between taps,
// so a lock, a reload or an app update does not lose it.
import { readJson, forget, writeJson } from '../core/device'
import { latestDb } from '../core/live'

export const emptyTicket = () => ({
  lines: [],
  discountIds: [],
  discountVals: {},
  customerId: null,
  name: '',
  openId: null,
  pointsRedeemedPts: 0,
  priceLevelId: null,
  ageOk: false,
  log: [],
  payments: [],
})

// tells one ticket from the next (the first thing written in its history, and the saved ticket it is)
export const ticketMark = (t) => `${t.openId || ''}:${t.log?.[0]?.at || ''}`

// the ticket being rung up is kept on the device, so a lock, reload or crash doesn't lose it
const DRAFT = (storeId) => 'sinimart-draft-' + storeId

export function loadDraft(storeId) {
  try {
    const { paidAs, ...t } = readJson(DRAFT(storeId), {})
    // already paid (the app closed on the "Sale complete" screen): never offer it for payment again.
    // If the receipt did not reach the device, the ticket stays so it can be rung up.
    if (!t.lines || (paidAs && latestDb()?.receipts.some((r) => r.id === paidAs))) return null
    return { ...emptyTicket(), ...t }
  } catch {
    return null
  }
}

export function saveDraft(storeId, t) {
  if (!t || (!t.lines.length && !t.customerId && !t.openId)) forget(DRAFT(storeId))
  else writeJson(DRAFT(storeId), t)
}
