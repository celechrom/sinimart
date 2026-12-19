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

// The quick feed is held to the plain one (every line built, the early ones left out afterwards).
const { activityFeedPlain } = await import('./activityFeedPlain.mjs')
const DAY = 86400000,
  NOW = Date.UTC(2026, 11, 19, 10)
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
// a shop with every kind of record the feed reads, spread over 120 days. Times fall on eighths of a day so that many
// lines share one moment (their order must hold as well), and a few records have no time at all.
function busyShop(seed, { logged = 60 } = {}) {
  const rnd = rng(seed)
  const pick = (l) => l[Math.floor(rnd() * l.length)]
  const some = (n, make) => Array.from({ length: n }, (_, k) => make(k))
  const when = (days = 120) => (rnd() < 0.03 ? undefined : NOW - Math.floor(rnd() * days * 8) * (DAY / 8))
  const shop = () => pick(['st_1', 'st_2', undefined])
  const who = () => pick(['e1', 'e2', undefined])
  const items = some(40, (k) => ({ id: 'i' + k, name: 'ITEM ' + k }))
  items.push({ id: 'i3', name: 'A SECOND ITEM WITH THE ID OF ITEM 3' }) // the first one is the one that is named
  const item = () => pick(['i0', 'i3', 'i17', 'i39', 'gone'])
  return {
    settings: { currency: 'RM' },
    stores: [
      { id: 'st_1', name: 'Riana Green' },
      { id: 'st_2', name: 'Hamilton' },
    ],
    categories: [{ id: 'c1', name: 'DRINKS' }],
    suppliers: [{ id: 's1', name: 'GARDENIA' }],
    roles: [{ id: 'r1', name: 'Cashier' }],
    items,
    // the log of changes starts 60 days back; older price changes come from the price history
    activityLog: !logged
      ? undefined
      : some(logged, () => {
          const kind = pick(['session', 'changed', 'changed', 'costonly', 'many', 'settings', 'added'])
          const at = when(60)
          if (kind === 'session')
            return {
              at,
              coll: 'session',
              action: pick(['signed in', 'signed out']),
              name: 'Ann',
              app: pick(['bo', 'pos']),
              device: pick(['AB1', '']),
              storeId: shop(),
              employeeId: who(),
            }
          if (kind === 'many')
            return { at, coll: 'items', area: 'Item', action: 'added', n: 50, name: 'N0', employeeId: who() }
          const changes =
            kind === 'added'
              ? undefined
              : kind === 'costonly'
                ? [{ f: pick(['cost', 'costBy.st_1']), from: '3', to: '4' }]
                : some(1 + Math.floor(rnd() * 3), () =>
                    pick([
                      { f: 'price', from: '5', to: '6' },
                      { f: 'cost', from: '3', to: '4' },
                      { f: 'priceBy.st_2', from: '', to: '6.5' },
                      { f: 'categoryId', from: 'c1', to: 'nope' },
                      { f: 'supplierId', from: '', to: 's1' },
                      { f: 'roleId', from: 'r1', to: '' },
                      { f: 'PIN', from: '', to: '(changed)' },
                      { f: 'posPerms.refund', from: 'false', to: 'true' },
                    ]),
                  )
          return {
            at,
            coll: kind === 'settings' ? 'settings' : 'items',
            area: kind === 'settings' ? 'Settings' : pick(['Item', 'Employee', 'Purchase order', 'Something new']),
            action: kind === 'added' ? 'added' : 'changed',
            name: 'MILO',
            changes,
            storeId: shop(),
            employeeId: who(),
          }
        }),
    auditLog: some(45, () => ({
      at: when(),
      type: pick(['payout', 'no_sale', 'topup', 'transfer_short', 'below_zero', 'void_line', 'price_override']),
      detail: pick(['MILO', '', undefined]),
      ticket: pick(['T-4', undefined]),
      amount: pick([0, 12.5, -3, undefined]),
      storeId: shop(),
      employeeId: who(),
    })),
    receipts: some(45, (k) => ({
      date: when(),
      type: pick(['sale', 'sale', 'sale', 'refund', 'ticket_payment']),
      total: pick([12.3, 0, -4, 1500]),
      no: 'A' + k,
      lines: pick([
        undefined,
        [{ qty: 1, name: 'MILO' }],
        [
          { qty: 2, name: 'ROTI' },
          { qty: 0.5, name: 'GULA' },
        ],
      ]),
      payments: pick([undefined, [{ type: 'Cash' }], [{ type: 'Cash' }, { type: 'DuitNow QR' }]]),
      storeId: shop(),
      employeeId: who(),
    })),
    shifts: some(30, () => ({
      openedAt: when(),
      closedAt: pick([when(), undefined, 0]),
      startCash: pick([100, undefined]),
      actualCash: pick([250.5, undefined]),
      openedBy: who(),
      closedBy: who(),
      storeId: shop(),
      moves: pick([
        undefined,
        [{ kind: 'in', at: when(), note: 'float', by: who(), amount: 50 }],
        [
          { kind: 'out', at: when(), note: 'ice', by: who(), amount: 8 },
          { kind: 'in', at: when(), note: '', by: who(), amount: 20 },
        ],
      ]),
    })),
    stockMoves: some(50, () => ({
      date: when(),
      reason: pick(['Sale', 'Refund', 'Transfer in', 'Receive items', 'Stock count', 'Damaged', 'Return to supplier']),
      itemId: item(),
      qty: pick([0, 3, -2, undefined]),
      note: pick(['', 'INV 12', undefined]),
      storeId: shop(),
      by: who(),
    })),
    ticketHistory: some(40, () => ({
      at: when(),
      why: pick(['save', 'replaced', 'merged', 'paid', 'part_paid', 'opened', undefined]),
      name: pick(['Table 4', '', undefined]),
      n: pick([0, 1, 2, 7]),
      total: pick([30, 0, undefined]),
      payments: pick([undefined, [], [{ amount: 10 }, { amount: 5 }], [{}]]),
      storeId: shop(),
      by: who(),
    })),
    timecards: some(35, () => ({ in: when(), out: pick([when(), undefined, 0]), storeId: shop(), employeeId: who() })),
    priceHistory: some(45, () => ({
      at: when(),
      field: pick(['price', 'cost', 'buy']),
      itemId: item(),
      old: pick([null, 2.5, undefined]),
      value: pick([null, 3, 0]),
      source: pick(['', 'Bulk pricing', undefined]),
      storeId: shop(),
      by: who(),
    })),
  }
}
// the start of the period: everything, deep in the 120 days, just after a moment records share, exactly on one, the
// last day, and later than every record
const CUTS = [0, NOW - 100 * DAY, NOW - 30 * DAY + 1, NOW - 7 * DAY, NOW - DAY, NOW + DAY]

test('the activity feed equals building every line and filtering afterwards', () => {
  let lines = 0
  const kinds = new Set()
  const auditNames = { payout: 'Cash paid out', no_sale: 'Drawer opened' }
  // (one shop has no log of changes, one has only a handful of entries with long gaps between them)
  for (const db of [busyShop(1), busyShop(2), busyShop(3, { logged: 0 }), busyShop(5, { logged: 4 })])
    for (const since of CUTS)
      for (const canCost of [true, false]) {
        const opt = { since, canCost, auditNames }
        const quick = activityFeed(db, opt)
        assert.deepEqual(quick, activityFeedPlain(db, opt), `from ${since}, cost ${canCost}`)
        lines += quick.length
        for (const e of quick) kinds.add(e.what.replace(/^(Stock: ).*/, '$1…'))
      }
  // the shops above are not empty ones: every kind of line was compared
  for (const k of [
    'Signed in',
    'Item changed',
    'Settings changed',
    'Cash paid out',
    'price_override',
    'Sale',
    'Exchange',
    'Shift opened',
    'Shift closed',
    'Cash paid in',
    'Stock: …',
    'Ticket part-paid',
    'Clocked in',
    'Clocked out',
    'Price changed',
    'Cost changed',
  ])
    assert.ok(kinds.has(k), `no "${k}" line in the test shops`)
  assert.ok(lines > 3000, `only ${lines} lines compared`)
  assert.deepEqual(activityFeed(busyShop(1)), activityFeedPlain(busyShop(1)))
})

test('nothing is read or written out for a record from before the period', () => {
  const db = busyShop(4)
  const since = NOW - 7 * DAY
  const early = (at) => !(at >= since)
  // the parts only the wording needs: reading one of them on an early record is the slowness this is about
  const guard = (rec, at, parts) => {
    if (!early(rec[at])) return rec
    const g = { ...rec }
    for (const p of parts)
      Object.defineProperty(g, p, {
        get() {
          throw new Error(`"${p}" of a record from before the period was read`)
        },
      })
    return g
  }
  const watched = {
    ...db,
    receipts: db.receipts.map((r) => guard(r, 'date', ['lines', 'payments', 'no'])),
    stockMoves: db.stockMoves.map((x) => guard(x, 'date', ['itemId', 'note', 'qty'])),
    auditLog: db.auditLog.map((e) => guard(e, 'at', ['detail', 'ticket'])),
    ticketHistory: db.ticketHistory.map((t) => guard(t, 'at', ['name', 'n', 'payments'])),
    activityLog: db.activityLog.map((e) => guard(e, 'at', ['changes', 'name'])),
    priceHistory: db.priceHistory.map((h) => guard(h, 'at', ['itemId', 'old', 'value'])),
  }
  // and no item is looked up for them: the list of items is only read when a line that is shown names one
  let itemReads = 0
  const items = new Proxy(db.items, {
    get(t, k, r) {
      if (k === 'find' || k === Symbol.iterator) itemReads++
      return Reflect.get(t, k, r)
    },
  })
  assert.deepEqual(activityFeed({ ...watched, items }, { since }), activityFeedPlain(db, { since }))
  assert.ok(itemReads <= 1, `the item list was read ${itemReads} times`)
})
