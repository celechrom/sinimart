// A shift belongs to the till (device) that opened it, like a cash drawer: two tills in one shop each have their own,
// whoever signs in on a till works in its shift, and Back Office has to say which till when more than one is open.
import './resolve.mjs'
import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'

const { seedDb } = await import('../../src/core/data.js')
const { openShiftOf, openShiftsOf, severalOpen, refundShiftOf, setTill } = await import('../../src/core/shifts.js')
const { receiveCreditPayment, payInOut } = await import('../../src/money/money.js')
const { summarizeShift } = await import('../../src/money/shiftSummary.js')
const { logAudit } = await import('../../src/core/audit.js')

afterEach(() => setTill(null))
const user = { id: 'e1', name: 'Alieya' }
const shift = (id, deviceId, storeId = 'st_1') => ({
  id,
  storeId,
  ...(deviceId ? { deviceId } : {}),
  openedAt: Date.now() - 1000,
  startCash: 100,
  moves: [],
})
function shop(...shifts) {
  const d = seedDb()
  d.shifts = shifts
  d.customers = [{ id: 'c1', name: 'Aisyah', points: 0, visits: 0, spent: 0, creditLimit: 500 }]
  d.creditTx = []
  return d
}
const cash = (d, id) =>
  summarizeShift(
    d,
    d.shifts.find((x) => x.id === id),
  ).expected

test('each till works in its own shift, even in the same shop', () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  setTill('TILL-A')
  assert.equal(openShiftOf(d, 'st_1').id, 'a')
  setTill('TILL-B')
  assert.equal(openShiftOf(d, 'st_1').id, 'b')
  setTill('TILL-C')
  assert.equal(openShiftOf(d, 'st_1'), null, 'a third till has no shift until it opens one')
  setTill('TILL-A')
  assert.equal(openShiftOf(d, 'st_2'), null, 'and no shift in another shop')
  assert.equal(openShiftOf(d, 'all'), null)
})

test("one till's shift closed does not close the other's", () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  d.shifts[0].closedAt = Date.now()
  setTill('TILL-A')
  assert.equal(openShiftOf(d, 'st_1'), null)
  setTill('TILL-B')
  assert.equal(openShiftOf(d, 'st_1').id, 'b')
})

test('cash goes into the drawer of the till that took it', () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  const aisyah = d.customers[0]
  setTill('TILL-A')
  receiveCreditPayment(d, { customer: aisyah, amount: 20, method: 'Cash', storeId: 'st_1', user })
  setTill('TILL-B')
  receiveCreditPayment(d, { customer: aisyah, amount: 5, method: 'Cash', storeId: 'st_1', user })
  assert.equal(cash(d, 'a'), 120)
  assert.equal(cash(d, 'b'), 105)
})

test('a shift opened before tills had their own is shared by the shop until it is closed', () => {
  const d = shop(shift('old', null))
  setTill('TILL-A')
  assert.equal(openShiftOf(d, 'st_1').id, 'old')
  setTill('TILL-B')
  assert.equal(openShiftOf(d, 'st_1').id, 'old')
  // a till's own shift wins over the shared one
  d.shifts.push(shift('b', 'TILL-B'))
  assert.equal(openShiftOf(d, 'st_1').id, 'b')
  setTill('TILL-A')
  assert.equal(openShiftOf(d, 'st_1').id, 'old')
})

test('Back Office sees the only open shift, and none when it cannot tell which till', () => {
  const one = shop(shift('a', 'TILL-A'))
  assert.equal(openShiftOf(one, 'st_1').id, 'a')
  assert.equal(severalOpen(one, 'st_1'), false)
  const two = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  assert.equal(openShiftOf(two, 'st_1'), null)
  assert.equal(severalOpen(two, 'st_1'), true)
  assert.equal(openShiftsOf(two, 'st_1').length, 2)
  // a till is never in doubt
  setTill('TILL-A')
  assert.equal(severalOpen(two, 'st_1'), false)
})

test('cash from Back Office with two tills open goes nowhere by guesswork', () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  receiveCreditPayment(d, { customer: d.customers[0], amount: 20, method: 'Cash', storeId: 'st_1', user })
  assert.equal(cash(d, 'a'), 100)
  assert.equal(cash(d, 'b'), 100)
})

test("a refund from Back Office is paid from the receipt's own shift while it is open", () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  assert.equal(refundShiftOf(d, { storeId: 'st_1', shiftId: 'b' }).id, 'b')
  assert.equal(
    refundShiftOf(d, { storeId: 'st_1', shiftId: 'gone' }),
    null,
    "two open and the receipt's shift is closed: not a guess",
  )
  const one = shop(shift('a', 'TILL-A'))
  assert.equal(refundShiftOf(one, { storeId: 'st_1', shiftId: 'gone' }).id, 'a', 'only one open: that one')
  // at a till the refund comes out of that till's drawer, whichever till made the sale
  setTill('TILL-B')
  assert.equal(refundShiftOf(d, { storeId: 'st_1', shiftId: 'a' }).id, 'b')
})

test("pay outs and the void log are tied to the till's shift", () => {
  const d = shop(shift('a', 'TILL-A'), shift('b', 'TILL-B'))
  setTill('TILL-B')
  payInOut(d, { shiftId: 'b', kind: 'out', amount: 10, note: 'ice', user })
  assert.equal(cash(d, 'b'), 90)
  assert.equal(cash(d, 'a'), 100)
  logAudit(d, { type: 'x', storeId: 'st_1', employeeId: 'e1', detail: 'd', amount: 1 })
  assert.equal(d.auditLog.at(-1).shiftId, 'b')
})
