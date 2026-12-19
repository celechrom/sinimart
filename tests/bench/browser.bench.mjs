// How long the till is busy (cannot react to a tap) when it starts, sells and searches, in a real browser,
// with a shop the size of the real one saved on the device.
//   node tests/e2e/build.mjs                         (once, to build the app)
//   node tests/bench/browser.bench.mjs               today's size, at the speed of a shop tablet
//   node tests/bench/browser.bench.mjs 90            after 90 days of sales
//   node tests/bench/browser.bench.mjs 90 1          the same on a computer (1 = no slow-down; default 4 = tablet)
//   BENCH_BUILD=/path/to/another/dist node …         measure another build (to compare before and after)
//   BENCH_LOG=0 node …                               with whole copies on every save, as before 15 Dec 2026 (see src/core/persist.js)
import { launch, builds } from '../e2e/helpers.mjs'
import { serve } from '../e2e/serve.mjs'
import { shopData } from './shopdata.mjs'

const days = Number(process.argv[2]) || 7,
  slow = Number(process.argv[3]) || 4
const big = shopData({ days })
const body = JSON.stringify({
  items: big.items,
  receipts: big.receipts,
  stockMoves: big.stockMoves,
  auditLog: big.auditLog,
  activityLog: big.activityLog,
  tagQueue: big.tagQueue,
  promotions: big.promotions,
})
const server = await serve(process.env.BENCH_BUILD || builds.demo),
  browser = await launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addInitScript(() => {
  window.__keepSaleDone = true
  // every moment the screen could not react for more than 50 ms, and every save to the device's storage
  window.__busy = []
  window.__saves = []
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__busy.push(e.duration)
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    /* */
  }
  const put = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (v, k) {
    const a = performance.now()
    const r = put.call(this, v, k)
    const ms = performance.now() - a
    if (ms > 1) window.__saves.push(ms)
    return r
  }
})
if (process.env.BENCH_LOG)
  await context.addInitScript((on) => {
    window.__SM_LOG_SAVES = on
  }, process.env.BENCH_LOG !== '0')
const page = await context.newPage()
page.setDefaultTimeout(120000)
await page.route('**/bench-db.json', (r) => r.fulfill({ contentType: 'application/json', body }))
const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
const take = () =>
  page.evaluate(() => {
    const r = {
      busy: window.__busy.reduce((a, b) => a + b, 0),
      longest: Math.max(0, ...window.__busy),
      saves: window.__saves.length,
      saveMs: window.__saves.reduce((a, b) => a + b, 0),
    }
    window.__busy = []
    window.__saves = []
    return r
  })
const settle = 2500 + (days > 30 ? 1500 * slow : 0) // a big shop on a slow device needs longer to finish saving
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
const ms = (n) => String(Math.round(n)).padStart(7) + ' ms'

// first start makes the practice shop; then the big shop is put in its place on the device
await page.goto(server.url + '/pos.html')
await button('Sini Mart Riana Green').click()
await page.waitForSelector('.login')
await page.evaluate(async () => {
  const add = await (await fetch('./bench-db.json')).json()
  const open = () =>
    new Promise((res, rej) => {
      const r = indexedDB.open('sinimart-data', 1)
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
  const d = await open()
  const db = await new Promise((r) => {
    const q = d.transaction('kv').objectStore('kv').get('db')
    q.onsuccess = () => r(q.result)
  })
  db.items = [...db.items, ...add.items]
  for (const k of ['receipts', 'stockMoves', 'auditLog', 'activityLog', 'tagQueue', 'promotions']) db[k] = add[k]
  db.shifts = []
  db._stamp = 'bench' + Math.random()
  await new Promise((r) => {
    const t = d.transaction('kv', 'readwrite')
    t.objectStore('kv').put(db._stamp, 'stamp')
    t.objectStore('kv').put(db, 'db')
    t.oncomplete = r
  })
  d.close()
})
const cdp = await context.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow })
console.log(
  `\n${process.env.BENCH_LOG === '0' ? '[whole copy on every save] ' : ''}${big.items.length} items, ${big.receipts.length} receipts, ${big.stockMoves.length} stock moves (${days} days) — ${slow === 1 ? 'computer speed' : 'slowed ' + slow + '× like a shop tablet'}\n`,
)

// 1. starting the app
const starts = []
for (let k = 0; k < 3; k++) {
  await page.waitForTimeout(settle * 2)
  const a = Date.now()
  await page.reload()
  await page.waitForSelector('.login')
  starts.push(Date.now() - a)
} // (waits first, so a save still being written by the last start is not counted)
console.log('START  app opens to the PIN screen'.padEnd(58), ms(mid(starts)))
if (process.env.BENCH_ONLY === 'start') {
  await browser.close()
  await server.close()
  process.exit(0)
}
await take()

// 2. signing in: the first change after a start (who signed in) is the first save after it
await page.keyboard.type('2222')
await button('Menu', { exact: true }).waitFor()
await page.waitForTimeout(settle * 2)
const first = await take()
console.log(
  'START  signing in: screen busy until the till is ready'.padEnd(58),
  ms(first.busy),
  ` (longest freeze ${Math.round(first.longest)} ms)`,
)
console.log(
  'START  of which: the first save after the start'.padEnd(58),
  ms(first.saveMs),
  ` (${first.saves} write${first.saves === 1 ? '' : 's'})`,
)

// 3. selling: scan one item, charge, cash
await button('Menu', { exact: true }).click()
await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
await page.getByLabel(/starting cash/i).fill('100')
await button('OPEN SHIFT').click()
await button('Menu', { exact: true }).click()
await page.locator('aside.drawer nav').getByRole('button', { name: 'Sales' }).click()
await page.locator('.pos').waitFor()
await page.waitForTimeout(settle)
await take()
const sale = [],
  busy = [],
  longest = [],
  saves = [],
  saveMs = []
for (let k = 0; k < 5; k++) {
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button('RM 50.00').waitFor()
  await page.waitForTimeout(600)
  await take()
  const a = Date.now()
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
  sale.push(Date.now() - a)
  await page.waitForTimeout(settle) // let the save finish
  const t = await take()
  busy.push(t.busy)
  longest.push(t.longest)
  saves.push(t.saves)
  saveMs.push(t.saveMs)
  await button('NEW SALE').click()
  await page.waitForTimeout(settle / 3)
}
console.log('SALE   last tap to "Sale complete"'.padEnd(58), ms(mid(sale)))
console.log(
  'SALE   screen busy during and just after the sale'.padEnd(58),
  ms(mid(busy)),
  ` (longest freeze ${Math.round(mid(longest))} ms)`,
)
console.log(
  'SALE   of which: writing to the device storage'.padEnd(58),
  ms(mid(saveMs)),
  ` (${mid(saves)} write${mid(saves) === 1 ? '' : 's'})`,
)

// 4. searching: typing four letters
await take()
await button('Search', { exact: true })
  .click()
  .catch(() => {})
const box = page.getByPlaceholder(/Search name, SKU/i)
if (await box.count()) {
  await box.click()
  await page.waitForTimeout(500)
  await take()
  const a = Date.now()
  await box.pressSequentially('milo', { delay: 120 })
  await page.locator('.pos-grid .tile, .pos-grid .irow').first().waitFor()
  const typed = Date.now() - a - 4 * 120
  await page.waitForTimeout(800)
  const t = await take()
  console.log(
    'SEARCH typing "milo": wait beyond the typing itself'.padEnd(58),
    ms(Math.max(0, typed)),
    ` (busy ${Math.round(t.busy)} ms)`,
  )
}

// 5. Back Office: the Sales by item report, and typing in its search box
const bo = await context.newPage()
bo.setDefaultTimeout(120000)
await (await context.newCDPSession(bo)).send('Emulation.setCPUThrottlingRate', { rate: slow })
await bo.goto(server.url + '/backoffice.html')
await bo.waitForSelector('.login')
await bo.keyboard.type('1234')
await bo.waitForSelector('.bo-main')
const takeBo = () =>
  bo.evaluate(() => {
    const r = window.__busy.reduce((a, b) => a + b, 0)
    window.__busy = []
    return r
  })
await bo.waitForTimeout(settle)
await takeBo()
const a0 = Date.now()
await bo.evaluate(() => {
  location.hash = 'salesbyitem'
})
await bo.locator('.tbl tbody tr').first().waitFor()
const opened = Date.now() - a0
await bo.waitForTimeout(1500)
const rows = await bo.locator('.tbl tbody tr').count()
console.log(
  'REPORT open Sales by item (30 days)'.padEnd(58),
  ms(opened),
  ` (busy ${Math.round(await takeBo())} ms, ${rows} rows drawn)`,
)
const sb = bo.getByPlaceholder('Item name')
if (await sb.count()) {
  await sb.click()
  await takeBo()
  await sb.pressSequentially('milo', { delay: 150 })
  await bo.waitForTimeout(1500)
  console.log('REPORT typing "milo" in its search box: screen busy'.padEnd(58), ms(await takeBo()))
}
await browser.close()
await server.close()
