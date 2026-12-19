// How long each screen keeps the device busy when it opens, with a shop the size of the real one saved on the device:
// every Back Office page and every till page, then the till's search. Only freezes over 50 ms are counted.
//   node tests/e2e/build.mjs                            (once, to build the app)
//   npm run bench:screens                               today's size, at the speed of a shop tablet
//   npm run bench:screens 90                            after 90 days of sales
//   npm run bench:screens 90 1                          the same at computer speed (default 4 = tablet)
//   BENCH_BUILD=/path/to/another/dist npm run bench:screens   another build, to compare
//   BENCH_ONLY=activity,labels,slow npm run bench:screens 90  only these Back Office pages (and no till pages)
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
  window.__busy = []
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__busy.push([e.startTime, e.duration])
    }).observe({ entryTypes: ['longtask'] })
  } catch {
    /* */
  }
})
const page = await context.newPage()
page.setDefaultTimeout(120000)
await page.route('**/bench-db.json', (r) => r.fulfill({ contentType: 'application/json', body }))
const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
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
const settle = 1500 + (days > 30 ? 800 * slow : 0)
const throttle = async (p) => (await context.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow })
// busy time since `since` and how long until the screen went quiet
const measure = async (p, act) => {
  await p.evaluate(() => {
    window.__busy = []
  })
  const t0 = await p.evaluate(() => performance.now())
  await act()
  // wait until no long task for 600 ms (max 40 s)
  let quietAt = t0
  for (let k = 0; k < 400; k++) {
    await p.waitForTimeout(100)
    const r = await p.evaluate(() => ({
      now: performance.now(),
      last: window.__busy.length ? Math.max(...window.__busy.map(([s, d]) => s + d)) : 0,
    }))
    quietAt = Math.max(t0, r.last)
    if (r.now - Math.max(t0, r.last) > 600) break
  }
  const r = await p.evaluate(() => ({
    busy: window.__busy.reduce((a, [, d]) => a + d, 0),
    longest: Math.max(0, ...window.__busy.map(([, d]) => d)),
    nodes: document.querySelectorAll('*').length,
  }))
  return { busy: Math.round(r.busy), longest: Math.round(r.longest), until: Math.round(quietAt - t0), nodes: r.nodes }
}
const rows = []
const show = (app, name, m) => {
  rows.push({ app, name, ...m })
  console.log(
    app.padEnd(4),
    name.padEnd(28),
    `busy ${String(m.busy).padStart(6)} ms  longest ${String(m.longest).padStart(6)} ms  quiet after ${String(m.until).padStart(6)} ms  ${String(m.nodes).padStart(6)} nodes`,
  )
}
console.log(
  `\n${big.items.length} items, ${big.receipts.length} receipts (${days} days) — ${slow === 1 ? 'computer speed' : 'slowed ' + slow + '×'}\n`,
)

// Back Office
const bo = await context.newPage()
bo.setDefaultTimeout(120000)
await bo.goto(server.url + '/backoffice.html')
await bo.waitForSelector('.login')
await bo.keyboard.type('1234')
await bo.waitForSelector('.bo-main')
await throttle(bo)
await bo.waitForTimeout(settle)
while (
  await bo.evaluate(() => {
    const g = document.querySelector('.bo-nav .grp-btn[aria-expanded="false"]')
    g?.click()
    return !!g
  })
)
  await bo.waitForTimeout(30)
const only = (process.env.BENCH_ONLY || '').split(',').filter(Boolean)
const sections = (await bo.locator('.bo-nav [data-page]').evaluateAll((els) => els.map((e) => e.dataset.page))).filter(
  (s) => !only.length || only.includes(s),
)
for (const s of sections) {
  const m = await measure(bo, () =>
    bo.evaluate((h) => {
      location.hash = h
    }, s),
  )
  show('BO', s, m)
}
await bo.close()
if (only.length) {
  await browser.close()
  await server.close()
  process.exit(0)
}

// Till
await page.reload()
await page.waitForSelector('.login')
await throttle(page)
await page.keyboard.type('1234')
await button('Menu', { exact: true }).waitFor()
await page.waitForTimeout(settle)
await button('Menu', { exact: true }).click()
const till = await page
  .locator('aside.drawer nav [data-page]')
  .evaluateAll((els) => els.map((e) => [e.dataset.page, e.textContent.trim()]))
await page.keyboard.press('Escape')
for (const [key, label] of till) {
  if (key === 'pos') continue
  await button('Menu', { exact: true }).click()
  const m = await measure(page, () =>
    page
      .locator('aside.drawer nav [data-page="' + key + '"]')
      .first()
      .click(),
  )
  show('POS', label.slice(0, 28), m)
}
await button('Menu', { exact: true }).click()
show(
  'POS',
  'Sales (back)',
  await measure(page, () => page.locator('aside.drawer nav [data-page="pos"]').first().click()),
)
// search all items (no letters): the list of every item
show('POS', 'open search (all items)', await measure(page, () => button('Search', { exact: true }).click()))
const box = page.getByPlaceholder(/Search name, SKU/i)
for (const ch of ['m', 'i', 'l', 'o']) show('POS', 'type "' + ch + '"', await measure(page, () => box.press(ch)))
await browser.close()
await server.close()
console.log('\nSLOWEST:')
rows
  .sort((a, b) => b.busy - a.busy)
  .slice(0, 12)
  .forEach((r) => console.log('  ', r.app, r.name, r.busy, 'ms'))
