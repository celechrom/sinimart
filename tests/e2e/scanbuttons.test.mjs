// The camera button beside the boxes to scan into, on a phone, in English and in Malay; and photos from the gallery.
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
async function till(setUp, arg) {
  const d = await device(browser, { width: 390, height: 780 })
  if (setUp) await d.context.addInitScript(setUp, arg)
  const { page } = d
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.locator('.topbar .iconbtn').first().waitFor()
  const open = async (id) => {
    await page.locator('.topbar .iconbtn').first().click()
    await page.locator(`[data-page="${id}"]`).first().click()
  }
  return { ...d, open }
}

for (const lang of ['en', 'ms'])
  test(`a phone has the camera button beside the boxes to scan into (${lang})`, { timeout: 120000 }, async () => {
    const { page, context, errors, open } = await till((l) => localStorage.setItem('sinimart-lang', l), lang)
    for (const id of ['pricecheck', 'labels']) {
      await open(id)
      const b = page.locator('[data-scan]')
      await b.first().waitFor()
      assert.equal(await b.count(), 1, id)
      const box = await b.boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= 390, `${id}: inside the screen`)
    }
    assert.deepEqual(errors, [])
    await context.close()
  })

// An Android app from before 25 Dec 2026 loses the photos when several can be picked: there one is picked at a time.
for (const [name, app, many] of [
  ['a browser', null, true],
  ['the older Android app', {}, false],
  ['the newer Android app', { manyPhotos: true }, true],
])
  test(`invoice photos from the gallery in ${name}`, { timeout: 120000 }, async () => {
    const { page, context, open } = await till((a) => {
      if (a) window.SiniMartNative = a.manyPhotos ? { manyPhotos: () => true } : {}
    }, app)
    await open('receive')
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('button', { name: 'FROM GALLERY' }).click(),
    ])
    assert.equal(chooser.isMultiple(), many)
    await context.close()
  })
