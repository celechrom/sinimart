// Which shift a screen works with. A shift belongs to the till (device) that opened it, like a cash drawer:
// whoever signs in on that till works in its shift, and another till in the same shop has a shift of its own.
// Back Office is not a till: it sees the shop's open shift when there is just one, and asks which when there are several.

import { ALL } from './shops'

let tillId = null
// the POS app says which device it is when it starts; Back Office never does
export const setTill = (id) => {
  tillId = id || null
}
export const thisTill = () => tillId

export const openShiftsOf = (db, storeId) =>
  storeId && storeId !== ALL ? (db.shifts || []).filter((x) => !x.closedAt && x.storeId === storeId) : []
// A till: its own open shift. Shifts opened before tills had their own (nothing says which device) are shared
// by every till of the shop until they are closed. Back Office: the only open shift, or none when there are two or more.
export function openShiftOf(db, storeId, till = tillId) {
  const open = openShiftsOf(db, storeId)
  if (till) return open.find((x) => x.deviceId === till) || open.find((x) => !x.deviceId) || null
  return open.length === 1 ? open[0] : null
}
// Back Office only: more than one till is open in the shop, so "the open shift" has no single answer
export const severalOpen = (db, storeId) => !tillId && openShiftsOf(db, storeId).length > 1
// the drawer a refund pays cash out of: a till uses its own; Back Office uses the receipt's shift when it is still open
export function refundShiftOf(db, orig) {
  const mine = openShiftOf(db, orig.storeId)
  if (mine || tillId) return mine
  return openShiftsOf(db, orig.storeId).find((x) => x.id === orig.shiftId) || null
}
// a till's name as the owner gave it in Back Office → Devices
export const tillName = (db, id) => (id ? (db.devices || []).find((x) => x.id === id)?.name || 'Till ' + id : '')
// the sentence for "no drawer to use", when Back Office could not choose between tills
export const manyTills = (db, storeId) =>
  `${openShiftsOf(db, storeId).length} tills are open here — do this on the till whose drawer it is`
