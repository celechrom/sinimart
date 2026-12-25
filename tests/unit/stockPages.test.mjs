// The cloud's stock totals come in pages of 1,000. The database is free to give every page in a different order unless
// it is told the order: on 25 Dec 2026 one refresh missed 733 of 3,727 numbers, and each of them showed 0 on the till.
import './resolve.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.window ||= globalThis
globalThis.localStorage ||= { getItem: () => null, setItem() {}, removeItem() {} }
const { Cloud } = await import('../../src/core/cloud.js')

const rows = Array.from({ length: 3727 }, (_, i) => ({
  item_id: 'i_' + String(Math.floor(i / 2)).padStart(5, '0'),
  store_id: i % 2 ? 'st_2' : 'st_1',
  qty: i + 1,
}))
// like the real database: the first page comes scrambled and the others sorted, unless an order is asked for
const scrambled = rows.map((_, i) => rows[(i * 1009) % rows.length])
function client() {
  const query = () => {
    const by = []
    const q = {
      select: () => q,
      eq: () => q,
      order: (c) => (by.push(c), q),
      range: async (a, b) => {
        const fixed = by.includes('item_id') && by.includes('store_id')
        return { data: (fixed || a > 0 ? rows : scrambled).slice(a, b + 1), error: null }
      },
    }
    return q
  }
  return { from: query }
}

test('a stock refresh brings every number, also when the database orders each page its own way', async () => {
  let got
  const c = new Cloud({ orgId: 'o' }, { client: client(), setStock: (l) => (got = l) })
  await c.refreshStock()
  assert.equal(c.status.error, null)
  const missing = rows.filter((r) => got[r.item_id + '|' + r.store_id] !== r.qty)
  assert.equal(missing.length, 0, `${missing.length} stock numbers missing`)
})
