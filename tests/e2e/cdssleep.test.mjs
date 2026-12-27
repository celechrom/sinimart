// The customer screen: after a quiet spell the welcome goes full screen orange with the mascot above it;
// an item on the till (or a touch) brings the normal display back.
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

test('the customer screen sleeps full screen when quiet and wakes on an item', { timeout: 60000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const cds = await context.newPage()
  await cds.addInitScript(() => {
    window.__cdsSleepMs = 2000
  })
  await cds.goto(server.url + '/cds.html')
  await cds.locator('.cds-side').waitFor()
  assert.equal(await cds.locator('.cds-sleep').count(), 0, 'it starts as the normal welcome display')

  await cds.locator('.cds-sleep').waitFor({ timeout: 8000 })
  assert.equal(await cds.locator('.cds-side').count(), 0, 'full screen: no side panel')
  const box = await cds.locator('.cds-sleep').boundingBox()
  assert.ok(box.width >= 1270 && box.height >= 790, 'covers the whole screen')
  assert.match(await cds.locator('.cds-sleep').evaluate((e) => getComputedStyle(e).backgroundColor), /^rgb\(/)
  assert.ok(await cds.locator('.cds-sleep .cds-mascot').isVisible(), 'the mascot is above the welcome')
  assert.ok((await cds.locator('.cds-sleep .cds-hello').innerText()).length > 2, 'with a welcome')

  // an item on the till wakes it and shows the ticket
  await page.bringToFront()
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor()
  if (await page.getByRole('button', { name: 'OPEN SHIFT' }).count()) {
    await page.getByLabel(/starting cash/i).fill('0.00')
    await page.getByRole('button', { name: 'OPEN SHIFT' }).click()
  }
  await page.keyboard.type('9556001000028')
  await page.keyboard.press('Enter')
  await cds.locator('.cds-lines').waitFor({ timeout: 8000 })
  assert.equal(await cds.locator('.cds-sleep').count(), 0, 'the ticket is shown, not the sleep screen')
  // and a ticket with items is never covered, however long it sits
  await cds.waitForTimeout(3500)
  assert.equal(await cds.locator('.cds-sleep').count(), 0)
  assert.deepEqual(d.errors, [])
  await context.close()
})
