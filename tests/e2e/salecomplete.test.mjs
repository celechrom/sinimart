// The "Sale complete" screen goes back to a new sale by itself after 10 seconds; touching the phone / e-mail / print options keeps it open.
// The pay screens put their card in the middle of the screen.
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

const start = async (d, pin = '2222') => {
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type(pin)
  await button('Menu', { exact: true }).waitFor()
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
  await page.getByLabel(/starting cash/i).fill('100.00')
  await button('OPEN SHIFT').click()
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Sales' }).click()
  return button
}
const sell = async (page, button) => {
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
}

test('the Sale complete screen starts the next sale by itself after 10 seconds', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800, autoNewSale: true })
  const { page, context } = d
  const button = await start(d)
  const t0 = Date.now()
  await sell(page, button)
  await page.waitForTimeout(8000)
  assert.equal(await page.getByText('Sale complete').count(), 1, 'still open after 8 s')
  await page.getByText('Sale complete').waitFor({ state: 'detached', timeout: 5000 })
  const took = Date.now() - t0
  assert.ok(took > 9000 && took < 13000, `the screen went after ${took} ms, not about 10 s`)
  await page.getByText(/Tap items or scan a barcode/i).waitFor() // an empty ticket, ready for the next customer
  assert.deepEqual(d.errors, [])
  await context.close()
})

test(
  'touching the phone option keeps the Sale complete screen open past 10 seconds, until NEW SALE',
  { timeout: 120000 },
  async () => {
    const d = await device(browser, { width: 1280, height: 800, autoNewSale: true })
    const { page, context } = d
    const button = await start(d)
    await sell(page, button)
    await page.getByPlaceholder(/Customer's phone/i).click()
    await page.waitForTimeout(12000)
    assert.equal(await page.getByText('Sale complete').count(), 1, 'still open after 12 s')
    await button(/new sale/i).click()
    await page.getByText('Sale complete').waitFor({ state: 'detached' })
    await context.close()
  },
)

test('the card is in the middle of the pay screen, across and down', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = await start(d)
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button(/^CHARGE/).click()
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
  const box = (sel) =>
    page
      .locator(sel)
      .first()
      .evaluate((el) => {
        const r = el.getBoundingClientRect()
        return { l: r.left, r: r.right, t: r.top, b: r.bottom }
      })
  const body = await box('.pay-body'),
    card = await box('.pay-card'),
    first = await box('.pay-main > :first-child'),
    last = await box('.pay-main > :last-child')
  assert.ok(Math.abs((card.l + card.r) / 2 - (body.l + body.r) / 2) <= 2, 'centred across')
  const above = first.t - body.t,
    below = body.b - last.b
  assert.ok(Math.abs(above - below) <= 2, `centred down: ${above}px above, ${below}px below`)
  assert.deepEqual(d.errors, [])
  await context.close()
})
