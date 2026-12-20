// Price levels are listed A–Z on every screen, like the other lists people pick from.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { sortedView } = await import('../../src/core/sorted.js')

const shop = (levels) => ({ items: [], settings: { storeName: 'S', priceLevels: levels } })

test('price levels are shown A–Z, the saved order is kept', () => {
  const db = shop([
    { id: 'b', name: 'Wholesale' },
    { id: 'a', name: 'Agent' },
    { id: 'c', name: 'Member 10' },
    { id: 'd', name: 'Member 2' },
  ])
  assert.deepEqual(
    sortedView(db).settings.priceLevels.map((l) => l.id),
    ['a', 'd', 'c', 'b'],
  )
  assert.deepEqual(
    db.settings.priceLevels.map((l) => l.id),
    ['b', 'a', 'c', 'd'],
  )
})

test('the same settings give the same view (screens do not redraw for nothing)', () => {
  const db = shop([
    { id: 'b', name: 'B' },
    { id: 'a', name: 'A' },
  ])
  const next = { ...db } // another change elsewhere, settings untouched
  assert.equal(sortedView(db).settings, sortedView(next).settings)
})
