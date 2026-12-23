// The search boxes take words in any order: on the till, in the item list and for customers.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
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
const backwards = (s) => s.toLowerCase().split(/\s+/).reverse().join(' ')

test('words in any order find items and customers', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  for (const [hash, label] of [
    ['items', 'Search items'],
    ['customers', 'Search customers'],
  ]) {
    await page.evaluate((h) => {
      location.hash = h
    }, hash)
    const box = page.getByLabel(label, { exact: true })
    await box.waitFor()
    const cells = await page.locator('.tbl tbody tr').allInnerTexts()
    const name = cells
      .flatMap((t) => t.split(/[\n\t]/))
      .map((t) => t.trim())
      .find((t) => /^[A-Za-z]{3,} [A-Za-z0-9 ]{3,}$/.test(t))
    assert.ok(name, `${hash}: a name of two words to look for`)
    await box.fill(backwards(name))
    await page.waitForFunction((n) => document.querySelectorAll('.tbl tbody tr').length < n, cells.length)
    assert.ok((await page.locator('.tbl tbody').innerText()).includes(name), `${hash}: "${backwards(name)}"`)
  }
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('the till finds an item by words in any order, and Enter puts it on the ticket', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const box = page.getByPlaceholder(/Search name, SKU/)
  await box.fill('320ml can cola')
  await page
    .locator('.tile', { hasText: /Cola Can/i })
    .first()
    .waitFor()
  assert.equal(await page.locator('.tile').count(), 1)
  await box.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.ticket .tline').length === 1)
  assert.match(await page.locator('.ticket .tline').innerText(), /Cola Can/i)
  assert.deepEqual(d.errors, [])
  await context.close()
})
