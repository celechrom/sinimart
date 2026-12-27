// Item list and Receive stock are on the POS for everyone; cashiers don't see the Back Office button.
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

async function signIn(page, pin) {
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type(pin)
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor()
  if (await page.getByRole('button', { name: 'OPEN SHIFT' }).count()) {
    await page.getByLabel(/starting cash/i).fill('0.00')
    await page.getByRole('button', { name: 'OPEN SHIFT' }).click()
  }
}
const openMenu = (page) => page.getByRole('button', { name: 'Menu', exact: true }).click()

test(
  'a cashier has Item list and Receive stock on the POS, and no Back Office button',
  { timeout: 90000 },
  async () => {
    const d = await device(browser, { width: 1280, height: 800 })
    const { page } = d
    await signIn(page, '1111')
    await openMenu(page)
    const nav = page.locator('aside.drawer nav')
    await nav.locator('[data-page="items"]').waitFor()
    await nav.locator('[data-page="receive"]').waitFor()
    assert.equal(await nav.getByText('Open Back Office').count(), 0, 'no Back Office button for a cashier')

    // the item list: find, open and change an item (price and cost); no import, no delete, no cost column
    await nav.locator('[data-page="items"]').click()
    const main = page.locator('.bo-main')
    await main.getByRole('button', { name: 'ADD ITEM' }).waitFor()
    assert.equal(await main.getByRole('button', { name: 'Import CSV' }).count(), 0)
    assert.equal(await main.getByRole('columnheader', { name: 'Cost' }).count(), 0, 'cost hidden from a cashier')
    await main.getByPlaceholder('Name, SKU, barcode').fill('isotonic')
    await main.locator('tr.click').first().click()
    const modal = page.locator('.modal').last()
    await modal.getByText('Edit item').waitFor()
    assert.equal(await modal.getByRole('button', { name: 'Delete' }).count(), 0, 'a cashier cannot delete items')
    await modal.getByLabel(/^Price \(/).fill('3.70')
    await modal.getByLabel('Cost', { exact: true }).fill('2.40') // a cashier can enter the cost
    await modal.getByRole('button', { name: 'SAVE', exact: true }).click()
    await page.getByText('Item saved').waitFor()
    await main.locator('tr.click').first().getByText('3.70').waitFor()
    await main.locator('tr.click').first().click()
    assert.equal(
      Number(await page.locator('.modal').last().getByLabel('Cost', { exact: true }).inputValue()),
      2.4,
      'the cost was saved',
    )
    await page.keyboard.press('Escape')

    // receive stock opens
    await openMenu(page)
    await nav.locator('[data-page="receive"]').click()
    await page.locator('.topbar .title', { hasText: 'Receive stock' }).waitFor()
    assert.deepEqual(d.errors, [])
    await d.context.close()
  },
)

test('the owner still has the Back Office button and can delete items from the POS', { timeout: 60000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page } = d
  await signIn(page, '1234')
  await openMenu(page)
  const nav = page.locator('aside.drawer nav')
  await nav.getByText('Open Back Office').waitFor()
  await nav.locator('[data-page="items"]').click()
  const main = page.locator('.bo-main')
  await main.getByRole('button', { name: 'Import CSV' }).waitFor()
  await main.locator('tr.click').first().click()
  await page.locator('.modal').last().getByRole('button', { name: 'Delete' }).waitFor()
  assert.deepEqual(d.errors, [])
  await d.context.close()
})
