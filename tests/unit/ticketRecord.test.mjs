// What SAVE keeps of the ticket on the selling screen.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window ??= globalThis

const { ticketRecord } = await import('../../src/sales/ticketRecord.js')

const user = { id: 'e_ann' }
const line = { key: 'k1', itemId: 'i1', name: 'MILO', price: 5, qty: 2 }
const shop = (openTickets = []) => ({ openTickets })
const ticket = (more = {}) => ({ lines: [line], discountIds: [], customerId: null, ...more })

test('a saved ticket gets a name no other open ticket of the shop has', () => {
  const db = shop([
    { id: 'ot_1', name: 'Counter 1', storeId: 'st_1' },
    { id: 'ot_2', name: 'COUNTER 1 (2)', storeId: 'st_1' },
    { id: 'ot_3', name: 'Delivery', storeId: 'st_2' }, // another shop's ticket
    { id: 'ot_4', name: 'Old one' }, // saved before tickets knew their shop: counted for the shop asking
  ])
  const rec = ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, 'counter 1')
  assert.equal(rec.name, 'counter 1 (3)')
  assert.match(rec.id, /^ot_/)
  assert.equal(rec.storeId, 'st_1')
  assert.equal(ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, 'Delivery').name, 'Delivery')
  assert.equal(ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, 'old one').name, 'old one (2)')
  // the ticket that is being saved again does not clash with itself, and keeps its id
  const again = ticketRecord({ ticket: ticket({ openId: 'ot_1' }), db, user, storeId: 'st_1' }, 'Counter 1')
  assert.deepEqual([again.id, again.name], ['ot_1', 'Counter 1'])
  // a long name is cut to what fits on the button, and no name becomes the time
  assert.equal(ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, 'X'.repeat(80)).name.length, 30)
  assert.match(ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, '').name, /^Ticket \d\d:\d\d$/)
})

test('money already paid on a ticket is never dropped by saving it again', () => {
  const p1 = { receiptId: 'p1', type: 'Cash', amount: 10, at: 1 },
    p2 = { receiptId: 'p2', type: 'Cash', amount: 5, at: 2 }
  const db = shop([{ id: 'ot_1', name: 'A', storeId: 'st_1', payments: [p1, p2] }])
  // the screen opened the ticket when only the first payment was on it
  const rec = ticketRecord({ ticket: ticket({ openId: 'ot_1', payments: [p1] }), db, user, storeId: 'st_1' }, 'A')
  assert.deepEqual(
    rec.payments.map((p) => p.receiptId),
    ['p1', 'p2'],
  )
  assert.deepEqual(ticketRecord({ ticket: ticket(), db, user, storeId: 'st_1' }, 'B').payments, [])
})

test('the record says who started the ticket and when, and that it was saved', () => {
  const started = ticket({
    comment: 'no ice',
    ageOk: 1,
    priceLevelId: 'lv_w',
    pointsRedeemedPts: 40,
    discountVals: { d1: 2 },
    log: [{ type: 'create', at: 1000, by: 'e_bo' }],
  })
  const before = Date.now()
  const rec = ticketRecord({ ticket: started, db: shop(), user, storeId: 'st_1' }, 'Table 4')
  assert.deepEqual([rec.createdAt, rec.employeeId, rec.updatedBy], [1000, 'e_bo', 'e_ann'])
  assert.ok(rec.updatedAt >= before)
  assert.deepEqual(rec.log.at(-1).type + ':' + rec.log.at(-1).name + ':' + rec.log.at(-1).by, 'save:Table 4:e_ann')
  assert.equal(rec.log.length, 2)
  assert.deepEqual(
    [rec.comment, rec.ageOk, rec.priceLevelId, rec.pointsRedeemedPts, rec.discountVals, rec.lines],
    ['no ice', true, 'lv_w', 0, { d1: 2 }, [line]],
  )
  // a comment typed when saving replaces the one on the ticket; a ticket nobody "started" starts now, by this user
  const plain = ticketRecord({ ticket: ticket(), db: shop(), user, storeId: 'st_1' }, 'T', 'extra')
  assert.equal(plain.comment, 'extra')
  assert.ok(plain.createdAt >= before)
  assert.deepEqual([plain.employeeId, plain.priceLevelId, plain.ageOk, plain.discountVals], ['e_ann', null, false, {}])
})
