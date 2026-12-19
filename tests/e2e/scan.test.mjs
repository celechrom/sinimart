// A barcode scanner types the whole code in a few milliseconds. If the till is busy for a moment in the middle of
// a scan (saving the last sale, taking in a change from another shop), the scan must still count: the code is
// judged by when the keys were pressed, not by when the busy till got round to them.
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

test('a scan survives the till being busy in the middle of it', { timeout: 60000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page } = d
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor()
  // What a till does when a scanner types while it is busy: the keys arrive 8 ms apart, the page is stuck for 400 ms
  // after the sixth, and the rest are handed over together afterwards, each stamped with the time it was pressed.
  const code = '9556001000059'
  await page.evaluate((code) => {
    const t0 = performance.now()
    ;[...code, 'Enter'].forEach((key, i) => {
      if (i === 6) {
        const t = performance.now()
        while (performance.now() - t < 400);
      }
      const ev = new KeyboardEvent('keydown', { key, bubbles: true })
      Object.defineProperty(ev, 'timeStamp', { value: t0 + i * 8 })
      window.dispatchEvent(ev)
    })
  }, code)
  await assert.doesNotReject(
    page
      .locator('.ticket')
      .getByText(/chocolate malt/i)
      .first()
      .waitFor({ timeout: 3000 }),
    'the item reached the ticket',
  )
  assert.equal(await page.getByText(/item not found/i).count(), 0, 'no "item not found" for a good barcode')
  assert.deepEqual(d.errors, [])
})
