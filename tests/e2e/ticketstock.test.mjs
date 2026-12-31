// Stock goes down as soon as an item is on a ticket, before it is paid: on the tiles, in the price check and in Back
// Office. It comes back when the item or the ticket is removed, and paying does not take it off a second time.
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

const COLA = '9556001000028'
const stored = (page) =>
  readStored(
    page,
    `(() => { const i = db.items.find((x) => x.barcode === '${COLA}'); return { stock: i.stockBy.st_1, price: i.price, moves: db.stockMoves.filter((m) => m.itemId === i.id && m.storeId === 'st_1').length, tickets: db.openTickets.length } })()`,
    700,
  )

test('an item on a ticket is off the stock before the ticket is paid', { timeout: 240000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1366, height: 860 })
  const found = []
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const action = (n) => page.locator('.ticket-actions').getByRole('button', { name: n })
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  const openPos = async () => {
    await page.goto(server.url + '/pos.html')
    const menu = button('Menu', { exact: true })
    await page.locator('.login').or(button('Sini Mart Riana Green')).or(menu).first().waitFor()
    if (await button('Sini Mart Riana Green').count()) await button('Sini Mart Riana Green').click()
    if (!(await menu.count())) {
      await page.waitForSelector('.login')
      await page.keyboard.type('1234')
    }
    await menu.waitFor()
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('0')
      await button('OPEN SHIFT').click()
    }
  }
  const openOffice = async (hash) => {
    await page.goto(server.url + '/backoffice.html')
    // (someone who signed in a moment ago is still signed in)
    await page.locator('.login').or(page.locator('.bo-main')).first().waitFor()
    if (await page.locator('.login').count()) await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate((h) => {
      location.hash = h
    }, hash)
  }
  const saveTicket = async (name) => {
    await action('SAVE').click()
    if (name) await dialog().locator('input').first().fill(name)
    if (await dialog().count())
      await dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()
    await page.getByText('Ticket saved').waitFor()
  }
  // the number on the item's tile in the search
  const onTile = async (n, why) => {
    if (!(await page.getByPlaceholder(/Search name, SKU/).count()))
      await page
        .getByRole('button', { name: /^search/i })
        .first()
        .click()
    await page.getByPlaceholder(/Search name, SKU/).fill('cola can')
    const pill = page.locator('.tile .stockpill').first()
    await page
      .waitForFunction((x) => document.querySelector('.tile .stockpill')?.textContent.startsWith(x + ' '), String(n))
      .catch(async () => assert.fail(`${why}: expected ${n}, the tile says ${await pill.textContent()}`))
    await button('Close search').click()
  }

  await openPos()
  const start = await stored(page)
  await onTile(start.stock, 'before')

  // on the screen, not saved yet
  for (let i = 0; i < 3; i++) await scan(COLA)
  await onTile(start.stock - 3, '3 on the screen')
  // saved
  await saveTicket('CAFE')
  await onTile(start.stock - 3, 'saved')
  const saved = await stored(page)
  assert.equal(saved.stock, start.stock, 'the stock record waits for the payment')
  assert.equal(saved.moves, start.moves)
  assert.equal(saved.tickets, 1)

  // opened again: its saved copy is not counted twice; one more makes 4
  await action(/^OPEN TICKETS/).click()
  await dialog().getByText('CAFE').first().click()
  await page.locator('.modal').waitFor({ state: 'detached' })
  await onTile(start.stock - 3, 'opened again')
  await scan(COLA)
  await onTile(start.stock - 4, 'one more')
  await saveTicket()
  await onTile(start.stock - 4, 'saved again')

  // Back Office shows it, and saving the item (another price) changes no stock
  await openOffice('items')
  await page.locator('select').first().waitFor()
  await page.getByPlaceholder('Name, SKU, barcode').fill(COLA)
  const row = page.locator('tr.click').first()
  assert.match(await row.innerText(), /4 on unpaid tickets/)
  await row.click()
  const box = page.getByLabel('In stock at Sini Mart Riana Green')
  assert.equal(await box.inputValue(), String(start.stock - 4))
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  let now = await stored(page)
  assert.deepEqual([now.stock, now.moves], [start.stock, start.moves], 'saved without a stock change')
  // typed: 50 on the shelf, with 4 more on the ticket
  await row.click()
  await box.fill('50')
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  now = await stored(page)
  assert.deepEqual([now.stock, now.moves], [54, start.moves + 1])
  found.push(...(await problems(page, 'item list')))
  await page.evaluate(() => {
    location.hash = 'inventory'
  })
  await page
    .getByText(/on unpaid tickets/)
    .first()
    .waitFor()
  found.push(...(await problems(page, 'inventory')))
  // a count is what is on the shelf; the 4 on the ticket are not there to be counted
  await page.locator('select.store-switch').first().selectOption('st_1')
  const count = async (n, expected) => {
    await button('STOCK ADJUSTMENT').click()
    await dialog().getByLabel('Reason').selectOption('Inventory count')
    await dialog()
      .getByLabel(/^Add item/)
      .fill(COLA)
    await page.keyboard.press('Enter')
    assert.equal(await dialog().locator('tbody td').nth(1).innerText(), String(expected))
    await dialog()
      .getByLabel(/^Counted/)
      .fill(String(n))
    await button('SAVE COUNT').click()
    await page.waitForTimeout(300)
    if (await button('YES, SAVE').count()) await button('YES, SAVE').click()
    await page.locator('.modal').waitFor({ state: 'detached' })
    return (await stored(page)).stock
  }
  assert.equal(await count(2, 50), 6)
  assert.equal(await count(50, 2), 54)

  // paid: taken off once
  await openPos()
  await onTile(50, 'after the count')
  await action(/^OPEN TICKETS/).click()
  await dialog().getByText('CAFE').first().click()
  await page.locator('.modal').waitFor({ state: 'detached' })
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  now = await stored(page)
  assert.deepEqual([now.stock, now.tickets], [50, 0])
  await button(/NEW SALE/).click()
  await onTile(50, 'paid')

  // a ticket that is deleted gives its items back
  await scan(COLA)
  await scan(COLA)
  await saveTicket('LATER')
  await onTile(48, 'another ticket')
  await action(/^OPEN TICKETS/).click()
  await dialog().getByText('LATER').first().click()
  await page.locator('.modal').waitFor({ state: 'detached' })
  await page.locator('.ticket-head > div > button.iconbtn').click()
  await page.locator('.ticket-head .card').getByRole('button', { name: 'Delete open ticket' }).click()
  await button('Delete ticket').click()
  await onTile(50, 'deleted')

  // "Not allowed" below zero: what a saved ticket holds cannot be sold to someone else
  await scan(COLA)
  await action('SAVE').click()
  await dialog().locator('input').first().fill('ALL OF IT')
  await dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()
  await stored(page)
  await openOffice('items')
  await page.getByPlaceholder('Name, SKU, barcode').fill(COLA)
  await row.click()
  await box.fill('1')
  await button('SAVE', { exact: true }).click()
  await page.getByText('Item saved').waitFor()
  await page.evaluate(() => {
    location.hash = 'settings'
  })
  await page.getByRole('radio', { name: 'Not allowed' }).click()
  assert.equal((await stored(page)).stock, 2)
  await openPos()
  await scan(COLA)
  await page.locator('.tline').first().waitFor()
  await scan(COLA)
  await page.getByText(/out of stock at this shop/).waitFor()
  assert.equal(await page.locator('.tline').count(), 1)
  assert.deepEqual(found, [])
  assert.deepEqual(errors, [])
  await context.close()
})
