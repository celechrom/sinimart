// An item with "Cost as % of selling price" (TOP UP costs 97.5% of what the customer pays):
// saving the item fixes the earlier sales that were saved with no cost, and a new sale at the till records the cost.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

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
// read what is stored on this device (the app saves a moment after a change)
const readDb = (page, pick) => page.evaluate(async (pick) => {
  await new Promise((r) => setTimeout(r, 600))
  const d = await new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  d.close()
  return new Function('db', 'return ' + pick)(db)
}, pick)

test('cost as a % of the price: the item fixes earlier sales, and a new top-up sale takes the cost', { timeout: 180000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })

  // --- Back Office: TOP UP has no fixed price and no cost; two earlier sales (RM 18.50 x 5, and RM 10 with a refund of RM 10) cost nothing
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login'); await page.keyboard.type('1234'); await page.waitForSelector('.bo-main')
  await patchDb(page, `
    db.items.push({ id: 'i_topup', name: 'TOP UP', categoryId: db.categories[0].id, description: '', price: null, cost: 0, sku: 'TOPUP', barcode: '', trackStock: false, lowStock: 0, soldBy: 'each', taxIds: [], color: null, available: true, stockBy: {}, priceBy: {}, image: null })
    const rc = (id, lines) => ({ id, no: id, date: Date.now() - 86400000, type: 'sale', refundOf: null, lines, subtotal: 0, discountTotal: 0, promos: [], taxIncluded: 0, taxAdded: 0, taxBreak: [], total: 0, rounding: 0, costTotal: 0, discountIds: [], customerId: null, employeeId: db.employees[0].id, payments: [], change: 0, pointsEarned: 0, pointsRedeemed: 0, ticketName: '', shiftId: null, storeId: db.stores[0].id })
    db.receipts.push(rc('r_top1', [{ itemId: 'i_topup', name: 'TOP UP', price: 18.5, qty: 5, cost: 0, gross: 92.5, net: 92.5, discountTotal: 0, variable: true }]))
    db.receipts.push(rc('r_top2', [{ itemId: 'i_topup', name: 'TOP UP', price: 10, qty: 1, cost: 0, gross: 10, net: 10, discountTotal: 0 }, { itemId: 'i_topup', name: 'TOP UP', price: 10, qty: -1, cost: 0, gross: -10, net: -10, discountTotal: 0 }]))`)
  await page.reload(); await page.waitForSelector('.bo-main')
  await page.evaluate(() => { location.hash = 'items' })
  await page.getByPlaceholder('Name, SKU, barcode').fill('TOP UP')
  await page.locator('tr.click', { hasText: 'TOP UP' }).first().click()

  // a wrong percentage is refused
  const box = page.getByLabel('Cost as % of selling price')
  await box.fill('120')
  await page.getByText('Between 0 and 100').waitFor()
  assert.equal(await button('SAVE', { exact: true }).isDisabled(), true, '120% cannot be saved')
  await box.fill('97.5')
  await page.getByText('Between 0 and 100').waitFor({ state: 'detached' })
  await button('SAVE', { exact: true }).click()
  await page.getByText(/3 earlier sale lines now cost 97\.5% of the price/).waitFor()

  // the item list shows it, and the two earlier sales now carry the cost (the refund takes its cost back)
  await page.locator('tr', { hasText: 'TOP UP' }).getByText('97.5% of price').waitFor()
  const fixed = await readDb(page, `({ item: db.items.find((i) => i.id === 'i_topup'), r1: db.receipts.find((r) => r.id === 'r_top1'), r2: db.receipts.find((r) => r.id === 'r_top2') })`)
  assert.equal(fixed.item.costPct, 97.5)
  assert.equal(fixed.r1.costTotal, 90.19, '5 x RM 18.50 sold at 97.5%')
  assert.equal(fixed.r1.lines[0].cost, 18.0375)
  assert.equal(fixed.r2.costTotal, 0, 'sold and refunded: nets to nothing')
  assert.equal(fixed.r2.lines[0].cost, 9.75); assert.equal(fixed.r2.lines[1].cost, 9.75)

  // --- the till: a RM 20 top-up records RM 19.50 of cost
  await page.goto(server.url + '/pos.html')
  // a till that has not been set up asks for its shop first; one already signed in goes straight to the sale screen
  await page.waitForSelector('.login, [aria-label="Menu"], button:has-text("Sini Mart Riana Green")')
  if (await button('Sini Mart Riana Green').count()) await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login, [aria-label="Menu"]')
  if (await page.locator('.login').count()) await page.keyboard.type('2222')
  await button('Menu', { exact: true }).waitFor()
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click() }
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Sales' }).click()
  await button('Search', { exact: true }).click()
  await page.getByPlaceholder(/Search name, SKU/).fill('TOP UP')
  await page.locator('.tile', { hasText: 'TOP UP' }).first().click()
  await page.locator('.modal input[type=number]').fill('20')
  await button('ADD', { exact: true }).click()
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  const sold = await readDb(page, `db.receipts.filter((r) => r.lines.some((l) => l.itemId === 'i_topup' && l.price === 20))`)
  assert.equal(sold.length, 1)
  assert.equal(sold[0].lines[0].cost, 19.5)
  assert.equal(sold[0].lines[0].costPct, 97.5)
  assert.equal(sold[0].costTotal, 19.5)
  assert.deepEqual(errors, [])
  await context.close()
})
