// The activity log is worked out from the data before and after a change.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { activityOf, addActivity } = await import('../../src/core/activity.js')

const base = () => ({
  settings: { storeName: 'Sini Mart', nextReceiptNo: 1 },
  items: [{ id: 'i1', name: 'MILO', price: 5, priceBy: {}, stockBy: { st_1: 3 } }],
  employees: [{ id: 'e1', name: 'Ann', pinHash: 'aaa' }],
  customers: [{ id: 'c1', name: 'Bo', points: 1 }],
  devices: [{ id: 'AB1', name: 'POS AB1', lastSeen: 1 }],
})
const who = { employeeId: 'e1', app: 'bo', storeId: null }

test('a price change is written with the old and new value; stock and receipt numbers are not', () => {
  const a = base()
  const b = {
    ...a,
    items: [{ ...a.items[0], price: 6, priceBy: { st_1: 6.5 }, stockBy: { st_1: 1 } }],
    settings: { ...a.settings, nextReceiptNo: 2 },
  }
  const out = activityOf(a, b)
  assert.equal(out.length, 1)
  assert.deepEqual(out[0].changes, [
    { f: 'price', from: '5', to: '6' },
    { f: 'priceBy.st_1', from: '', to: '6.5' },
  ])
})

test('adding and deleting are lines of their own; sales and heartbeats are not', () => {
  const a = base()
  assert.deepEqual(
    activityOf(a, { ...a, items: [] }).map((e) => [e.action, e.name]),
    [['deleted', 'MILO']],
  )
  assert.deepEqual(
    activityOf(a, { ...a, items: [...a.items, { id: 'i2', name: 'TEA' }] }).map((e) => [e.action, e.name]),
    [['added', 'TEA']],
  )
  assert.deepEqual(
    activityOf(a, {
      ...a,
      customers: [{ ...a.customers[0], points: 9, visits: 2 }],
      devices: [{ ...a.devices[0], lastSeen: 99 }],
    }),
    [],
  )
})

test('a PIN is never copied into the log', () => {
  const a = base()
  const out = activityOf(a, { ...a, employees: [{ ...a.employees[0], pinHash: 'bbb' }] })
  assert.deepEqual(out[0].changes, [{ f: 'PIN', from: '', to: '(changed)' }])
  assert.ok(!JSON.stringify(out).includes('bbb'))
})

test('a big import is one line, and typing in a box keeps one line', () => {
  const a = base()
  const many = Array.from({ length: 50 }, (_, i) => ({ id: 'n' + i, name: 'N' + i }))
  const out = activityOf(a, { ...a, items: [...a.items, ...many] })
  assert.equal(out.length, 1)
  assert.equal(out[0].n, 50)
  const d = {}
  const step = (from, to) => activityOf({ ...a, settings: { storeName: from } }, { ...a, settings: { storeName: to } })
  addActivity(d, step('Sini', 'Sini M'), who, 1000)
  addActivity(d, step('Sini M', 'Sini Mart'), who, 2000)
  assert.equal(d.activityLog.length, 1)
  assert.deepEqual(d.activityLog[0].changes, [{ f: 'storeName', from: 'Sini', to: 'Sini Mart' }])
})

const { activityFeed } = await import('../../src/reports/activityFeed.js')
const { demoDb } = await import('../../src/core/demo.js')

test('the timeline puts changes, sales and shifts together, newest first, and hides cost from staff who may not see it', () => {
  const d = demoDb()
  const a = { settings: d.settings, items: [{ id: 'x', name: 'MILO', cost: 3 }] }
  d.activityLog = []
  addActivity(d, activityOf(a, { ...a, items: [{ id: 'x', name: 'MILO', cost: 4 }] }), who)
  const feed = activityFeed(d)
  assert.equal(feed[0].what, 'Item changed')
  assert.match(feed[0].detail, /MILO — cost: 3 → 4/)
  assert.ok(feed.some((e) => e.group === 'sales'))
  assert.ok(feed.every((e, i) => !i || feed[i - 1].at >= e.at))
  assert.ok(!activityFeed(d, { canCost: false }).some((e) => /cost: 3/.test(e.detail)))
})
