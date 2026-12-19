// The ticket archive: a copy of a saved ticket is kept whenever it is saved, replaced, deleted, merged,
// cleared or paid, so a ticket that vanished or shrank can always be looked at and brought back.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { archiveTicket, restoreTicket, shrank, copiesOf } = await import('../../src/sales/ticketArchive.js')
const { prune } = await import('../../src/core/cloud.js')
const { demoDb } = await import('../../src/core/demo.js')

const mk = () => {
  const d = demoDb()
  d.openTickets = []
  d.ticketHistory = []
  d.auditLog = []
  return d
}
const line = (n, qty, price) => ({
  key: 'k' + n,
  itemId: 'i_x' + n,
  name: 'ITEM ' + n,
  price,
  qty,
  addedBy: 'e1',
  addedAt: 1,
})
const ticket = (over = {}) => ({
  id: 'ot_1',
  storeId: 'st_1',
  name: 'Cafe',
  comment: '',
  lines: [line(1, 2, 5), line(2, 1, 10), line(3, 4, 2.5)],
  discountIds: [],
  discountVals: {},
  customerId: null,
  createdAt: 1000,
  employeeId: 'e1',
  updatedAt: 2000,
  log: [
    { at: 1000, by: 'e1', type: 'create' },
    { at: 1500, by: 'e1', type: 'save', name: 'Cafe' },
  ],
  ...over,
})
const later = (d, ms) => {
  for (const h of d.ticketHistory) h.at -= ms
} // older copies were kept earlier

test('every save keeps a copy, and a copy that holds less than the one before is spotted', () => {
  const d = mk()
  const big = ticket()
  d.openTickets.push(big)
  const first = archiveTicket(d, big, 'save', { by: 'e1' })
  assert.equal(first.n, 7)
  assert.equal(first.total, 30)
  assert.equal(first.lines.length, 3)
  // the same copy saved again makes no second row
  assert.equal(archiveTicket(d, big, 'save', { by: 'e1' }), null)
  later(d, 5000)
  // someone saves a smaller version over it: the old copy is still there
  const small = ticket({
    lines: [line(1, 1, 5)],
    updatedAt: 3000,
    log: [
      ...big.log,
      { at: 2500, by: 'e2', type: 'remove', name: 'ITEM 3', qty: 4 },
      { at: 2600, by: 'e2', type: 'save', name: 'Cafe' },
    ],
  })
  archiveTicket(d, big, 'replaced', { by: 'e2' }) // already kept: nothing new
  const last = archiveTicket(d, small, 'save', { by: 'e2' })
  assert.equal(d.ticketHistory.length, 2)
  assert.equal(copiesOf(d, 'ot_1').length, 2)
  const was = shrank(d, last)
  assert.equal(was?.n, 7, 'the bigger earlier copy is shown')
  assert.equal(was.total, 30)
  assert.equal(shrank(d, was), null, 'the first copy was not smaller than anything')
  // what happened since the copy before: only the new log entries
  assert.deepEqual(
    last.changes.map((e) => e.type),
    ['remove', 'save'],
  )
  assert.equal(last.by, 'e2')
})

test('deleted, cleared, merged and paid tickets each leave a copy with the reason', () => {
  const d = mk()
  const a = ticket(),
    b = ticket({ id: 'ot_2', name: 'Table 2', updatedAt: 2100 })
  archiveTicket(d, a, 'delete', { by: 'e1' })
  archiveTicket(d, { ...b, openId: b.id, id: undefined }, 'clear', { by: 'e1' })
  archiveTicket(d, b, 'merged', { by: 'e1', into: 'Cafe' })
  const paid = archiveTicket(d, { ...b, openId: b.id }, 'paid', { by: 'e1', receiptNo: 'MU5-00500', total: 31.5 })
  assert.deepEqual(
    d.ticketHistory.map((h) => h.why),
    ['delete', 'clear', 'merged', 'paid'],
  )
  assert.equal(d.ticketHistory[2].into, 'Cafe')
  assert.equal(paid.receiptNo, 'MU5-00500')
  assert.equal(paid.total, 31.5, 'a paid copy carries the amount of the receipt')
  // an empty ticket is nothing to keep
  assert.equal(archiveTicket(d, ticket({ lines: [] }), 'delete', { by: 'e1' }), null)
})

test('a kept copy can be brought back as a new saved ticket; a paid one cannot', () => {
  const d = mk()
  const t = ticket()
  d.openTickets.push(t)
  const gone = archiveTicket(d, t, 'delete', { by: 'e1' })
  d.openTickets = []
  const user = { id: 'e_owner', name: 'Owner' }
  const back = restoreTicket(d, gone, user, 'st_1')
  assert.equal(back.name, 'Cafe')
  assert.equal(back.lines.length, 3)
  assert.notEqual(back.id, 'ot_1', 'a new ticket, never the old id')
  assert.equal(d.openTickets.length, 1)
  assert.equal(back.storeId, 'st_1')
  assert.equal(back.log[0].type, 'restore')
  assert.ok(
    d.auditLog.some((e) => e.type === 'restore_ticket' && e.amount === 30),
    'the owner can see it was brought back',
  )
  assert.ok(
    d.ticketHistory.some((h) => h.ticketId === back.id && h.why === 'save'),
    'the new ticket starts its own copies',
  )
  // bringing it back again does not clash with the one that is there
  const again = restoreTicket(d, gone, user, 'st_1')
  assert.equal(again.name, 'Cafe (2)')
  // the copy is independent of the live ticket
  back.lines[0].qty = 99
  assert.equal(gone.lines[0].qty, 2)
  const paid = archiveTicket(d, { ...t, openId: 'ot_9' }, 'paid', { by: 'e1', receiptNo: 'X-1' })
  assert.equal(restoreTicket(d, paid, user, 'st_1'), null)
})

test("a till keeps 30 days of its own shop's copies; the cloud and Back Office keep more", () => {
  const day = 86400000,
    now = Date.now()
  const mkDb = () => {
    const d = mk()
    d.ticketHistory = [
      { id: 'a', at: now - 2 * day, storeId: 'st_1' },
      { id: 'b', at: now - 40 * day, storeId: 'st_1' },
      { id: 'c', at: now - 2 * day, storeId: 'st_2' },
      { id: 'e', at: now - 100 * day, storeId: 'st_1' },
    ]
    return d
  }
  const till = mkDb()
  prune(till, 90, 'st_1')
  assert.deepEqual(
    till.ticketHistory.map((h) => h.id),
    ['a'],
    'own shop, last 30 days',
  )
  const bo = mkDb()
  prune(bo, 90, null)
  assert.deepEqual(
    bo.ticketHistory.map((h) => h.id),
    ['a', 'b', 'c'],
    'Back Office: all shops, 90 days',
  )
})
