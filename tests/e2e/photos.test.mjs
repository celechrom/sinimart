// Item photos on phones. iPhones before iOS 17 refuse the rotation option of createImageBitmap, which made every photo fail with
// "Could not read that photo". The photo must open without it, and still be the right way up.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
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

const SIDEWAYS = fileURLToPath(new URL('./sideways-photo.jpg', import.meta.url)) // stored lying down: left red, right blue; turned the right way up it is red on top, blue below

for (const [name, oldPhone] of [
  ['this browser', false],
  ['an iPhone that refuses the rotation option', true],
]) {
  test(`a photo can be added to an item on ${name}`, { timeout: 90000 }, async () => {
    const d = await device(browser, { width: 390, height: 844 })
    const { page, context } = d
    if (oldPhone)
      await context.addInitScript(() => {
        const real = window.createImageBitmap
        window.createImageBitmap = (src, opts) =>
          opts && typeof opts === 'object' && 'imageOrientation' in opts && opts.imageOrientation === 'from-image'
            ? Promise.reject(
                new TypeError(
                  "Failed to execute 'createImageBitmap': The provided value 'from-image' is not a valid enum value of type ImageOrientation.",
                ),
              )
            : real.call(window, src, opts)
      })
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => {
      location.hash = 'items'
    })
    await button('ADD ITEM').click()
    const modal = page.locator('.modal').last()
    await modal.locator('input[type=file]').setInputFiles(SIDEWAYS)
    const pic = modal.locator('.ie-photo img')
    await pic.waitFor()
    assert.equal(await page.getByText('Could not read that photo').count(), 0)
    // the picture the item keeps: red on top, blue at the bottom
    const colours = await pic.evaluate(async (img) => {
      const i = new Image()
      i.src = img.src
      await i.decode()
      const c = document.createElement('canvas')
      c.width = i.naturalWidth
      c.height = i.naturalHeight
      const g = c.getContext('2d')
      g.drawImage(i, 0, 0)
      const at = (fx, fy) =>
        [...g.getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data].slice(0, 3)
      return { top: at(0.5, 0.2), bottom: at(0.5, 0.8), left: at(0.2, 0.5), right: at(0.8, 0.5) }
    })
    assert.ok(colours.top[0] > 150 && colours.top[2] < 100, `top is red, got ${colours.top}`)
    assert.ok(colours.bottom[2] > 150 && colours.bottom[0] < 100, `bottom is blue, got ${colours.bottom}`)
    assert.deepEqual(d.errors, [])
    await context.close()
  })
}
