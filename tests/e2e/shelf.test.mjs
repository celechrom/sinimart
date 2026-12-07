// Shelves are at most 7 across × 5 down: a shelf an older version made 8 across comes up 7 across, with every tile still on it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

// change the shop data stored on this device, then the page reads it afresh
const patchDb = (page, body) => page.evaluate(async (body) => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  for (let i = 0; i < 50; i++) { const d = await open(); const has = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(!!q.result) }); d.close(); if (has) break; await new Promise((r) => setTimeout(r, 100)) }
  const d = await open()
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  new Function('db', body)(db)
  db._stamp = 'patched' + Math.random()
  await new Promise((r) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(db, 'db'); t.oncomplete = r })
  d.close()
}, body)

test('an 8 × 5 shelf comes up as 7 × 5 on the till and keeps its tiles', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  // PLASTIC-style tile in the last (8th) column of the first row, another at the start of the second row
  await patchDb(page, `const it = db.items.find((i) => i.barcode === '9556001000059'); const it2 = db.items.find((i) => i.id !== it.id && !i.parentId)
    db.salePages = [{ id: 'pg_t', name: 'BREAKFAST', storeId: null, order: 1, cols: 8, rows: 5, tiles: { 7: { kind: 'item', id: it.id }, 8: { kind: 'item', id: it2.id } } }]
    db.shifts = db.shifts.filter((x) => x.closedAt)`)
  await page.reload()
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')   // the Cashier
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await button('Menu', { exact: true }).waitFor() }
  await page.locator('.shelf').waitFor()
  const grid = await page.locator('.shelf').evaluate((el) => ({ cols: getComputedStyle(el).gridTemplateColumns.split(' ').length, rows: getComputedStyle(el).gridTemplateRows.split(' ').length, squares: el.children.length }))
  assert.deepEqual(grid, { cols: 7, rows: 5, squares: 35 })
  await page.locator('.shelf').getByText('CHOCOLATE MALT').first().waitFor()   // the tile from the 8th column is still there
  assert.deepEqual(d.errors, [])
  await context.close()
})
