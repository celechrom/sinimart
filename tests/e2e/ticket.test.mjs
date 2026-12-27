// The ticket while it is being rung up: the customer screen follows it (and thanks the customer after payment),
// and the ticket history says, for each item, who added or changed it and when.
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

const CODES = { cola: '9556001000028', isotonic: '9556001000035', rice: '9556001000127', sugar: '9556001000141' }

function till(page) {
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  return {
    button,
    dialog,
    scan: async (code) => {
      await page.keyboard.type(code)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(200)
    },
    menu: async (view) => {
      await button('Menu', { exact: true }).click()
      await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
    },
    ticketMenu: async (item) => {
      await page.locator('.ticket-head > div > button.iconbtn').click()
      await page.locator('.ticket-head .card').getByRole('button', { name: item }).click()
    },
    signIn: async (pin) => {
      await page.waitForSelector('.login')
      await page.keyboard.type(pin)
      await button('Menu', { exact: true }).waitFor()
      if (await button('OPEN SHIFT').count()) {
        await page.getByLabel(/starting cash/i).fill('0.00')
        await button('OPEN SHIFT').click()
      }
    },
  }
}

test('the customer screen keeps the thank-you until the next item', { timeout: 60000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const t = till(page)
  const cds = await context.newPage()
  await cds.goto(server.url + '/cds.html')
  const shown = () => cds.locator('.cds-main').innerText()

  await page.bringToFront() // a page in the background barely gets animation frames
  await page.goto(server.url + '/pos.html')
  await t.button('Sini Mart Riana Green').click()
  await t.signIn('1111')
  await t.scan(CODES.isotonic)
  await t.scan(CODES.rice)
  await assert.doesNotReject(
    cds
      .locator('.cds-main')
      .getByText(/isotonic/i)
      .waitFor(),
    'the customer sees the ticket',
  )

  await t.button(/^CHARGE/).click()
  await t.button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await page.waitForTimeout(1500)
  assert.match(await shown(), /terima kasih|thank/i, 'still thanking the customer after the sale')
  await t.button(/new sale/i).click()
  await page.waitForTimeout(800)
  assert.match(await shown(), /terima kasih|thank/i, 'NEW SALE leaves the thank-you up')

  await t.scan(CODES.isotonic)
  await page.waitForTimeout(500)
  assert.match(await shown(), /isotonic/i)
  assert.doesNotMatch(await shown(), /terima kasih|thank/i, 'the next item replaces the thank-you')

  // a payment that is cancelled puts the ticket back on the customer screen
  await t.button(/^CHARGE/).click()
  await page.waitForTimeout(300)
  assert.match(await shown(), /amount to pay|jumlah/i)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  if (!(await t.button(/^CHARGE/).count())) await page.locator('button[aria-label="Back"], .pay-back').first().click()
  await page.waitForTimeout(400)
  assert.match(await shown(), /isotonic/i, 'cancelled payment shows the ticket again')
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('the ticket history shows who added and changed each item', { timeout: 60000 }, async () => {
  const d = await device(browser, { width: 1366, height: 860 })
  const { page, context } = d
  const t = till(page)
  const now = new Date()
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 21, 44)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 10)
  await page.clock.install({ time: yesterday })

  // last night the cashier starts a ticket and saves it under FARIDDY
  await page.goto(server.url + '/pos.html')
  await t.button('Sini Mart Riana Green').click()
  await t.signIn('1111')
  await t.scan(CODES.cola)
  await t.scan(CODES.cola)
  await t.scan(CODES.sugar)
  await page.locator('.ticket-actions').getByRole('button', { name: 'SAVE', exact: true }).click()
  await t.dialog().locator('input').first().fill('FARIDDY')
  await t.dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()

  // this morning the manager carries on: adds rice, takes one cola off
  await page.clock.setSystemTime(today)
  await t.menu('Lock')
  await t.signIn('2222')
  await page.locator('.ticket-actions').getByRole('button', { name: 'OPEN TICKETS' }).click()
  await t.dialog().locator('.list-item, tr').filter({ hasText: 'FARIDDY' }).first().click()
  await t.scan(CODES.rice)
  await page
    .locator('.tline')
    .filter({ hasText: /cola can/i })
    .first()
    .click()
  await t
    .dialog()
    .locator('.field')
    .filter({ has: page.locator('label', { hasText: /^Quantity$/ }) })
    .locator('input')
    .first()
    .fill('1')
  await t.dialog().locator('.modal-foot').getByRole('button', { name: 'SAVE', exact: true }).click()

  const history = async () => {
    await t.ticketMenu('Ticket history')
    const items = await t.dialog().locator('.ih-item').allInnerTexts()
    const of = (name) => items.find((s) => new RegExp(name, 'i').test(s)) || ''
    return { items, of }
  }
  let h = await history()
  assert.match(h.of('cola'), /Added by Cashier 1 · yesterday 21:44/)
  assert.match(h.of('cola'), /Added 1 more · Cashier 1 · yesterday 21:44/)
  assert.match(h.of('cola'), /Quantity 2 → 1 · Manager · today/)
  assert.match(h.of('sugar'), /Added by Cashier 1 · yesterday/)
  assert.match(h.of('rice'), /Added by Manager · today/)
  await t
    .dialog()
    .getByRole('tab', { name: /Everything/ })
    .click()
  assert.ok((await t.dialog().locator('table.tbl tbody tr').count()) >= 6, 'the full timeline is one tap away')
  await page.keyboard.press('Escape')

  // the ticket itself can show who added each line
  await t.ticketMenu('Show who added each item')
  const notes = (await page.locator('.tline .added-by').allInnerTexts()).join(' / ')
  assert.match(notes, /Cashier · yesterday 21:44/)
  assert.match(notes, /Manager · today/)

  // a removed item stays in the history, with who removed it
  await page.locator('.tline').filter({ hasText: /sugar/i }).first().click()
  await t
    .dialog()
    .getByRole('button', { name: /^remove/i })
    .first()
    .click()
  if (await page.locator('.modal .keypad').count()) await page.keyboard.type('2222')
  h = await history()
  assert.match(h.of('sugar'), /removed/)
  assert.match(h.of('sugar'), /Removed from the ticket · Manager/)
  await page.keyboard.press('Escape')

  // after the sale the receipt keeps the same history
  await t.button(/^CHARGE/).click()
  await t.button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await t.button(/new sale/i).click()
  await t.menu('Receipts')
  await page.locator('tbody tr').first().click()
  await t.dialog().getByRole('button', { name: 'Ticket history' }).click()
  const receipt = await t.dialog().locator('.ih-item').allInnerTexts()
  assert.equal(receipt.length, 3)
  assert.ok(receipt.some((s) => /rice/i.test(s) && /Manager · today/.test(s)))
  assert.ok(receipt.some((s) => /cola/i.test(s) && /Cashier 1 · yesterday/.test(s)))
  assert.deepEqual(d.errors, [])
  await context.close()
})

test(
  'a ticket line slid to the left shows REMOVE; a tap on a line closes it again, Remove takes the line off, and the next tap works',
  {
    timeout: 60000,
  },
  async () => {
    const d = await device(browser, { width: 1280, height: 800 })
    const { page } = d
    const t = till(page)
    await page.goto(server.url + '/pos.html')
    await t.button('Sini Mart Riana Green').click()
    await t.signIn('1111')
    await t.scan(CODES.cola)
    await t.scan(CODES.rice)
    const lines = page.locator('.ticket .tline')
    await lines.nth(1).waitFor()
    // a plain tap opens the line
    await lines.nth(0).click()
    await page.locator('.modal').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.modal').waitFor({ state: 'detached' })
    const slid = (k) => lines.nth(k).evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41)
    // a finger slides the first line to the left
    const slide = async (k, by) => {
      const box = await lines.nth(k).boundingBox()
      const y = box.y + box.height / 2,
        x = box.x + box.width / 2
      await lines.nth(k).dispatchEvent('pointerdown', { clientX: x, clientY: y, bubbles: true })
      for (let dx = 0; Math.abs(dx) <= Math.abs(by); dx += by / 6)
        await lines.nth(k).dispatchEvent('pointermove', { clientX: x + dx, clientY: y, bubbles: true })
      await lines.nth(k).dispatchEvent('pointerup', { clientX: x + by, clientY: y, bubbles: true })
      await page.waitForTimeout(250)
    }
    // (a finger: no click follows a slide. A mouse: the browser clicks at the end of the same press.)
    await slide(0, -90)
    assert.equal(await slid(0), -100, 'the line stays open, showing REMOVE')
    assert.equal(await slid(1), 0)
    // the next tap on a line closes the open one instead of opening the line
    await lines.nth(1).click()
    await page.waitForTimeout(250)
    assert.equal(await slid(0), 0, 'a tap closed it')
    assert.equal(await page.locator('.modal').count(), 0, 'no line was opened by that tap')
    // a short slide falls back, and the next tap opens the line as usual
    await slide(0, -30)
    assert.equal(await slid(0), 0)
    await lines.nth(0).click()
    await page.locator('.modal').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.modal').waitFor({ state: 'detached' })
    // with a mouse: the click that ends the slide does not open the line
    {
      const box = await lines.nth(0).boundingBox()
      const y = box.y + box.height / 2,
        x = box.x + box.width / 2
      await page.mouse.move(x, y)
      await page.mouse.down()
      for (let dx = 15; dx <= 90; dx += 15) await page.mouse.move(x - dx, y)
      await page.mouse.up()
      await page.waitForTimeout(250)
      assert.equal(await slid(0), -100)
      assert.equal(await page.locator('.modal').count(), 0, 'the end of the slide opened nothing')
      await lines.nth(1).click() // closes it
      await page.waitForTimeout(250)
    }
    // slid open again, Remove takes that line off the ticket and only that one
    await slide(0, -90)
    await page.locator('.ticket .tline-wrap').nth(0).locator('.tline-del').click({ force: true })
    await page.waitForTimeout(200)
    assert.equal(await lines.count(), 1)
    assert.match(await lines.nth(0).innerText(), /RICE|BERAS/i)
    assert.equal(await slid(0), 0)
    // and the next tap on a line opens it (it used to do nothing)
    await lines.nth(0).click()
    await page.locator('.modal').waitFor({ timeout: 3000 })
    assert.deepEqual(d.errors, [])
    await d.context.close()
  },
)
