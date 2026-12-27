// Past tickets: a ticket that was saved, made smaller and then deleted can still be found, shows what it held
// before, and can be brought back as a saved ticket.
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

const CODES = { cola: '9556001000028', sugar: '9556001000141' }

test(
  'a deleted and shrunken ticket is found under Past tickets and can be brought back',
  { timeout: 90000 },
  async () => {
    const d = await device(browser, { width: 1366, height: 860 })
    const { page, context } = d
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    const dialog = () => page.locator('.modal').last()
    const scan = async (code) => {
      await page.keyboard.type(code)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(200)
    }
    const ticketMenu = async (item) => {
      await page.locator('.ticket-head > div > button.iconbtn').click()
      await page.locator('.ticket-head .card').getByRole('button', { name: item }).click()
    }
    const openTickets = () =>
      page
        .locator('.ticket-actions')
        .getByRole('button', { name: /^OPEN TICKETS/ })
        .click()

    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1111')
    await button('Menu', { exact: true }).waitFor()
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('0.00')
      await button('OPEN SHIFT').click()
    }

    // a bigger cafe ticket is saved: 2 colas and sugar
    await scan(CODES.cola)
    await scan(CODES.cola)
    await scan(CODES.sugar)
    await page.locator('.ticket-actions').getByRole('button', { name: 'SAVE', exact: true }).click()
    await dialog().locator('input').first().fill('CAFE')
    await dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()

    // later it is opened, a cola is taken off and the smaller ticket is saved over it
    await openTickets()
    await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).first().click()
    await page
      .locator('.tline')
      .filter({ hasText: /cola can/i })
      .first()
      .click()
    await dialog()
      .locator('.field')
      .filter({ has: page.locator('label', { hasText: /^Quantity$/ }) })
      .locator('input')
      .first()
      .fill('1')
    await dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()
    await page.locator('.ticket-actions').getByRole('button', { name: 'SAVE', exact: true }).click()

    // and then the ticket is deleted
    await openTickets()
    await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).first().click()
    await ticketMenu('Delete open ticket')
    await button('Delete ticket').click()
    await openTickets()
    assert.equal(
      await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).count(),
      0,
      'the saved ticket is gone from Open tickets',
    )

    // Past tickets still has every copy
    await button('Past tickets').click()
    const rows = dialog().locator('.ta-row')
    await rows.first().waitFor()
    const text = (await rows.allInnerTexts()).join('\n')
    assert.match(text, /Deleted/, 'the delete is listed')
    assert.match(text, /smaller than before/i, 'the smaller save is flagged')
    assert.match(text, /Before: 3 items/, 'and says what it held before')
    assert.ok((await rows.count()) >= 3, 'the first save, the smaller save and the delete')

    // open the deleted copy: its items are there, and it can be brought back
    await rows.filter({ hasText: 'Deleted' }).first().locator('.list-item').click()
    const open = rows.filter({ hasText: 'Deleted' }).first()
    assert.match(await open.innerText(), /cola/i)
    assert.match(await open.innerText(), /sugar/i)
    await open.getByRole('button', { name: /Bring back as a saved ticket/ }).click()
    await button('Bring back', { exact: true }).click()
    await page.waitForTimeout(400)

    // it is a saved ticket again (the Past tickets screen and the open list closed behind it)
    await openTickets()
    const back = dialog().locator('.list-item').filter({ hasText: 'CAFE' })
    assert.equal(await back.count(), 1, 'CAFE is back in Open tickets')
    assert.match(await back.first().innerText(), /2 items/)

    // the brought-back ticket is paid: its copy says Paid with the receipt number, and cannot be brought back again
    await back.first().click()
    await button(/^CHARGE/).click()
    await button(/^PAY CASH/).click()
    await page.getByText('Sale complete').waitFor()
    await button(/new sale/i).click()
    await openTickets()
    await button('Past tickets').click()
    const paid = dialog().locator('.ta-row').filter({ hasText: 'Paid' }).first()
    await paid.waitFor()
    assert.match(await paid.innerText(), /receipt #\S+/)
    await paid.locator('.list-item').click()
    assert.match(await paid.innerText(), /This ticket was paid/)
    assert.equal(await paid.getByRole('button', { name: /Bring back/ }).count(), 0)
    assert.deepEqual(d.errors, [])
    await context.close()
  },
)
