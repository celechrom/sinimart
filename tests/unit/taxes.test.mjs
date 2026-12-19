// Settings → Taxes: saving a tax and putting it on items.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)

const { saveTax } = await import('../../src/settings/settingsRules.js')

const shop = () => ({
  taxes: [{ id: 't_old', name: 'SST', rate: 6, enabled: true }],
  items: [
    { id: 'a', name: 'TEA', categoryId: 'drinks', taxIds: [] },
    { id: 'b', name: 'SHIRT', categoryId: 'clothes', hasVariants: true, taxIds: ['t_old'] },
    { id: 'b1', name: 'SHIRT S', parentId: 'b', taxIds: [] }, // a size has no category of its own
    { id: 'b2', name: 'SHIRT M', parentId: 'b' }, // and this one never had a tax
    { id: 'c', name: 'BREAD', categoryId: 'food', taxIds: [] },
    { id: 'd', name: 'ORPHAN SIZE', parentId: 'gone', taxIds: [] },
  ],
})
const withTax = (d, id) => d.items.filter((i) => (i.taxIds || []).includes(id)).map((i) => i.id)

test('a new tax for one category goes on its items and on their sizes, and on nothing else', () => {
  const d = produce(shop(), (d) => {
    saveTax(d, { name: 'Service', rate: 10, enabled: true }, 'clothes')
  })
  const t = d.taxes[1]
  assert.match(t.id, /^t_/)
  assert.deepEqual({ ...t, id: 0 }, { id: 0, name: 'Service', rate: 10, enabled: true })
  assert.deepEqual(withTax(d, t.id), ['b', 'b1', 'b2'])
  assert.deepEqual(d.items[1].taxIds, ['t_old', t.id])
})

test('a tax for all items goes on every item once, and saving it again does not add it twice', () => {
  let d = produce(shop(), (d) => {
    saveTax(d, { id: 't_old', name: 'SST', rate: 8, enabled: true }, 'all')
  })
  assert.equal(d.taxes.length, 1)
  assert.equal(d.taxes[0].rate, 8)
  assert.deepEqual(withTax(d, 't_old'), ['a', 'b', 'b1', 'b2', 'c', 'd'])
  d = produce(d, (d) => {
    saveTax(d, { id: 't_old', name: 'SST', rate: 8, enabled: true }, 'all')
  })
  assert.ok(d.items.every((i) => i.taxIds.length === 1))
})

test('a tax saved without choosing items leaves every item as it was', () => {
  const before = shop()
  const d = produce(before, (d) => {
    saveTax(d, { id: 't_old', name: 'SST 8', rate: 8, enabled: true }, '')
  })
  assert.equal(d.taxes[0].name, 'SST 8')
  assert.equal(d.items, before.items)
})

test('putting a tax on a category reads the item list a few times, not once for every item', () => {
  const n = 600
  const d = {
    taxes: [],
    items: Array.from({ length: n }, (_, k) => ({ id: 'i' + k, categoryId: k % 2 ? 'x' : 'y', taxIds: [] })),
  }
  let reads = 0
  d.items = new Proxy(d.items, {
    get(t, k, r) {
      if (typeof k === 'string' && /^\d+$/.test(k)) reads++
      return Reflect.get(t, k, r)
    },
  })
  saveTax(d, { name: 'Service', rate: 10, enabled: true }, 'x')
  assert.equal(withTax(d, d.taxes[0].id).length, n / 2)
  assert.ok(reads < 10 * n, `${reads} reads of the item list for ${n} items`)
})
