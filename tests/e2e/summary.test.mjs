// Back Office → Sales summary: the cost price card (cost of goods sold) sits between Net sales and Gross profit
// and only shows to staff who may see cost.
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

const kpi = async (page, label) => page.locator('.kpi').filter({ has: page.locator('.l', { hasText: new RegExp('^' + label + '$') }) }).locator('.v').first().innerText()

test('the sales summary shows the cost price, and hides it from staff who cannot see cost', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login'); await page.keyboard.type('1234'); await page.waitForSelector('.bo-main')
  await page.evaluate(() => { location.hash = 'dashboard' })
  await page.locator('.kpis').waitFor()
  const labels = await page.locator('.kpi .l').allInnerTexts()
  assert.deepEqual(labels, ['Gross sales', 'Returns & refunds', 'Discounts', 'Net sales', 'Cost price', 'Gross profit'])
  // net sales − cost price = gross profit, on the screen
  const num = (t) => Number(t.replace(/[^\d.-]/g, ''))
  const net = num(await kpi(page, 'Net sales')), cost = num(await kpi(page, 'Cost price')), profit = num(await kpi(page, 'Gross profit'))
  assert.ok(cost > 0, 'the demo shop has sold things that cost money')
  assert.equal(Math.round((net - cost) * 100), Math.round(profit * 100))
  // tapping the card draws the cost by day
  await page.locator('.kpi').filter({ hasText: 'Cost price' }).click()
  await page.getByText('Cost price by day').waitFor()
  // a manager who may not see item cost gets neither the cost price nor the profit
  await patchDb(page, `db.roles.find((r) => r.id === 'r_manager').boPerms.viewCost = false`)
  const mgr = await context.newPage(); mgr.setDefaultTimeout(10000)   // a new tab has no signed-in staff member
  await mgr.goto(server.url + '/backoffice.html')
  await mgr.waitForSelector('.login'); await mgr.keyboard.type('2222'); await mgr.waitForSelector('.bo-main')
  await mgr.evaluate(() => { location.hash = 'dashboard' })
  await mgr.locator('.kpis').waitFor()
  assert.deepEqual(await mgr.locator('.kpi .l').allInnerTexts(), ['Gross sales', 'Returns & refunds', 'Discounts', 'Net sales'])
  assert.deepEqual(d.errors, [])
  await context.close()
})
