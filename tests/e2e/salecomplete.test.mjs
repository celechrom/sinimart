// The "Sale complete" screen goes back to a new sale by itself after 1 second; touching the phone / e-mail / print options keeps it open.
// The pay screens put their card in the middle of the screen.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

const start = async (d, pin = '2222') => {
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type(pin)
  await button('Menu', { exact: true }).waitFor()
  await button('Menu', { exact: true }).click(); await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
  await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click()
  await button('Menu', { exact: true }).click(); await page.locator('aside.drawer nav').getByRole('button', { name: 'Sales' }).click()
  return button
}
const sell = async (page, button) => {
  await page.keyboard.type('9556001000059'); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
}

test('the Sale complete screen starts the next sale by itself after a second', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800, autoNewSale: true })
  const { page, context } = d
  const button = await start(d)
  const t0 = Date.now()
  await sell(page, button)
  await page.getByText('Sale complete').waitFor({ state: 'detached', timeout: 3000 })
  const took = Date.now() - t0
  assert.ok(took < 2500, `the screen was still there after ${took} ms`)
  await page.getByText(/Tap items or scan a barcode/i).waitFor()   // an empty ticket, ready for the next customer
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('touching the phone option keeps the Sale complete screen open until NEW SALE', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800, autoNewSale: true })
  const { page, context } = d
  const button = await start(d)
  await sell(page, button)
  await page.getByPlaceholder(/Customer's phone/i).click()
  await page.waitForTimeout(2500)
  assert.equal(await page.getByText('Sale complete').count(), 1, 'still open after 2.5 s')
  await button(/new sale/i).click()
  await page.getByText('Sale complete').waitFor({ state: 'detached' })
  await context.close()
})

test('the card is in the middle of the pay screen, across and down', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = await start(d)
  await page.keyboard.type('9556001000059'); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
  const box = (sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom } })
  const body = await box('.pay-body'), card = await box('.pay-card'), first = await box('.pay-main > :first-child'), last = await box('.pay-main > :last-child')
  assert.ok(Math.abs((card.l + card.r) / 2 - (body.l + body.r) / 2) <= 2, 'centred across')
  const above = first.t - body.t, below = body.b - last.b
  assert.ok(Math.abs(above - below) <= 2, `centred down: ${above}px above, ${below}px below`)
  assert.deepEqual(d.errors, [])
  await context.close()
})
