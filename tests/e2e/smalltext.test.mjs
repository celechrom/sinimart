// Nothing on a screen is written smaller than 13 px as it is drawn (charts included: a picture that shrinks to fit a
// phone shrinks its words too). Paper (receipts, documents, labels) has its own sizes.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, officePages } from './helpers.mjs'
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

const small = (page) =>
  page.evaluate(() => {
    const out = new Set()
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) {
      const e = walk.currentNode.parentElement
      const words = walk.currentNode.textContent.trim()
      if (!words || !e.checkVisibility({ visibilityProperty: true })) continue
      if (e.closest('.receipt-paper, .doc-paper, .lb, .poster, script, style, .sr-only')) continue
      const svg = e.closest('svg')
      const scale = svg?.viewBox.baseVal?.width ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1
      const px = parseFloat(getComputedStyle(e).fontSize) * scale
      if (px < 12.9) out.add(`${px.toFixed(1)}px "${words.slice(0, 30)}"`)
    }
    return [...out]
  })

for (const [width, height] of [
  [1280, 800],
  [360, 740],
])
  test(`no text under 13 px, ${width} wide`, { timeout: 180000 }, async () => {
    const { page, context, errors } = await device(browser, { width, height })
    const found = []
    const look = async (where) => found.push(...(await small(page)).map((x) => `${where}: ${x}`))
    await page.goto(server.url + '/pos.html')
    await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
    await page.waitForSelector('.login')
    await look('sign in')
    await page.keyboard.type('1234')
    const menu = page.getByRole('button', { name: 'Menu', exact: true })
    await menu.waitFor()
    for (const id of ['pos', 'receipts', 'items', 'receive', 'transfers', 'pricecheck', 'labels', 'shift']) {
      await menu.click()
      await look('menu')
      await page.locator(`.drawer [data-page="${id}"]`).click()
      await page.waitForTimeout(250)
      await look(id)
    }
    await page.goto(server.url + '/backoffice.html')
    await page.waitForTimeout(400)
    if (await page.locator('.login').count()) await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    for (const id of await officePages(page)) {
      await page.evaluate((h) => (location.hash = h), id)
      await page.waitForTimeout(200)
      await look('office ' + id)
    }
    assert.deepEqual([...new Set(found)], [])
    assert.deepEqual(errors, [])
    await context.close()
  })
