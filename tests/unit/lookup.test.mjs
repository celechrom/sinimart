// Looking a record up by its id through a kept Map must give exactly what reading the list gives.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)

const { byId, groupBy } = await import('../../src/core/lookup.js')

function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

test('byId finds what find() finds, and keeps one Map per list', () => {
  const rnd = rng(7)
  // ids repeat on purpose (find() gives the first of them), some records have no id, and 1 is not '1'
  const list = Array.from({ length: 400 }, (_, k) => ({
    id: k % 37 === 0 ? undefined : k % 11 === 0 ? k % 5 : 'r' + Math.floor(rnd() * 250),
    k,
  }))
  const asked = [...new Set(list.map((x) => x.id)), 'r-none', '1', 1, null, undefined, '']
  for (const id of asked)
    assert.equal(
      byId(list).get(id),
      list.find((x) => x.id === id),
      `id ${String(id)}`,
    )
  assert.equal(byId(list), byId(list))
  assert.notEqual(byId(list), byId([...list]))
  assert.equal(byId(undefined).get('a'), undefined)
  assert.equal(byId(null).size, 0)
})

test('byId never keeps a Map of a draft', () => {
  const base = { items: [{ id: 'a', n: 1 }] }
  byId(base.items) // a Map of the plain list exists; the draft must not be answered from it
  const next = produce(base, (d) => {
    assert.equal(byId(d.items).get('a').n, 1)
    d.items.push({ id: 'b', n: 2 })
    assert.equal(byId(d.items).get('b').n, 2)
    d.items[0] = { id: 'a', n: 9 }
    assert.equal(byId(d.items).get('a').n, 9)
    d.items.splice(1, 1)
    assert.equal(byId(d.items).get('b'), undefined)
    // what it gives inside a change can be changed like any other part of the draft
    byId(d.items).get('a').n = 10
  })
  assert.equal(next.items[0].n, 10)
  assert.equal(base.items[0].n, 1)
  assert.equal(byId(next.items).get('a'), next.items[0])
  assert.equal(byId(base.items).get('a'), base.items[0])
})

test('a list that was made longer or shorter in place is read again', () => {
  const list = [{ id: 'a' }]
  assert.equal(byId(list).get('b'), undefined)
  list.push({ id: 'b' })
  assert.equal(byId(list).get('b'), list[1])
  assert.deepEqual(
    groupBy(list, 'id')
      .get('b')
      .map((x) => x.id),
    ['b'],
  )
  list.pop()
  assert.equal(byId(list).get('b'), undefined)
  assert.equal(groupBy(list, 'id').get('b'), undefined)
})

test('groupBy gives what filter() gives, in the same order, and keeps one Map per list and field', () => {
  const rnd = rng(11)
  const list = Array.from({ length: 300 }, (_, k) => ({
    id: 'x' + k,
    parentId: rnd() < 0.3 ? undefined : 'p' + Math.floor(rnd() * 20),
    storeId: rnd() < 0.5 ? 'st_1' : 'st_2',
  }))
  for (const key of ['parentId', 'storeId'])
    for (const v of [...new Set(list.map((x) => x[key])), 'none'])
      assert.deepEqual(
        groupBy(list, key).get(v) || [],
        list.filter((x) => x[key] === v),
        `${key} ${String(v)}`,
      )
  assert.equal(groupBy(list, 'parentId'), groupBy(list, 'parentId'))
  assert.notEqual(groupBy(list, 'parentId'), groupBy(list, 'storeId'))
  assert.equal(groupBy(undefined, 'parentId').get('p1'), undefined)
  const next = produce({ list }, (d) => {
    d.list.push({ id: 'new', parentId: 'p1', storeId: 'st_1' })
    assert.equal(groupBy(d.list, 'parentId').get('p1').at(-1).id, 'new')
  })
  assert.equal(groupBy(next.list, 'parentId').get('p1').at(-1).id, 'new')
  assert.ok(!(groupBy(list, 'parentId').get('p1') || []).some((x) => x.id === 'new'))
})
