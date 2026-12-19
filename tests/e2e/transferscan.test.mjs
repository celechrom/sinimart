// Transfer stock and Request stock: a camera button beside "Add item", the item added last on top, and the same
// barcode entered again adds one more to its line.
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

const MALT = '9556001000059'
for (const name of ['NEW TRANSFER', 'REQUEST STOCK']) {
  test(`${name}: scan button, newest on top, one line per item`, { timeout: 90000 }, async () => {
    const { page, context, errors } = await device(browser, { width: 1366, height: 860 })
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('2222')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => {
      location.hash = 'transfers'
    })
    await page.getByRole('button', { name }).click()
    const dialog = page.locator('.modal').last()
    const box = dialog.getByLabel(/Add item/)
    await box.waitFor()
    assert.equal(await dialog.getByRole('button', { name: 'Scan with the camera' }).count(), 1)
    const qty = dialog.locator('input[type=number]')
    const lines = () =>
      qty.evaluateAll((els) => els.map((e) => [e.getAttribute('aria-label').replace(/^(Ask for|Send) /, ''), e.value]))
    await box.fill(MALT)
    await page.keyboard.press('Enter')
    await qty.first().waitFor()
    const first = (await lines())[0][0]
    await box.fill('ISOTONIC')
    await page.keyboard.press('Enter')
    await qty.nth(1).waitFor()
    assert.match((await lines())[0][0], /ISOTONIC/, 'the newest item is first')
    await box.fill(MALT)
    await page.keyboard.press('Enter')
    const after = await lines()
    assert.equal(after.length, 2, 'still one line per item')
    assert.deepEqual(after[0], [first, '2'])
    assert.deepEqual(errors, [])
    await context.close()
  })
}
