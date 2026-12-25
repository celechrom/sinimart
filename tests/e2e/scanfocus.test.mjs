// An item tapped on the screen keeps the focus on its tile. A barcode scanner ends every scan with Enter,
// and Enter on a focused button presses it: each scan must not add the tapped item again.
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

test('scanning after tapping an item adds only the scanned item', { timeout: 90000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1111')
  await page.getByRole('button', { name: 'Menu', exact: true }).waitFor()

  const lines = async () =>
    (await page.locator('.ticket .tline .nm').allInnerTexts()).map((t) =>
      t
        .replace(/\s+/g, ' ')
        .replace(/ RM [\d.]+ each/, '')
        .trim(),
    )
  // tap a different item with the finger / mouse (its tile now has the focus)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByPlaceholder(/Search name, SKU/).fill('Cola Can')
  const tile = page.locator('.tile', { hasText: 'Cola Can' }).first()
  const tapped = 'Cola Can'
  await tile.click()
  await page.waitForFunction(() => document.querySelectorAll('.ticket .tline').length === 1)
  assert.match((await lines())[0], /x 1$/)

  // the scanner: the whole code in a few milliseconds, then Enter. Three scans of the same item.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.type('9556001000059', { delay: 0 })
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
  }
  await page.waitForFunction(() => /chocolate malt/i.test(document.querySelector('.ticket')?.innerText || ''))
  const got = await lines()
  assert.equal(got.length, 2, `two lines on the ticket: ${got.join(' | ')}`)
  const tappedLine = got.find((l) => l.toLowerCase().startsWith(tapped.toLowerCase().slice(0, 12)))
  const scannedLine = got.find((l) => /chocolate malt/i.test(l))
  assert.match(tappedLine, /x 1$/, `the tapped item stays at 1 (${got.join(' | ')})`)
  assert.match(scannedLine, /x 3$/, `the scanned item is 3 (${got.join(' | ')})`)

  // Enter by hand on a focused tile still works as a keyboard press (nothing scanned in between)
  await tile.focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(
    (t) =>
      [...document.querySelectorAll('.ticket .tline .nm')].some(
        (n) => n.innerText.toLowerCase().startsWith(t) && /x 2\s+RM [\d.]+ each$/.test(n.innerText.trim()),
      ),
    tapped.toLowerCase().slice(0, 12),
  )
  assert.deepEqual(errors, [])
  await context.close()
})
