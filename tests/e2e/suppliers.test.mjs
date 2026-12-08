// One item bought from several suppliers (Aeon, Lotus's, Etika): tag them on the item, see the price each charged,
// list what can be bought from a supplier, and add those items to an order at the supplier's last price.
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

test('suppliers per item, price history by supplier, the supplier\'s item list, and the order screen', { timeout: 180000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const found = []

  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login'); await page.keyboard.type('1234'); await page.waitForSelector('.bo-main')
  // Mineral Water was bought from Aeon at 2.79, later from Lotus's at 2.81; Etika is not set up yet
  await patchDb(page, `
    db.suppliers = [{ id: 'sp_aeon', name: 'Aeon', phone: '', note: '' }, { id: 'sp_lotus', name: "Lotus's", phone: '', note: '' }]
    const it = db.items.find((i) => i.id === 'i_1001'); it.supplierId = 'sp_aeon'
    db.priceHistory = (db.priceHistory || []).concat([
      { id: 'ph_a', at: Date.now() - 86400000 * 3, itemId: 'i_1001', field: 'buy', old: null, value: 2.79, qty: 24, supplier: 'Aeon', supplierId: 'sp_aeon', source: 'Invoice A1' },
      { id: 'ph_b', at: Date.now() - 86400000, itemId: 'i_1001', field: 'buy', old: null, value: 2.81, qty: 12, supplier: "Lotus's", supplierId: 'sp_lotus', source: 'Invoice L1' }])`)
  await page.reload(); await page.waitForSelector('.bo-main')
  await page.evaluate(() => { location.hash = 'items' })
  await page.getByPlaceholder('Name, SKU, barcode').fill('Mineral Water')
  await page.locator('tr.click', { hasText: 'MINERAL WATER' }).first().click()

  // the price each supplier charged, newest purchase first, with the change between purchases and the lowest marked
  const sec = dialog().locator('.field', { hasText: 'Price history by supplier' })
  await sec.waitFor()
  await sec.locator('tr', { hasText: 'Aeon' }).first().getByText('Lowest').waitFor()
  await sec.locator('tr', { hasText: "Lotus's" }).first().getByText('2.81').first().waitFor()
  await sec.getByText('▲ +0.02').waitFor()

  // tag Etika (a new supplier, typed in) and a price seen there
  await dialog().getByLabel('Add a supplier').fill('Etika')
  await dialog().getByRole('button', { name: 'ADD SUPPLIER' }).click()
  await dialog().getByRole('button', { name: 'Remove Etika' }).waitFor()
  await sec.locator('tr', { hasText: 'Etika' }).first().getByText('no price yet').waitFor()
  await dialog().getByLabel('Supplier of this price').selectOption('Etika')
  await dialog().getByLabel('Price each').fill('2.75')
  await dialog().getByRole('button', { name: 'SAVE PRICE' }).click()
  await page.getByText('Price saved').waitFor()
  await sec.locator('tr', { hasText: 'Etika' }).first().getByText('Lowest').waitFor()
  found.push(...await problems(page, 'item editor with suppliers'))
  await button('SAVE', { exact: true }).click()
  await dialog().waitFor({ state: 'detached' })
  const saved = await readDb(page, `({ it: db.items.find((i) => i.id === 'i_1001'), sup: db.suppliers.map((s) => s.name), buys: db.priceHistory.filter((h) => h.itemId === 'i_1001' && h.field === 'buy').length })`)
  assert.equal(saved.it.supplierId, 'sp_aeon', 'the main supplier stays')
  assert.equal(saved.it.supplierIds.length, 1, 'Etika is the one other supplier tagged to the item')
  assert.ok(saved.sup.includes('Etika'), 'Etika was added to the supplier list')
  assert.equal(saved.buys, 3)

  // Suppliers page: Etika's items, with the price and the lowest mark; another item can be added from here
  await page.evaluate(() => { location.hash = 'suppliers' })
  await page.locator('tr', { hasText: 'Etika' }).getByRole('button', { name: 'ITEMS' }).click()
  await dialog().getByText('Items from Etika').waitFor()
  const row = dialog().locator('tr', { hasText: 'Mineral Water' })
  await row.getByText('2.75').first().waitFor(); await row.getByText('Lowest').waitFor()
  await dialog().getByLabel('Add an item to this supplier').fill('Cola')
  await dialog().locator('.list-item').first().click()
  await dialog().locator('tr', { hasText: 'Cola' }).first().getByText('no price yet').waitFor()
  found.push(...await problems(page, 'supplier items'))
  await dialog().getByRole('button', { name: 'DONE' }).click()

  // an order to Etika: its items are one tap away, and the cost starts at what Etika charged last time
  await page.evaluate(() => { location.hash = 'purchase' })
  await button('ADD PURCHASE ORDER').click()
  await page.getByLabel('Supplier', { exact: true }).fill('Etika')
  await button(/SHOW ITEMS FROM ETIKA \(2\)/).click()
  await page.locator('tr', { hasText: 'Mineral Water' }).getByRole('button', { name: 'ADD' }).click()
  const cost = page.locator('tr', { hasText: 'Mineral Water' }).getByLabel('Cost')
  await cost.waitFor()
  assert.equal(await cost.inputValue(), '2.75')
  found.push(...await problems(page, 'purchase order from a supplier'))

  assert.deepEqual(errors, [], 'no errors on the page')
  assert.deepEqual(found, [], 'no accessibility or layout problems')
  await context.close()
})
