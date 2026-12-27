// One combined stock for all shops: the owner switches it on for an item, and a sale at one shop lowers it everywhere.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems, readDb as readStored } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => {
  server = await serve(builds.demo)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const readDb = (page, pick) => readStored(page, pick, 700)
const ISOTONIC = '9556001000035'

test('one combined stock: set in Back Office, lowered by a sale at one shop', { timeout: 180000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const found = []
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'items'
  })
  await page.getByPlaceholder('Name, SKU, barcode').fill(ISOTONIC)
  await page.locator('tr.click').first().click()
  await page.getByText('One combined stock for all shops').waitFor()
  await page.locator('.row', { hasText: 'One combined stock for all shops' }).locator('label.switch').click()
  const box = page.getByLabel('Combined stock', { exact: true })
  await box.fill('30')
  found.push(...(await problems(page, 'item editor with combined stock')))
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  const saved = await readDb(
    page,
    `(() => { const i = db.items.find((x) => x.barcode === '${ISOTONIC}'); return { shared: i.sharedStock, total: Object.values(i.stockBy).reduce((a, v) => a + v, 0) } })()`,
  )
  assert.deepEqual(saved, { shared: true, total: 30 })
  // all shops together hold 30 (counted once, not once per shop)
  const row = await page.locator('tr.click').first().innerText()
  assert.match(row, /\b30\b/)
  assert.doesNotMatch(row, /\b90\b/)

  // a sale at Riana Green lowers it for everyone
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('0.00')
    await button('OPEN SHIFT').click()
  }
  await page.keyboard.type(ISOTONIC)
  await page.keyboard.press('Enter')
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  const after2 = await readDb(
    page,
    `(() => { const i = db.items.find((x) => x.barcode === '${ISOTONIC}'); return Object.values(i.stockBy).reduce((a, v) => a + v, 0) })()`,
  )
  assert.equal(after2, 29, 'the sale took one off the combined stock')
  assert.deepEqual(found, [])
  assert.deepEqual(errors, [])
  await context.close()
})

test('variants can share one stock: typed once on the item, saved on the item', { timeout: 240000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'items'
  })
  await page.getByPlaceholder('Name, SKU, barcode').fill(ISOTONIC)
  await page.locator('tr.click').first().click()
  await page.getByText('This item has variants').waitFor()
  await page.locator('.row', { hasText: 'This item has variants' }).locator('label.switch').click()
  const values = page.getByPlaceholder('Values, separated by commas')
  await values.fill('SMALL, LARGE')
  await values.blur()
  await page.getByText('All variants share one stock').waitFor()
  await page.locator('.row', { hasText: 'All variants share one stock' }).locator('label.switch').click()
  assert.equal(await page.getByLabel('Price of this variant').count(), 2)
  assert.equal(await page.getByLabel(/^Stock at /).count(), 0, 'no stock box for each variant')
  await page.getByLabel('In stock at Sini Mart Riana Green').fill('10')
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  const saved = await readDb(
    page,
    `(() => { const p = db.items.find((x) => x.barcode === '${ISOTONIC}'); const kids = db.items.filter((x) => x.parentId === p.id); return { shared: p.sharedVariants, held: Object.values(p.stockBy).reduce((a, n) => a + n, 0), cost: p.cost === kids[0].cost, kids: kids.map((v) => [!!v.stockFrom && v.stockFrom === p.id, Object.values(v.stockBy).reduce((a, n) => a + n, 0)]) } })()`,
  )
  assert.deepEqual(saved, {
    shared: true,
    held: 10,
    cost: true,
    kids: [
      [true, 0],
      [true, 0],
    ],
  })
  assert.deepEqual(errors, [])
  await context.close()
})
