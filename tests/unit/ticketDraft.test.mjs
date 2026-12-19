// The ticket being rung up is kept on the device, so a lock, a reload or an app update does not lose it.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const kept = new Map()
globalThis.localStorage = {
  getItem: (k) => (kept.has(k) ? kept.get(k) : null),
  setItem: (k, v) => kept.set(k, String(v)),
  removeItem: (k) => kept.delete(k),
}
const { emptyTicket, loadDraft, saveDraft } = await import('../../src/sales/ticketDraft.js')
const { setLatestDb } = await import('../../src/core/live.js')

const ringing = () => ({
  ...emptyTicket(),
  lines: [{ key: 'a', itemId: 'i1', name: 'MILO', price: 2.5, qty: 2 }],
  customerId: 'c1',
})

test('a ticket being rung up is kept under sinimart-draft-<shop> and read back', () => {
  kept.clear()
  saveDraft('st_2', ringing())
  assert.deepEqual([...kept.keys()], ['sinimart-draft-st_2'])
  assert.deepEqual(loadDraft('st_2'), ringing())
  assert.equal(loadDraft('st_1'), null, "another shop's till has its own")
})

test('an empty ticket is not kept', () => {
  kept.clear()
  saveDraft('st_2', ringing())
  saveDraft('st_2', emptyTicket())
  assert.equal(kept.size, 0)
  assert.equal(loadDraft('st_2'), null)
})

test('a ticket whose sale is already on the device is not offered for payment again', () => {
  kept.clear()
  saveDraft('st_2', { ...ringing(), paidAs: 'r_9' })
  setLatestDb({ receipts: [] })
  assert.deepEqual(loadDraft('st_2'), ringing(), 'the receipt did not reach the device: the ticket stays')
  setLatestDb({ receipts: [{ id: 'r_9' }] })
  assert.equal(loadDraft('st_2'), null)
})
