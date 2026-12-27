// Part payments: a customer pays an amount of a saved ticket now and the rest later.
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
  'part of a saved ticket is paid now, the balance later; the lock and the limits hold',
  { timeout: 120000 },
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
    const money = (t) => Number(String(t).replace(/[^0-9.]/g, ''))

    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1111') // a cashier
    await button('Menu', { exact: true }).waitFor()
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('0.00')
      await button('OPEN SHIFT').click()
    }

    await scan(CODES.cola)
    await scan(CODES.cola)
    await scan(CODES.sugar)
    const total = money(await page.locator('.tsum.total').first().innerText())
    assert.ok(total > 3, 'the ticket has a total to part-pay')
    await page.locator('.ticket-actions').getByRole('button', { name: 'SAVE', exact: true }).click()
    await dialog().locator('input').first().fill('CAFE')
    await dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()

    // pay RM 1 now: zero and too much are refused, then RM 1.00 goes through in cash
    await openTickets()
    await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).first().click()
    await ticketMenu('Pay part of ticket')
    const amount = dialog().locator('input[data-money]')
    await amount.fill('0.00')
    assert.equal(await dialog().getByRole('button', { name: 'PAY PART' }).isDisabled(), true)
    await amount.fill((total + 5).toFixed(2))
    assert.match(await dialog().getByRole('alert').innerText(), /At most/)
    assert.equal(await dialog().getByRole('button', { name: 'PAY PART' }).isDisabled(), true)
    await amount.fill('1.00')
    await dialog().getByRole('button', { name: 'PAY PART' }).click()
    assert.equal(await page.getByRole('button', { name: /CREDIT/ }).count(), 0, 'no credit tile on a part payment')
    await page.locator('#pay-cash').fill('5.00') // the customer hands over RM 5 for RM 1
    await button(/^PAY CASH/).click()
    await page.getByText('Payment taken').waitFor()
    const doneText = await page.locator('.pay-body').innerText()
    assert.match(doneText, /Balance left on the ticket/)
    assert.match(
      doneText,
      new RegExp('RM ' + (total - 1).toFixed(2).replace('.', '\\.')),
      'the balance shown is what is left, not paid twice',
    )
    assert.match(doneText, /RM 4\.00/, 'the change for the RM 5 is shown')
    await button(/new sale/i).click()

    // the ticket shows what was paid and what is left
    await openTickets()
    const row = dialog().locator('.list-item').filter({ hasText: 'CAFE' }).first()
    assert.match(await row.innerText(), /Paid RM 1\.00/)
    assert.match(await row.innerText(), new RegExp('Balance RM ' + (total - 1).toFixed(2).replace('.', '\\.')))

    // a cashier cannot clear or delete a part-paid ticket
    await row.click()
    assert.match(
      await page.locator('.tsum.total').last().innerText(),
      new RegExp((total - 1).toFixed(2).replace('.', '\\.')),
    )
    await ticketMenu('Delete open ticket')
    assert.match(await page.locator('.toast').last().innerText(), /already paid/)
    await ticketMenu('Clear ticket')
    assert.match(await page.locator('.toast').last().innerText(), /already paid/)
    assert.ok((await page.locator('.tline').count()) >= 2, 'the items are still on the ticket')

    // items added to the ticket raise the balance
    await scan(CODES.sugar)
    const more = money(await page.locator('.tsum.total').last().innerText())
    assert.ok(more > total - 1, 'the balance went up with the new item')
    await page.locator('.ticket-actions').getByRole('button', { name: 'SAVE', exact: true }).click()
    await openTickets()
    await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).first().click()

    // paying the whole balance with PAY PART is the final payment: it asks for the balance and books the sale
    await ticketMenu('Pay part of ticket')
    await dialog().locator('input[data-money]').fill(more.toFixed(2))
    await dialog().getByRole('button', { name: 'PAY PART' }).click()
    assert.equal(money(await page.locator('.pay-amount').first().innerText()), more)
    await button(/^PAY CASH/).click()
    await page.getByText('Sale complete').waitFor()
    await button(/new sale/i).click()

    // Past tickets tells the story, and the receipts list has the payment and the sale
    await openTickets()
    assert.equal(await dialog().locator('.list-item').filter({ hasText: 'CAFE' }).count(), 0, 'the paid ticket is gone')
    await button('Past tickets').click()
    const text = (await dialog().locator('.ta-row').allInnerTexts()).join('\n')
    assert.match(text, /Part paid/)
    assert.match(text, /Paid/)
    assert.deepEqual(d.errors, [])
    await context.close()
  },
)
