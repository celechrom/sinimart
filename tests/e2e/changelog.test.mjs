// Saving only what changed (the change log, src/core/persist.js). These tests check that nothing a till saves is
// lost or doubled: after a restart, with an app that only reads the records (the version before this was switched
// on), next to records left behind by an older version, and with two tabs selling at the same moment.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'
import { fakeCloud } from './fakecloud.mjs'

let server, browser
before(async () => {
  server = await serve(builds.demo)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const BARCODE = '9556001000059' // CHOCOLATE MALT 1KG
// what the device storage holds: the whole copy, the change records, and the two read together the way the app does
const stored = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('sinimart-data')
        r.onsuccess = () => {
          const t = r.result.transaction('kv'),
            s = t.objectStore('kv')
          const g = s.get('db'),
            l = s.getAll(IDBKeyRange.bound(['log'], ['log', []])),
            st = s.get('stamp')
          t.oncomplete = () => {
            const d = g.result,
              recs = l.result
            const count = (x) => ({
              sales: x.receipts.filter((y) => y.type === 'sale').length,
              stock: x.items.find((i) => i.barcode === '9556001000059').stockBy.st_1,
              old: x.receipts.some((y) => y.id === 'r_old') || x.stockMoves.some((y) => y.id === 'm_old'),
              company: x.settings.companyName || null,
              limits: x.customers.every((y) => y.creditLimit !== undefined),
            })
            const whole = { ...count(d), stamp: d._stamp }
            const byFrom = new Map(recs.map((x) => [x.from, x]))
            let at = d._stamp,
              used = 0
            for (let x; (x = byFrom.get(at)) && used < recs.length; used++) {
              for (const e of x.ch) {
                if (e.gone) {
                  delete d[e.k]
                  continue
                }
                if (!e.at) {
                  d[e.k] = e.all
                  continue
                }
                let list = d[e.k]
                for (const [i, v] of e.at) list[i] = v
                if (e.del.length) {
                  const dead = new Set(e.del)
                  list = list.filter((_, i) => !dead.has(i))
                }
                for (const v of e.add) list.push(v)
                d[e.k] = list
              }
              at = x.to
            }
            res({ whole, records: recs.length, used, ...count(d), stampOk: at === st.result })
          }
        }
      }),
  )
// The whole copy written again by hand, with everything read so far laid into it (as a version that writes no change
// records leaves a device) and then changed: old records put in, settings and permissions taken back to an older shape.
const rewrite = (page, how) =>
  page.evaluate(
    (how) =>
      new Promise((res) => {
        const r = indexedDB.open('sinimart-data')
        r.onsuccess = () => {
          const t = r.result.transaction('kv', 'readwrite'),
            s = t.objectStore('kv')
          const g = s.get('db'),
            l = s.getAll(IDBKeyRange.bound(['log'], ['log', []]))
          l.onsuccess = () => {
            const d = g.result
            const byFrom = new Map(l.result.map((x) => [x.from, x]))
            for (let x, at = d._stamp, left = l.result.length; left > 0 && (x = byFrom.get(at)); left--, at = x.to)
              for (const e of x.ch) {
                if (e.gone) delete d[e.k]
                else if (!e.at) d[e.k] = e.all
                else {
                  let list = d[e.k]
                  for (const [i, v] of e.at) list[i] = v
                  const dead = new Set(e.del)
                  list = list.filter((_, i) => !dead.has(i))
                  list.push(...e.add)
                  d[e.k] = list
                }
              }
            const long = Date.now() - 200 * 86400000
            if (how.oldHistory) {
              d.receipts.unshift({ id: 'r_old', no: 'OLD-1', type: 'sale', date: long, storeId: 'st_1', total: 1 })
              d.receipts[0].lines = []
              d.receipts[0].payments = []
              d.stockMoves.unshift({ id: 'm_old', date: long, itemId: d.items[0].id, storeId: 'st_1', qty: -1 })
            }
            if (how.olderShape) {
              delete d.settings.companyName
              for (const c of d.customers) delete c.creditLimit
            }
            d._stamp = 'rewritten-' + Math.random().toString(36).slice(2)
            s.put(d._stamp, 'stamp')
            s.put(d, 'db')
            s.delete(IDBKeyRange.bound(['log'], ['log', []]))
          }
          t.oncomplete = res
        }
      }),
    how,
  )
// change records are written unless the test switched them off on this device
const logDevice = async (opts) => {
  const d = await device(browser, opts)
  await d.context.addInitScript(() => {
    window.__SM_LOG_SAVES = localStorage.getItem('test-log-saves') !== '0'
  })
  return d
}

async function signIn(page) {
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green')
    .or(button('Menu', { exact: true }))
    .or(page.locator('.login'))
    .or(button('OPEN SHIFT'))
    .first()
    .waitFor()
  if (await button('Sini Mart Riana Green').count()) await button('Sini Mart Riana Green').click()
  if (await page.locator('.login').count()) await page.keyboard.type('1111')
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
    await button('Menu', { exact: true }).waitFor()
  }
  return button
}
const sell = async (page, button) => {
  await page.bringToFront()
  await page.keyboard.type(BARCODE)
  await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await button(/new sale/i).click()
}
// the last save lands a moment after the screen shows the sale
const settled = async (page, want) => {
  let s = await stored(page)
  for (let i = 0; i < 80 && s.sales < want; i++) {
    await page.waitForTimeout(100)
    s = await stored(page)
  }
  await page.waitForTimeout(400)
  return stored(page)
}

test('sales are written as small change records, and are all there after a restart', { timeout: 180000 }, async () => {
  const d = await logDevice()
  const { page } = d
  let button = await signIn(page)
  await page.waitForTimeout(500)
  const start = await stored(page)
  for (let k = 0; k < 4; k++) await sell(page, button)
  let now = await settled(page, start.sales + 4)
  assert.equal(now.sales - start.sales, 4, 'whole copy + change records hold every sale')
  assert.equal(start.stock - now.stock, 4)
  assert.ok(
    now.records >= 3 && now.used === now.records,
    `the later sales are change records (${now.records}), each following on from the one before`,
  )
  assert.ok(now.whole.sales < now.sales, 'the whole copy was not written again for them')
  assert.equal(now.stampOk, true)
  // close and open the app: everything is read back, and the next sale goes on from there
  button = await signIn(page)
  await sell(page, button)
  now = await settled(page, start.sales + 5)
  assert.equal(now.sales - start.sales, 5)
  assert.equal(start.stock - now.stock, 5)
  assert.equal(now.used, now.records)
  assert.equal(now.stampOk, true)
  assert.deepEqual(d.errors, [])
  await d.context.close()
})

test('a restart does not write the whole shop data again', { timeout: 180000 }, async () => {
  const d = await logDevice()
  const { page } = d
  let button = await signIn(page)
  await page.waitForTimeout(500)
  const start = await stored(page)
  for (let k = 0; k < 3; k++) await sell(page, button)
  const before = await settled(page, start.sales + 3)
  assert.ok(before.records >= 2)
  // close and open the app (as an update does, or the next morning), sign in and sell
  button = await signIn(page)
  await sell(page, button)
  const now = await settled(page, start.sales + 4)
  assert.equal(now.whole.stamp, before.whole.stamp, 'the whole copy was written again after the restart')
  assert.ok(now.records > before.records, 'the sale after the restart is one more change record')
  assert.equal(now.used, now.records, 'every record follows on from the one before, across the restart')
  assert.equal(now.stampOk, true)
  assert.equal(now.sales - start.sales, 4)
  assert.equal(start.stock - now.stock, 4)
  // and again: what the app reads back is all of it (its next sale is counted from the right stock and list)
  button = await signIn(page)
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav [data-page="receipts"]').click()
  await page.locator('.tbl tbody tr, .list-item').first().waitFor()
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav [data-page="pos"]').first().click()
  await sell(page, button)
  const end = await settled(page, start.sales + 5)
  assert.equal(end.sales - start.sales, 5)
  assert.equal(start.stock - end.stock, 5)
  assert.equal(end.used, end.records)
  assert.equal(end.stampOk, true)
  assert.equal(end.whole.stamp, before.whole.stamp)
  assert.deepEqual(d.errors, [])
  await d.context.close()
})

test('history dropped at start-up stays dropped after the next restart', { timeout: 180000 }, async () => {
  const d = await logDevice()
  await d.context.addInitScript(fakeCloud) // a till connected to the cloud keeps 90 days of history
  const { page } = d
  let button = await signIn(page)
  await sell(page, button)
  const first = await settled(page, 1)
  // a sale and a stock move from 200 days ago are on the device
  await rewrite(page, { oldHistory: true })
  const had = await stored(page)
  assert.equal(had.whole.old, true)
  assert.equal(had.records, 0)
  // the app starts: they are dropped from what it works with; the first save says so as a change record
  button = await signIn(page)
  await sell(page, button)
  const now = await settled(page, first.sales + 1)
  assert.equal(now.old, false, 'the old sale is still there when the copy and its records are read together')
  assert.equal(now.whole.old, true, 'the whole copy itself was not written again')
  assert.equal(now.whole.stamp, had.whole.stamp)
  assert.ok(now.records >= 1 && now.used === now.records)
  assert.equal(now.sales - first.sales, 1)
  // the next start reads the same: no old sale, and the new one is there
  button = await signIn(page)
  await sell(page, button)
  const end = await settled(page, first.sales + 2)
  assert.equal(end.old, false)
  assert.equal(end.sales - first.sales, 2)
  // (stock is not looked at here: with a cloud, the stock a till shows is the cloud's, and the stand-in cloud has none)
  assert.equal(end.used, end.records)
  assert.equal(end.stampOk, true)
  assert.deepEqual(d.errors, [])
  await d.context.close()
})

test(
  'when starting changes a part that is not a list, the whole copy is written, as before',
  { timeout: 180000 },
  async () => {
    const d = await logDevice()
    const { page } = d
    let button = await signIn(page)
    await sell(page, button)
    const first = await settled(page, 1)
    // data in an older shape: the settings have no company name yet, and customers no credit limit
    await rewrite(page, { olderShape: true })
    const had = await stored(page)
    assert.deepEqual([had.whole.company, had.whole.limits], [null, false])
    // The app starts and fills both in. The customers are changed where they are (no change record would carry them),
    // and the settings show that something was brought up to date: so the whole copy is written.
    button = await signIn(page)
    await sell(page, button)
    const now = await settled(page, first.sales + 1)
    assert.notEqual(now.whole.stamp, had.whole.stamp, 'the whole copy was not written')
    assert.ok(now.company, 'the company name is stored')
    assert.equal(now.limits, true, 'the customers are stored with their limit')
    assert.equal(now.sales - first.sales, 1)
    // after that, a restart goes back to change records
    button = await signIn(page)
    await sell(page, button)
    const end = await settled(page, first.sales + 2)
    assert.deepEqual([end.company, end.limits], [now.company, true])
    assert.equal(end.whole.stamp, now.whole.stamp)
    assert.equal(end.sales - first.sales, 2)
    assert.equal(end.stampOk, true)
    assert.deepEqual(d.errors, [])
    await d.context.close()
  },
)

test('an app that only reads change records (what the shops run now) loses nothing', { timeout: 180000 }, async () => {
  const d = await logDevice()
  const { page } = d
  let button = await signIn(page)
  await page.waitForTimeout(500)
  const start = await stored(page)
  for (let k = 0; k < 3; k++) await sell(page, button)
  let now = await settled(page, start.sales + 3)
  assert.ok(now.records >= 2)
  // the same device, with writing of change records switched off
  await page.evaluate(() => localStorage.setItem('test-log-saves', '0'))
  button = await signIn(page)
  for (let k = 0; k < 2; k++) await sell(page, button)
  now = await settled(page, start.sales + 5)
  assert.equal(now.whole.sales - start.sales, 5, 'every sale is in the whole copy')
  assert.equal(now.records, 0)
  assert.equal(start.stock - now.stock, 5)
  assert.deepEqual(d.errors, [])
  await d.context.close()
})

test('change records left behind by an older version are never used', { timeout: 180000 }, async () => {
  const d = await logDevice()
  const { page } = d
  let button = await signIn(page)
  await page.waitForTimeout(500)
  for (let k = 0; k < 3; k++) await sell(page, button)
  const had = await settled(page, 0)
  assert.ok(had.records >= 2)
  // an older version opens the device: it sees only the whole copy, and writes a whole copy with its own stamp
  await page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('sinimart-data')
        r.onsuccess = () => {
          const t = r.result.transaction('kv', 'readwrite'),
            s = t.objectStore('kv'),
            g = s.get('db')
          g.onsuccess = () => {
            const db = g.result
            db._stamp = 'old-version'
            db.settings.storeName = 'OLD VERSION WAS HERE'
            s.put(db._stamp, 'stamp')
            s.put(db, 'db')
          }
          t.oncomplete = res
        }
      }),
  )
  const old = await stored(page)
  assert.equal(old.used, 0, 'none of the left-over records follows on from that copy')
  // the new version again: it goes on from the older version's copy
  button = await signIn(page)
  for (let k = 0; k < 2; k++) await sell(page, button)
  const now = await settled(page, old.whole.sales + 2)
  assert.equal(
    now.sales - old.whole.sales,
    2,
    "two new sales on top of the older version's copy — the left-over ones are not laid on it again",
  )
  assert.equal(old.whole.stock - now.stock, 2)
  assert.equal(now.stampOk, true)
  assert.equal(
    await page.evaluate(
      () =>
        new Promise((res) => {
          const r = indexedDB.open('sinimart-data')
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('db')
            g.onsuccess = () => res(g.result.settings.storeName)
          }
        }),
    ),
    'OLD VERSION WAS HERE',
  )
  assert.deepEqual(d.errors, [])
  await d.context.close()
})

test('two tabs selling at the same moment keep every sale, with change records on', { timeout: 240000 }, async () => {
  const d = await logDevice()
  const A = d.page,
    B = await d.context.newPage()
  B.setDefaultTimeout(10000)
  const bA = await signIn(A),
    bB = await signIn(B)
  await A.waitForTimeout(500)
  const start = await stored(A)
  const ROUNDS = 8
  for (let k = 0; k < ROUNDS; k++) await Promise.all([sell(A, bA), sell(B, bB)])
  // then one tab alone for a while (change records), and the other joins in again
  for (let k = 0; k < 3; k++) await sell(A, bA)
  await sell(B, bB)
  const now = await settled(A, start.sales + ROUNDS * 2 + 4)
  assert.equal(now.sales - start.sales, ROUNDS * 2 + 4, 'every sale from both tabs is stored')
  assert.equal(start.stock - now.stock, ROUNDS * 2 + 4, 'the stock went down for every sale')
  assert.equal(now.stampOk, true)
  assert.deepEqual(d.errors, [])
  await d.context.close()
})
