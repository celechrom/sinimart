// The till's search box, letter by letter, and tapping a found item: time from the key or tap to the screen being
// drawn again, on English and on Malay screens (the Malay words are put in after each draw). Four rounds: the first
// one (everything drawn for the first time after signing in) and the middle of the other three.
//   node tests/e2e/build.mjs                    (once, to build the app)
//   npm run bench:typing                        today's size, at the speed of a shop tablet
//   npm run bench:typing 90 1                   90 days of sales, computer speed
//   BENCH_BUILD=/path/to/another/dist npm run bench:typing    another build, to compare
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
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]
for (const lang of ['en', 'ms']) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await context.addInitScript((l) => {
    window.__keepSaleDone = true
    try {
      localStorage.setItem('sinimart-lang', l)
    } catch {
      /* */
    }
    window.__busy = []
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__busy.push(e.duration)
      }).observe({ entryTypes: ['longtask'] })
    } catch {
      /* */
    }
    // time from an input event to the next frame painted
    window.__evt = []
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries())
          window.__evt.push({ n: e.name, d: e.duration, p: e.processingEnd - e.processingStart })
      }).observe({ type: 'event', durationThreshold: 16, buffered: false })
    } catch {
      /* */
    }
  }, lang)
  const page = await context.newPage()
  page.setDefaultTimeout(120000)
  await page.route('**/bench-db.json', (r) => r.fulfill({ contentType: 'application/json', body }))
  await page.goto(server.url + '/pos.html')
  await page.locator('.login-card button').first().click()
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
  await page.reload()
  await page.waitForSelector('.login')
  await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
  await page.keyboard.type('1234')
  await page.locator('.pos').waitFor()
  await page.waitForTimeout(2500)
  const take = () =>
    page.evaluate(() => {
      const r = { busy: window.__busy.reduce((a, b) => a + b, 0), evt: Math.max(0, ...window.__evt.map((e) => e.d)) }
      window.__busy = []
      window.__evt = []
      return r
    })
  const out = {}
  const run = async (name, act, wait = 700) => {
    await take()
    await act()
    await page.waitForTimeout(wait)
    const r = await take()
    ;(out[name] ||= []).push(r)
  }
  for (let k = 0; k < 4; k++) {
    await run('open search', () => page.locator('.search-btn').click())
    const box = page.locator('input.search')
    for (const ch of ['m', 'i', 'l', 'o']) await run('type ' + ch, () => box.press(ch))
    await run('tap first result', () => page.locator('.pos-grid .tile, .pos-grid .irow').first().click())
    await run('tap it again', () => page.locator('.pos-grid .tile, .pos-grid .irow').first().click())
    await run('close search', () => page.getByRole('button', { name: /Close search|Tutup carian/i }).click())
    // clear the ticket for the next round
    await page.evaluate(() => {
      for (const k of Object.keys(localStorage)) if (k.includes('draft')) localStorage.removeItem(k)
    })
  }
  // The first round is told apart from the later ones: what a tile shows is worked out the first time it is drawn
  // (its promotion price, its search text), and that first time is what a cashier meets after signing in.
  console.log(
    `\n${lang === 'ms' ? 'Malay' : 'English'} screens — ${big.items.length} items, ${days} days, slowed ${slow}×   (key or tap to the next picture ms | freeze over 50 ms)   first time after signing in  ·  after that`,
  )
  const n = (v) => String(Math.round(v)).padStart(5)
  for (const [name, rs] of Object.entries(out))
    console.log(
      '  ',
      name.padEnd(20),
      n(rs[0].evt),
      '|',
      n(rs[0].busy),
      '   ·',
      n(mid(rs.slice(1).map((r) => r.evt))),
      '|',
      n(mid(rs.slice(1).map((r) => r.busy))),
    )
  await context.close()
}
await browser.close()
await server.close()
