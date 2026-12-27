// A new shop's first day, as a person would do it, including the mistakes:
// set up → add an item → open a shift → cash sale → card sale with no internet → refund.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => {
  server = await serve(builds.real)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const OWNER_PIN = '3917'

for (const [name, width, height] of [
  ['computer', 1280, 800],
  ['phone', 360, 740],
]) {
  test(`first day on a ${name}`, { timeout: 150000 }, async () => {
    const d = await device(browser, { width, height })
    const { page } = d
    const found = []
    const look = async (where) => found.push(...(await problems(page, where)))
    const button = (n, opts = {}) => page.getByRole('button', { name: n, ...opts })
    const seeText = (t) => page.getByText(t).first().waitFor()
    const dialog = page.locator('.modal').last()

    // ---- first start: weak and mistyped PINs are refused ----
    await page.goto(server.url + '/backoffice.html')
    await page.getByLabel('Your name').fill('Aisyah')
    const start = async (a, b) => {
      await page.getByLabel('4-digit PIN').fill(a)
      await page.getByLabel('PIN again').fill(b)
      await button('START').click()
    }
    await look('first start')
    await start('1234', '1234')
    await seeText('Choose a PIN that is harder to guess')
    await start(OWNER_PIN, '3918')
    await seeText("The two PINs don't match")
    await start(OWNER_PIN, OWNER_PIN)
    await page.waitForSelector('.bo-main')

    // ---- add an item: no name and a negative price cannot be saved ----
    await page.evaluate(() => {
      location.hash = 'items'
    })
    await button(/add item/i)
      .first()
      .click()
    assert.ok(await dialog.getByRole('button', { name: 'SAVE' }).isDisabled())
    await seeText('Type the item name')
    await dialog.getByLabel('Name', { exact: true }).fill('Test Milo 1kg')
    await dialog.getByLabel(/^Price \(/).fill('-3')
    await seeText("Price can't be negative")
    assert.ok(await dialog.getByRole('button', { name: 'SAVE' }).isDisabled())
    await dialog.getByLabel(/^Price \(/).fill('3.52')
    await dialog.getByLabel('In stock at Sini Mart Riana Green').fill('10')
    await look('add item')
    await dialog.getByRole('button', { name: 'SAVE' }).click()
    await seeText('Item saved')
    await look('item list')
    // still there after the page is closed and opened again; the SKU the app gave it, as the item list shows it
    await page.reload()
    await page.waitForSelector('.bo-main')
    const code = (
      await page.locator('tbody tr').filter({ hasText: 'TEST MILO 1KG' }).locator('.small.muted').first().innerText()
    )
      .split('·')[0]
      .trim()
    assert.match(code, /^\d{12}$/)

    // ---- the till: choose the shop, a wrong PIN is refused ----
    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('4826')
    await seeText('Incorrect PIN')
    await page.keyboard.type(OWNER_PIN)
    await button('Menu', { exact: true }).waitFor()

    const menu = async (view) => {
      await button('Menu', { exact: true }).click()
      await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
    }
    const ticketTotal = () => button(width < 600 ? /^Ticket \(1\) · RM 3\.52/ : /^CHARGE\s*RM 3\.52/)
    const scan = async () => {
      await page.keyboard.type(code)
      await page.keyboard.press('Enter')
      await ticketTotal().waitFor()
    }

    // on a phone the ticket sits behind a button at the bottom
    const charge = async () => {
      if (width < 600) await button(/^Ticket \(\d/).click()
      await button(/^CHARGE/).click()
    }

    // ---- no shift: no cash ----
    await scan()
    await charge()
    await seeText('open a shift for cash')
    await look('payment without a shift')
    await button('Back', { exact: true }).click()
    if (width < 600) await button('Back to items').click()

    // ---- open a shift, pay RM 5 cash: total rounds to 3.50, change 1.50 ----
    await menu('Shift')
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
    await seeText('Expected cash amount')
    await look('open shift')
    await menu('Sales')
    await page.waitForTimeout(500)
    if (!(await ticketTotal().count())) await scan() // the unpaid ticket is kept
    await charge()
    await look('payment')
    await button('RM 5.00').click() // a quick amount pays cash at once
    await seeText('Sale complete')
    await seeText('RM 1.50')
    await look('sale complete')
    // closed or reloaded straight after the sale: the receipt must already be on the device
    await page.reload()
    await button('Menu', { exact: true }).waitFor()
    await menu('Receipts')
    await page.getByRole('cell', { name: /00001/ }).waitFor()
    await menu('Sales')
    await button('Menu', { exact: true }).waitFor()
    assert.equal(await page.locator('.tline').count(), 0, 'the paid ticket must not come back to be charged again')

    // ---- the internet drops: selling goes on ----
    await d.context.setOffline(true)
    await scan()
    await charge()
    await button('CARD', { exact: true }).click()
    await seeText('Has the payment gone through')
    await look('confirm card')
    await button('YES, PAID').click()
    await seeText('Sale complete')
    await button(/new sale/i).click()
    await d.context.setOffline(false)

    // ---- refund the cash sale; it cannot be refunded twice ----
    await menu('Receipts')
    await page.getByRole('cell', { name: /00001/ }).click()
    await button('REFUND', { exact: true }).click()
    await look('refund')
    assert.ok(await dialog.getByRole('button', { name: 'REFUND', exact: true }).isDisabled(), 'nothing is chosen yet')
    await dialog.getByRole('button', { name: 'Whole receipt' }).click()
    await dialog.getByRole('button', { name: /^REFUND RM 3\.50/ }).click()
    await seeText("This can't be undone")
    await look('confirm refund')
    await dialog.getByRole('button', { name: 'REFUND', exact: true }).click()
    await seeText('Refunded RM 3.50')
    while (await page.locator('.modal').count()) await dialog.getByRole('button', { name: 'Close' }).first().click()
    await page.getByRole('cell', { name: /00001/ }).click()
    await button('PRINT', { exact: true }).waitFor()
    assert.equal(await button('REFUND', { exact: true }).count(), 0, 'a refunded receipt offers no second refund')

    // ---- what was kept, after closing and reopening the till ----
    await page.reload()
    await button('Menu', { exact: true }).waitFor()
    await menu('Receipts')
    await page.getByRole('cell', { name: /00003/ }).waitFor()
    const rows = (await page.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '))
    assert.equal(rows.length, 3)
    assert.ok(
      rows.some((t) => /#00001/.test(t) && /Refunded/.test(t) && /RM 3\.50/.test(t)),
      rows.join(' / '),
    )
    assert.ok(
      rows.some((t) => /#00002/.test(t) && /RM 3\.52/.test(t)),
      rows.join(' / '),
    )
    assert.ok(
      rows.some((t) => /#00003/.test(t) && /Refund/.test(t) && /-RM 3\.50/.test(t)),
      rows.join(' / '),
    )
    await menu('Price check')
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.locator('.row.small').filter({ hasText: 'Sini Mart Riana Green' }).first().waitFor()
    const stockLine = await page.locator('.row.small').filter({ hasText: 'Sini Mart Riana Green' }).first().innerText()
    assert.match(stockLine, /\b9\b/, '10 in stock, 2 sold, 1 returned: ' + stockLine)

    assert.deepEqual([...found, ...d.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e))], [])
    await d.context.close()
  })
}

test('five wrong PINs lock the keypad for a while', { timeout: 60000 }, async () => {
  const d = await device(browser)
  await d.page.goto(server.url + '/backoffice.html')
  await d.page.getByLabel('Your name').fill('Aisyah')
  await d.page.getByLabel('4-digit PIN').fill(OWNER_PIN)
  await d.page.getByLabel('PIN again').fill(OWNER_PIN)
  await d.page.getByRole('button', { name: 'START' }).click()
  await d.page.waitForSelector('.bo-main')
  await d.page.getByRole('button', { name: 'Lock' }).click()
  await d.page.waitForSelector('.login')
  for (let i = 0; i < 5; i++) {
    await d.page.keyboard.type('4826')
    await d.page.waitForTimeout(500)
  }
  await d.page.getByText('Too many wrong PINs').waitFor()
  await d.page.keyboard.type(OWNER_PIN)
  await d.page.waitForTimeout(600)
  assert.equal(await d.page.locator('.bo-main').count(), 0, 'the right PIN waits too')
  await d.context.close()
})
