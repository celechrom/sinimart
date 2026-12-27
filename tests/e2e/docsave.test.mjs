// A saved quotation: changing it shows it again with a "saved" message, and its PDF is named after it.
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

test('editing a saved quotation opens it again; its PDF is named after it', { timeout: 90000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1366, height: 860 })
  await context.addInitScript(() => {
    window.__titles = []
    window.print = () => window.__titles.push(document.title)
  })
  const button = (n) => page.getByRole('button', { name: n })
  const dialog = () => page.locator('.modal').last()
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('2222')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'quotes'
  })
  await button('NEW QUOTATION').click()
  await dialog().getByRole('button', { name: 'Someone not in the list' }).click()
  await dialog().getByLabel('Name', { exact: true }).fill('Satria Group Sdn Bhd')
  await dialog().getByRole('button', { name: 'Other line (delivery, service…)' }).click()
  await dialog().getByLabel('Line description').fill('Delivery')
  await dialog().getByLabel('Price of Delivery').fill('200.00')
  await button('SAVE QUOTATION').click()
  await dialog().getByText('Q-00001').first().waitFor()
  await button('Print / PDF').click()
  await page.waitForFunction(() => window.__titles.length === 1)
  assert.equal(await page.evaluate(() => window.__titles[0]), 'Q-00001 Satria Group Sdn Bhd')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await page.waitForFunction(() => document.title === 'Sini Mart Back Office')
  await button('Edit').click()
  await dialog().getByLabel('Price of Delivery').fill('210.00')
  await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
  await page.getByText('Quotation Q-00001 saved').waitFor()
  await dialog().getByText('RM 210.00').first().waitFor()
  assert.deepEqual(errors, [])
  await context.close()
})
