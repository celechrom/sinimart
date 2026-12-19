// Paying cash: no CASH tile any more. Tapping an amount pays at once; a typed amount is paid with the orange PAY CASH button.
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

test('quick cash amounts pay at once; typed amounts use PAY CASH', { timeout: 120000 }, async () => {
  const { page } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const menu = async (view) => {
    await button('Menu', { exact: true }).click()
    await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
  }
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('2222')
  await button('Menu', { exact: true }).waitFor()
  await menu('Shift')
  await page.getByLabel(/starting cash/i).fill('100')
  await button('OPEN SHIFT').click()
  await menu('Sales')

  // RM 21.90: the exact amount, the next ringgit, then the notes and rounded amounts that cover it
  await scan('9556001000059')
  await button(/^CHARGE/).click()
  assert.deepEqual(await page.locator('.quick button').allInnerTexts(), [
    'RM 21.90',
    'RM 22.00',
    'RM 25.00',
    'RM 30.00',
    'RM 50.00',
    'RM 100.00',
  ])
  assert.equal(await button('CASH', { exact: true }).count(), 0, 'no CASH tile')
  assert.equal(await button(/^PAY CASH/).count(), 1)
  assert.match(await button(/^PAY CASH/).innerText(), /RM 21\.90/)
  // a tap on RM 50 pays at once, change RM 28.10
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
  await page.getByText('RM 28.10').first().waitFor()

  // an odd amount, typed: RM 51.90 for RM 21.90 gives round change, paid with the orange button
  await button(/new sale/i).click()
  await scan('9556001000059')
  await button(/^CHARGE/).click()
  await page.locator('.pay-card input[type=number]').fill('51.90')
  assert.match(await button(/^PAY CASH/).innerText(), /RM 51\.90/)
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await page.getByText('RM 30.00').first().waitFor()
})
