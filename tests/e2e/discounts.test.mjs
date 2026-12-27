// A discount with no value in Back Office: any cashier types the value at the POS when it is given,
// on the whole ticket or on one item, and can change it later.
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

const CODES = { isotonic: '9556001000035', rice: '9556001000127' }
const amount = (s) => Number(String(s).replace(/[^\d.]/g, ''))

test('a discount typed at the POS', { timeout: 90000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()

  // ---- Back Office: a discount saved with the value left empty ----
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'discounts'
  })
  await button('ADD DISCOUNT').click()
  await dialog().getByLabel('Name').fill('Staff')
  await dialog().getByRole('button', { name: '%', exact: true }).click()
  await dialog().getByRole('button', { name: 'SAVE' }).click()
  await page.locator('.bo-main tr', { hasText: 'STAFF' }).getByText('Typed at POS').waitFor()
  // an amount one too
  await button('ADD DISCOUNT').click()
  await dialog().getByLabel('Name').fill('Less')
  await dialog().getByRole('button', { name: 'RM', exact: true }).click()
  await dialog().getByRole('button', { name: 'SAVE' }).click()
  await page.locator('.bo-main tr', { hasText: 'LESS' }).getByText('Typed at POS').waitFor()

  // ---- the till, signed in as a cashier ----
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('0.00')
    await button('OPEN SHIFT').click()
  }
  const scan = async (c) => {
    await page.keyboard.type(c)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  await scan(CODES.isotonic)
  await scan(CODES.rice)
  const charge = async () => amount(await button(/^CHARGE/).innerText())
  const before = await charge()
  assert.ok(before > 0)

  // ticket discount: the tile asks for the value; wrong values are refused
  await button('Search', { exact: true }).click()
  await page.getByRole('button', { name: 'Discounts', exact: true }).click()
  const tile = page.locator('.pos-grid .tile', { hasText: 'STAFF' })
  await tile.getByText('Type value').waitFor()
  await tile.click()
  const box = dialog().getByLabel('Discount (%)')
  await box.fill('150')
  await dialog().getByText('A percentage discount can be at most 100%').waitFor()
  assert.ok(await dialog().getByRole('button', { name: 'OK' }).isDisabled())
  await box.fill('10')
  await box.press('Enter')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.modal').count(), 0)
  await tile.getByText('10% · applied').waitFor()
  const after10 = await charge()
  assert.ok(Math.abs(after10 - Math.round(before * 0.9 * 20) / 20) < 0.051, `10% off ${before} → ${after10}`)

  // the value can be changed from the ticket
  await page.locator('.tsum', { hasText: 'STAFF' }).getByRole('button', { name: '10%' }).click()
  await dialog().getByLabel('Discount (%)').fill('20')
  await dialog().getByRole('button', { name: 'OK' }).click()
  await page.waitForTimeout(300)
  const after20 = await charge()
  assert.ok(Math.abs(after20 - Math.round(before * 0.8 * 20) / 20) < 0.051, `20% off ${before} → ${after20}`)
  await page.locator('.tsum', { hasText: 'STAFF' }).getByRole('button', { name: 'remove' }).click()
  await page.waitForTimeout(200)
  assert.equal(await charge(), before)

  // item discount: the value is typed beside it in the item window
  await page
    .locator('.tline')
    .filter({ hasText: /isotonic/i })
    .first()
    .click()
  const line = dialog()
  await line.locator('label.check', { hasText: 'LESS' }).locator('input').check()
  await line.getByRole('button', { name: 'SAVE' }).click()
  await line.getByText('LESS: Type the amount').waitFor()
  await line.getByLabel('LESS value').fill('0.50')
  await line.getByRole('button', { name: 'SAVE' }).click()
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.modal').count(), 0)
  const lineOff = await charge()
  assert.ok(lineOff < before && before - lineOff <= 0.55 + 0.051, `RM 0.50 off one item: ${before} → ${lineOff}`)

  // the item window shows the typed value again
  await page
    .locator('.tline')
    .filter({ hasText: /isotonic/i })
    .first()
    .click()
  assert.equal(await dialog().getByLabel('LESS value').inputValue(), '0.50')
  await page.keyboard.press('Escape')

  // pay as usual
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  assert.deepEqual(d.errors, [])
  await d.context.close()
})
