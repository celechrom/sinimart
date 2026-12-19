// A phone that runs both the POS and Back Office keeps ONE copy of the shop data, which both apps read. The POS dropped
// other shops' sales from it at every start (a till only needs its own shop), so Back Office on that phone showed only
// the other shops' sales from after the POS last started: 13 Dec 2026, 1:08 pm, Riana Green "Today" showed 7 receipts,
// RM 151.90, when the cloud had 21, RM 438.10. The shop a till kept was also the one chosen when the device was
// connected, not the shop the till is in now.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { tillShopToKeep, fillOtherShops, applyHistoryRow, indexer } = await import('../../src/core/cloud.js')

const DAY = 86400000,
  now = Date.parse('2026-12-14T08:00:00+08:00')

test("a till keeps only its own shop's history, unless Back Office is used on the same device", () => {
  // Back Office never drops another shop
  assert.equal(tillShopToKeep('bo', { posStore: 'st_2' }, 'st_2', now), null)
  // a dedicated till keeps the shop it is in now, not the one it was connected in
  assert.equal(tillShopToKeep('pos', { posStore: 'st_2' }, 'st_1', now), 'st_1')
  assert.equal(tillShopToKeep('pos', { posStore: 'st_2' }, null, now), 'st_2')
  assert.equal(tillShopToKeep('pos', {}, null, now), null)
  // Back Office opened on this device in the last 30 days: the till keeps every shop
  assert.equal(tillShopToKeep('pos', { posStore: 'st_2', boUsed: now - 3 * DAY }, 'st_2', now), null)
  assert.equal(tillShopToKeep('pos', { posStore: 'st_2', boUsed: now - 31 * DAY }, 'st_2', now), 'st_2')
})

test("Back Office gets back the other shops' history a till dropped, without moving stock again", async () => {
  const rows = [
    {
      coll: 'receipts',
      id: 'r_rg1',
      data: { id: 'r_rg1', storeId: 'st_1', date: now - 5 * 3600e3, total: 24.7 },
      deleted: false,
    },
    {
      coll: 'stockMoves',
      id: 'm_rg1',
      data: { id: 'm_rg1', storeId: 'st_1', itemId: 'i1', qty: -2, date: now - 5 * 3600e3 },
      deleted: false,
    },
    {
      coll: 'receipts',
      id: 'r_kept',
      data: { id: 'r_kept', storeId: 'st_1', date: now - 3600e3, total: 9 },
      deleted: false,
    },
  ]
  const asked = []
  const query = (calls) => {
    const q = new Proxy(
      {},
      {
        get: (_, k) =>
          k === 'then'
            ? (ok) => ok({ data: rows, error: null })
            : (...a) => {
                calls.push([k, ...a])
                return q
              },
      },
    )
    return q
  }
  const client = {
    from: (t) => ({
      select: (cols) => {
        const calls = [
          ['from', t],
          ['select', cols],
        ]
        asked.push(calls)
        return query(calls)
      },
    }),
  }
  const got = []
  const n = await fillOtherShops(client, 'o1', 90, 'st_2', (r) => got.push(...r), now)
  assert.equal(n, 3)
  assert.equal(asked.length, 1, 'one page is enough for three rows')
  const call = (k) => asked[0].filter((x) => x[0] === k)
  // only history, of the other shops, for the days a device keeps
  assert.deepEqual(call('in'), [['in', 'coll', ['receipts', 'stockMoves', 'ticketHistory']]])
  assert.deepEqual(call('neq'), [['neq', 'store_id', 'st_2']])
  assert.deepEqual(call('gte'), [['gte', 'ts', now - 90 * DAY]])
  assert.ok(call('eq').some((x) => x[1] === 'org_id' && x[2] === 'o1'))

  // applied: missing records come in, a record already here stays as it is, and stock is not moved again
  // (the stock levels from the cloud already count every move)
  const d = {
    receipts: [{ id: 'r_kept', storeId: 'st_1', date: now - 3600e3, total: 9, note: 'mine' }],
    stockMoves: [],
    ticketHistory: [],
    items: [{ id: 'i1', stockBy: { st_1: 10 } }],
  }
  const at = indexer()
  for (const r of got) applyHistoryRow(d, r, at)
  assert.deepEqual(d.receipts.map((r) => r.id).sort(), ['r_kept', 'r_rg1'])
  assert.equal(d.receipts.find((r) => r.id === 'r_kept').note, 'mine')
  assert.equal(d.stockMoves.length, 1)
  assert.deepEqual(d.items[0].stockBy, { st_1: 10 })
  // anything that is not history is left alone
  applyHistoryRow(d, { coll: 'items', id: 'i9', data: { id: 'i9' } }, at)
  assert.equal(d.items.length, 1)
})
