// Back Office → Sales by item: the search box narrows the list, the totals and the export to what was typed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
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

for (const [name, size] of [
  ['computer', { width: 1280, height: 800 }],
  ['phone', { width: 360, height: 740 }],
]) {
  test(`sales by item can be searched (${name})`, { timeout: 120000 }, async () => {
    const d = await device(browser, size)
    const { page, context } = d
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => {
      location.hash = 'salesbyitem'
    })
    await page.locator('.tbl tbody tr').first().waitFor()
    const rows = page.locator('.tbl tbody tr')
    const qtyKpi = async () =>
      Number(await page.locator('.kpi').filter({ hasText: 'Items sold' }).locator('.v').innerText())
    const all = await rows.count(),
      allQty = await qtyKpi()
    // one item's name, its words typed backwards and in small letters
    const first = (await rows.first().locator('td').first().innerText()).trim()
    const box = page.getByPlaceholder('Item name')
    await box.fill(first.toLowerCase().split(/\s+/).reverse().join(' '))
    await page.waitForFunction((n) => document.querySelectorAll('.tbl tbody tr').length < n, all) // the list follows the typing a moment later
    const found = await rows.locator('td:first-child').allInnerTexts()
    assert.ok(found.includes(first) && found.length < all, `${found.length} of ${all}`)
    assert.ok((await qtyKpi()) < allQty, 'the total follows the search')
    assert.deepEqual(await problems(page, name), [])
    await box.fill('zzzz')
    await page.getByText('No sales of “zzzz” in this period').waitFor()
    await box.fill('')
    await page.waitForFunction((n) => document.querySelectorAll('.tbl tbody tr').length === n, all)
    assert.equal(await rows.count(), all)
    assert.deepEqual(d.errors, [])
    await context.close()
  })
}
