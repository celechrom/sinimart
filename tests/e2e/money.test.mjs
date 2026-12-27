// Every way money moves through the till, checked against the cash drawer on the Shift screen:
// cash sale, refund, hutang sale and repayment, reversing a repayment, gift voucher, pay in, pay out,
// and a bill paid from the drawer in Back Office. The expected cash must follow each one, and survive a reload.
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

test('the cash drawer follows every money action', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const menu = async (view) => {
    await button('Menu', { exact: true }).click()
    await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
  }
  const confirm = async (name) => {
    await dialog().getByRole('button', { name, exact: true }).click()
    await page.waitForTimeout(200)
  }
  const closeAll = async () => {
    for (let i = 0; i < 6 && (await page.locator('.modal').count()); i++) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(150)
    }
    if (await page.locator('.modal').count())
      console.log(
        'STUCK',
        (await dialog().innerText()).slice(0, 300).replace(/\n/g, ' | '),
        await dialog().locator('button').allInnerTexts(),
      )
  }
  // the Shift screen's cash drawer box, as numbers
  const drawer = async () => {
    await menu('Shift')
    await page.getByText('Expected cash amount').waitFor()
    const text = await page.locator('body').innerText()
    const read = (label) => {
      const m = text.match(new RegExp(label + '\\s*\\n\\s*(-?)RM ([\\d,.]+)'))
      assert.ok(m, `no "${label}" on the Shift screen`)
      return Number((m[1] + m[2]).replace(/,/g, ''))
    }
    return {
      start: read('Starting cash'),
      sales: read('Cash payments'),
      refunds: Math.abs(read('Cash refunds')),
      payIn: read('Paid in'),
      payOut: Math.abs(read('Paid out')),
      expected: read('Expected cash amount'),
    }
  }
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }

  // Back Office: Aisyah may buy on hutang up to RM 200
  const bo = await context.newPage()
  await bo.goto(server.url + '/backoffice.html')
  await bo.waitForSelector('.login')
  await bo.keyboard.type('1234')
  await bo.waitForSelector('.bo-main')
  await bo.evaluate(() => {
    location.hash = 'customers'
  })
  await bo.getByRole('cell', { name: 'Aisyah Rahman' }).click()
  await bo
    .locator('.modal')
    .getByLabel(/credit limit/i)
    .fill('200.00')
  await bo.locator('.modal').getByRole('button', { name: 'SAVE', exact: true }).click()
  await bo.locator('.modal').last().getByRole('radio', { name: 'Agreed with the owner' }).click()
  await bo.locator('.modal').last().getByRole('button', { name: 'CONTINUE' }).click()

  // the till, a manager, shift opened with RM 100 (a page in the background barely gets animation frames, so bring it forward)
  await page.bringToFront()
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('2222')
  await button('Menu', { exact: true }).waitFor()
  await menu('Shift')
  await page.getByLabel(/starting cash/i).fill('100.00')
  await button('OPEN SHIFT').click()
  assert.deepEqual(await drawer(), { start: 100, sales: 0, refunds: 0, payIn: 0, payOut: 0, expected: 100 })

  // cash sale, exact money: RM 21.90 in
  await menu('Sales')
  await scan('9556001000059')
  await button(/^CHARGE/).click()
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await button(/new sale/i).click()
  assert.equal((await drawer()).expected, 121.9)

  // refund it: RM 21.90 back out
  await menu('Receipts')
  await page.locator('tbody tr').first().click()
  await button('REFUND', { exact: true }).click()
  await dialog()
    .getByRole('button', { name: /^One more back: CHOCOLATE MALT/ })
    .click()
  await dialog()
    .getByRole('button', { name: /^REFUND RM 21\.90/ })
    .click()
  await confirm('REFUND')
  await closeAll()
  assert.deepEqual(await drawer(), { start: 100, sales: 21.9, refunds: 21.9, payIn: 0, payOut: 0, expected: 100 })

  // hutang sale: no cash moves
  await menu('Sales')
  await scan('9556001000059')
  await button('Add customer').click()
  await dialog().locator('input').first().fill('aisyah')
  await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
  await button(/^CHARGE/).click()
  await page
    .locator('.paytypes button')
    .filter({ hasText: /hutang|credit/i })
    .first()
    .click()
  if (await page.locator('.modal').count())
    await dialog()
      .getByRole('button', { name: /^(YES|OK|CONFIRM)/ })
      .first()
      .click()
  await page.getByText('Sale complete').waitFor()
  await button(/new sale/i).click()
  assert.equal((await drawer()).expected, 100)

  // Aisyah pays her hutang in cash at the till: RM 21.90 in, then the payment is reversed: out again
  await menu('Sales')
  await button('Add customer').click()
  await dialog().locator('input').first().fill('aisyah')
  await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
  await button(/^Customer: Aisyah/).click()
  await dialog().getByRole('button', { name: 'Receive payment', exact: true }).click()
  await page.getByLabel('Top up amount').fill('21.90')
  await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
  await confirm('YES, PAID')
  await closeAll()
  assert.equal((await drawer()).payIn, 21.9)
  await menu('Sales')
  await button(/^Customer: Aisyah/).click()
  await dialog()
    .getByRole('button', { name: /^Reverse last payment/ })
    .click()
  await confirm('REVERSE')
  await closeAll()
  assert.deepEqual(await drawer(), { start: 100, sales: 21.9, refunds: 21.9, payIn: 21.9, payOut: 21.9, expected: 100 })

  // a RM 50 gift voucher paid in cash: in as a pay-in
  await menu('Sell gift voucher')
  await dialog().getByRole('button', { name: 'RM 50.00', exact: true }).click()
  await dialog()
    .getByRole('button', { name: /^SELL RM 50\.00/ })
    .click()
  await confirm('SOLD — PRINT')
  await closeAll()
  assert.equal((await drawer()).expected, 150)

  // pay in RM 10, pay out RM 5
  await button('Pay in').click()
  await page.keyboard.type('2222')
  await dialog()
    .getByLabel(/amount/i)
    .fill('10.00')
  await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
  await button('Pay out').click()
  await page.keyboard.type('2222')
  await dialog()
    .getByLabel(/amount/i)
    .fill('5.00')
  await dialog()
    .getByLabel(/comment|what is it for/i)
    .fill('Plastic bags')
  await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
  await confirm('YES, PAY OUT')
  await closeAll()
  assert.equal((await drawer()).expected, 155)

  // Back Office: a RM 12.50 bill paid from Riana Green's drawer
  await bo.bringToFront()
  await bo.evaluate(() => {
    location.hash = 'expenses'
  })
  await bo.getByRole('button', { name: 'Add manually' }).click()
  const ex = bo.locator('.modal').last()
  await ex.getByLabel('Shop').selectOption({ label: 'Sini Mart Riana Green' })
  await ex.getByLabel(/^Amount/).fill('12.50')
  await ex.getByLabel('Paid by').selectOption({ label: 'Cash drawer' })
  await ex.getByRole('button', { name: 'SAVE', exact: true }).click()
  await bo.waitForTimeout(800)

  const end = { start: 100, sales: 21.9, refunds: 21.9, payIn: 81.9, payOut: 39.4, expected: 142.5 }
  await page.bringToFront()
  await page.reload()
  await button('Menu', { exact: true }).waitFor()
  assert.deepEqual(await drawer(), end, 'after closing and reopening the till')
  assert.deepEqual(d.errors, [])
  await context.close()
})
