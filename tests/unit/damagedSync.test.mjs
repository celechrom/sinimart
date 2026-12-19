// The Damaged list (returns kept apart from the shelf) syncs between devices like every other list,
// and what a device held before it was synced goes to the cloud once.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)
const kept = new Map()
globalThis.localStorage = {
  getItem: (k) => (kept.has(k) ? kept.get(k) : null),
  setItem: (k, v) => kept.set(k, String(v)),
  removeItem: (k) => kept.delete(k),
}
globalThis.window ??= globalThis

const { diffDb, applyRow, sendOldLists, loadCfg, saveCfg, ARRAY_COLLS } = await import('../../src/core/cloud.js')
const { seedDb } = await import('../../src/core/data.js')

const entry = (id, extra = {}) => ({
  id,
  at: 1,
  itemId: 'i_1',
  storeId: 'st_1',
  qty: 1,
  reason: 'Damaged',
  receiptNo: 'AB1-00001',
  by: 'e_1',
  ...extra,
})

test('a damaged return made on a till reaches the other devices, and so does putting it back in stock', () => {
  assert.ok(ARRAY_COLLS.includes('damaged'))
  const till = seedDb()
  const sold = produce(till, (d) => {
    d.damaged.push(entry('dm_1'))
  })
  const sent = diffDb(till, sold)
  assert.deepEqual(sent, [{ coll: 'damaged', id: 'dm_1', data: entry('dm_1') }])
  // Back Office on another device receives it…
  let office = produce(seedDb(), (d) => {
    for (const c of sent) applyRow(d, { coll: c.coll, id: c.id, data: c.data, deleted: false })
  })
  assert.deepEqual(office.damaged, [entry('dm_1')])
  // …puts it back in stock, and the till sees that it is dealt with
  const done = produce(office, (d) => {
    d.damaged[0].done = true
  })
  const back = diffDb(office, done)
  assert.equal(back.length, 1)
  const till2 = produce(sold, (d) => {
    for (const c of back) applyRow(d, { coll: c.coll, id: c.id, data: c.data, deleted: false })
  })
  assert.equal(till2.damaged[0].done, true)
})

test('what a device already held goes to the cloud once', () => {
  saveCfg({ orgId: 'o1', device: 'AB1' })
  const queued = []
  const engine = { enqueue: (ch) => queued.push(...ch) }
  const db = { ...seedDb(), damaged: [entry('dm_1'), entry('dm_2', { done: true })] }
  assert.equal(sendOldLists(engine, db), 2)
  assert.deepEqual(
    queued.map((c) => [c.coll, c.id, c.data.done || false]),
    [
      ['damaged', 'dm_1', false],
      ['damaged', 'dm_2', true],
    ],
  )
  assert.equal(loadCfg().damagedSent, true)
  assert.equal(loadCfg().device, 'AB1', 'the rest of the device settings stay')
  assert.equal(sendOldLists(engine, db), 0, 'not again')
  assert.equal(queued.length, 2)
  // a device with nothing in the list is marked too
  kept.clear()
  saveCfg({ orgId: 'o1' })
  assert.equal(sendOldLists(engine, seedDb()), 0)
  assert.equal(loadCfg().damagedSent, true)
})
