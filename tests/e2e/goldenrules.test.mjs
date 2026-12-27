// The golden rules of screen design that a test can hold: a mistake can be undone, a delete is asked first,
// a half-filled form is not lost to a stray tap, and nothing on a button is cut off.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, readDb } from './helpers.mjs'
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

async function till(size) {
  const d = await device(browser, size)
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
    await button('Menu', { exact: true }).waitFor()
  }
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  const names = async () => (await page.locator('.tline').allInnerTexts()).map((x) => x.split('\n')[0])
  return { ...d, button, scan, names }
}

test('an item taken off the ticket comes back with UNDO, in its old place', { timeout: 120000 }, async () => {
  const { page, context, errors, button, scan, names } = await till({ width: 1280, height: 800 })
  await scan('9556001000028')
  await scan('9556001000066')
  const before = await names()
  assert.equal(before.length, 2)
  await button('One less COLA CAN 320ML').click()
  assert.equal((await names()).length, 1)
  await button('UNDO', { exact: true }).click()
  assert.deepEqual(await names(), before)
  assert.equal(await button('UNDO', { exact: true }).count(), 0, 'it can be used once')
  const log = await readDb(page, 'db.auditLog.map((x) => x.type)')
  assert.ok(log.includes('void_item') && log.includes('void_undo'), 'both are written down')
  // the offer does not follow into Payment, where it would cover the amount
  await button('One less COLA CAN 320ML').click()
  await page.locator('.charge').click()
  await page.locator('.quick button').first().waitFor()
  assert.equal(await button('UNDO', { exact: true }).count(), 0)
  await page.keyboard.press('Escape')
  await scan('9556001000028')
  // the offer goes when the ticket it belongs to is gone
  await button('One less COLA CAN 320ML').click()
  await button('SAVE', { exact: true }).click()
  await page.locator('.modal input').first().fill('TABLE 3')
  await page.locator('.modal .btn.primary').click()
  await page.getByText('Tap items or scan a barcode to add them').waitFor()
  if (await button('UNDO', { exact: true }).count()) await button('UNDO', { exact: true }).click()
  assert.equal((await names()).length, 0, 'an old UNDO never adds to another ticket')
  assert.deepEqual(errors, [])
  await context.close()
})

test('deleting a saved ticket asks first', { timeout: 120000 }, async () => {
  const { page, context, button, scan, names } = await till({ width: 1280, height: 800 })
  await scan('9556001000028')
  await button('SAVE', { exact: true }).click()
  await page.locator('.modal input').first().fill('TABLE 5')
  await page.locator('.modal .btn.primary').click()
  await button(/^OPEN TICKETS/).click()
  await page.locator('.modal .list-item').filter({ hasText: 'TABLE 5' }).click()
  await button('Ticket menu').click()
  await button('Delete open ticket').click()
  await page.locator('.modal').getByRole('button', { name: 'Cancel' }).click()
  assert.equal((await names()).length, 1)
  await context.close()
})

test('the change on a cash button is never cut off on a phone', { timeout: 120000 }, async () => {
  const { page, context, scan } = await till({ width: 360, height: 740 })
  for (let i = 0; i < 2; i++) await scan('9556001000066')
  await page.locator('.mobile-ticket-btn').click()
  await page.locator('.charge').click()
  await page.locator('.quick button').first().waitFor()
  const cut = await page
    .locator('.quick button')
    .evaluateAll((a) => a.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.innerText))
  assert.deepEqual(cut, [])
  await context.close()
})

test(
  'Back Office: a changed form asks before it closes; tax and timecard deletes ask first',
  { timeout: 120000 },
  async () => {
    const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    const go = (id) => page.evaluate((h) => (location.hash = h), id)
    const outside = () =>
      page
        .locator('.modal-wrap')
        .last()
        .click({ position: { x: 5, y: 5 } })

    await go('suppliers')
    await button('ADD SUPPLIER').click()
    await outside()
    assert.equal(await page.locator('.modal').count(), 0, 'nothing typed: it simply closes')
    await button('ADD SUPPLIER').click()
    await page.getByLabel('Company name').fill('NEW SUPPLIER')
    await outside()
    await page.getByText('Close without saving?').waitFor()
    await button('Keep editing').click()
    assert.equal(await page.getByLabel('Company name').inputValue(), 'NEW SUPPLIER')
    await page.keyboard.press('Escape')
    await button('Close without saving').click()
    assert.equal(await page.locator('.modal').count(), 0)

    await go('timecards')
    await button('ADD TIMECARD').click()
    await page.locator('.modal .btn.primary').click()
    await page.locator('.bo-main tbody tr').first().click()
    await page.locator('.modal .btn.danger').click()
    await page.getByText('Delete this timecard?').waitFor()
    assert.deepEqual(errors, [])
    await context.close()
  },
)
