// Printing through the browser: the slip is on the page, with its content, at the moment print is called.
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
test('a receipt and a price tag are complete when the browser prints them', { timeout: 60000 }, async () => {
  const d = await device(browser)
  const { page, context } = d
  await context.addInitScript(() => {
    window.__printed = []
    window.__full = []
    window.print = () => {
      const r = document.getElementById('print-root')
      window.__printed.push(r ? r.innerText.slice(0, 80) : '')
      window.__full.push(r ? r.innerText : '')
    }
  })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('2222')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('0.00')
    await button('OPEN SHIFT').click()
  }
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await button('PRINT RECEIPT').click()
  await page.waitForTimeout(500)
  const printed = await page.evaluate(() => window.__printed)
  assert.equal(printed.length, 1)
  assert.match(printed[0], /Sini Mart Riana Green/)
  const full = (await page.evaluate(() => window.__full))[0]
  assert.match(full, /Zia MJ Enterprise/)
  assert.match(full, /SSM: 202503078116 \(PG0568765-D\)/, 'the registered company and SSM number are on the receipt')
  const bo = await context.newPage()
  await bo.bringToFront()
  await bo.goto(server.url + '/backoffice.html')
  await bo.waitForSelector('.login')
  await bo.keyboard.type('1234')
  await bo.waitForSelector('.bo-main')
  await bo.evaluate(() => {
    location.hash = 'labels'
  })
  await bo.getByPlaceholder(/Add item/).fill('9556001000059')
  await bo.keyboard.press('Enter')
  await bo.getByRole('button', { name: /^PRINT 1 LABEL/ }).click()
  await bo.waitForTimeout(600)
  const lp = await bo.evaluate(() => window.__printed)
  assert.equal(lp.length, 1)
  assert.match(lp[0], /21[.,]90|CHOCOLATE/i)
  assert.deepEqual(d.errors, [])
})
