// Two copies of the app on one device (two browser tabs, or the till and Back Office on the same computer) save into the
// same place. Sales made at the very same moment in both must all be kept, and the stock must show every one of them.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

const BARCODE = '9556001000059'   // CHOCOLATE MALT 1KG
const stored = (page) => page.evaluate(() => new Promise((res) => {
  const r = indexedDB.open('sinimart-data'); r.onsuccess = () => {
    const g = r.result.transaction('kv').objectStore('kv').get('db')
    g.onsuccess = () => { const d = g.result, it = d.items.find((i) => i.barcode === '9556001000059'); res({ sales: d.receipts.filter((x) => x.type === 'sale').length, stock: it.stockBy.st_1 }) }
  }
}))

async function signIn(page) {
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').or(button('Menu', { exact: true })).or(page.locator('.login')).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('Sini Mart Riana Green').count()) await button('Sini Mart Riana Green').click()
  if (await page.locator('.login').count()) await page.keyboard.type('1111')
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await button('Menu', { exact: true }).waitFor() }
  return button
}
const sell = async (page, button) => {
  await page.bringToFront()
  await page.keyboard.type(BARCODE); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click(); await button('CASH', { exact: true }).click()
  await page.getByText('Sale complete').waitFor()
  await button(/new sale/i).click()
}

test('two tabs selling at the same moment keep every sale', { timeout: 180000 }, async () => {
  const d = await device(browser)
  const A = d.page, B = await d.context.newPage()
  B.setDefaultTimeout(10000)
  const bA = await signIn(A), bB = await signIn(B)
  await A.waitForTimeout(500)
  const before = await stored(A)
  const ROUNDS = 8
  for (let k = 0; k < ROUNDS; k++) await Promise.all([sell(A, bA), sell(B, bB)])
  // the last saves land a moment after the screens show them: wait for them, but not for ever
  let after = await stored(A)
  for (let i = 0; i < 60 && after.sales - before.sales < ROUNDS * 2; i++) { await A.waitForTimeout(100); after = await stored(A) }
  await A.waitForTimeout(500)
  after = await stored(A)
  assert.equal(after.sales - before.sales, ROUNDS * 2, 'every sale from both tabs is stored')
  assert.equal(before.stock - after.stock, ROUNDS * 2, 'the stock went down for every sale')
  assert.deepEqual(d.errors, [])
  await d.context.close()
})
