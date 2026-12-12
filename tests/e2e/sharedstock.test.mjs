// One combined stock for all shops: the owner switches it on for an item, and a sale at one shop lowers it everywhere.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

const readDb = (page, pick) => page.evaluate(async (pick) => {
  await new Promise((r) => setTimeout(r, 700))
  const d = await new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  d.close()
  return new Function('db', 'return ' + pick)(db)
}, pick)
const ISOTONIC = '9556001000035'

test('one combined stock: set in Back Office, lowered by a sale at one shop', { timeout: 180000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const found = []
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login'); await page.keyboard.type('1234'); await page.waitForSelector('.bo-main')
  await page.evaluate(() => { location.hash = 'items' })
  await page.getByPlaceholder('Name, SKU, barcode').fill(ISOTONIC)
  await page.locator('tr.click').first().click()
  await page.getByText('One combined stock for all shops').waitFor()
  await page.locator('.row', { hasText: 'One combined stock for all shops' }).locator('label.switch').click()
  const box = page.getByLabel('Combined stock', { exact: true })
  await box.fill('30')
  found.push(...await problems(page, 'item editor with combined stock'))
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  const saved = await readDb(page, `(() => { const i = db.items.find((x) => x.barcode === '${ISOTONIC}'); return { shared: i.sharedStock, total: Object.values(i.stockBy).reduce((a, v) => a + v, 0) } })()`)
  assert.deepEqual(saved, { shared: true, total: 30 })
  // all shops together hold 30 (counted once, not once per shop)
  const row = await page.locator('tr.click').first().innerText()
  assert.match(row, /\b30\b/); assert.doesNotMatch(row, /\b90\b/)

  // a sale at Riana Green lowers it for everyone
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('0'); await button('OPEN SHIFT').click() }
  await page.keyboard.type(ISOTONIC); await page.keyboard.press('Enter')
  await button(/^CHARGE/).click(); await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  const after2 = await readDb(page, `(() => { const i = db.items.find((x) => x.barcode === '${ISOTONIC}'); return Object.values(i.stockBy).reduce((a, v) => a + v, 0) })()`)
  assert.equal(after2, 29, 'the sale took one off the combined stock')
  assert.deepEqual(found, []); assert.deepEqual(errors, [])
  await context.close()
})
