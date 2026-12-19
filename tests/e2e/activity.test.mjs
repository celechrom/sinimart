// The owner changes an item and reads it back in Back Office → Reports → Activity log.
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

test('a change and a sign-in show up in the activity log', { timeout: 120000 }, async () => {
  const { page, errors } = await device(browser, { width: 1280, height: 800 })
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.goto(server.url + '/backoffice.html#categories')
  await page
    .getByRole('button', { name: /add category|new category/i })
    .first()
    .click()
  await page.locator('.modal input').first().fill('Zebra Snacks')
  await page.locator('.modal').getByRole('button', { name: /save/i }).click()
  await page.goto(server.url + '/backoffice.html#activity')
  await page.waitForSelector('table.tbl tbody tr')
  const text = await page.locator('table.tbl').innerText()
  assert.match(text, /Category added/i)
  assert.match(text, /ZEBRA SNACKS/)
  assert.match(text, /Signed in/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.screenshot({ path: process.env.SHOT.replace('.png', '-phone.png') })
  }
  const found = await problems(page, 'activity log')
  assert.deepEqual(found, [])
  assert.deepEqual(errors, [])
})
