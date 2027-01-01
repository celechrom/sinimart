// 1 Jan 2027: an iPhone connected to the cloud lost the data kept on it. It looked like a new device, asked for the
// owner's name and a new PIN, and sent what was typed to the cloud: the owner's own name and PIN were replaced in
// every shop. Such a device now only offers to get the shop's data back.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'
import { fakeCloud } from './fakecloud.mjs'
import '../unit/resolve.mjs'
const { hashPin } = await import('../../src/core/pins.js')

let server, browser
before(async () => {
  server = await serve(builds.real)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

for (const app of ['pos', 'backoffice'])
  test(`a connected device that lost its data cannot make a new owner (${app})`, { timeout: 90000 }, async () => {
    const { page, context, errors } = await device(browser, { width: 390, height: 800 })
    const owner = { id: 'e_owner', name: 'The Owner', roleId: 'r_owner', storeIds: [] }
    owner.pinHash = await hashPin('7391', owner.id)
    await context.addInitScript(fakeCloud)
    await context.addInitScript(
      (rows) => localStorage.setItem('test-cloud-docs', JSON.stringify(rows)),
      [{ coll: 'employees', id: owner.id, data: owner, deleted: false }],
    )
    const sent = () => page.evaluate(() => window.__cloud.sent.filter((r) => r.coll !== 'devices').length)
    const button = (n) => page.getByRole('button', { name: n })

    await page.goto(server.url + `/${app}.html`)
    const shop = button('Sini Mart Riana Green')
    const card = page.getByText("This device lost the shop's data")
    await shop.or(card).first().waitFor()
    if (await shop.count()) await shop.click()
    await card.waitFor()
    assert.equal(await page.getByLabel('Your name').count(), 0, 'no owner set-up')
    assert.equal(await sent(), 0)
    assert.deepEqual(await problems(page, 'lost data'), [])

    // opened again: still not taken for a new device
    await page.reload()
    await card.waitFor()
    await button('GET THE DATA BACK').click()
    const win = page.locator('.modal').last()
    assert.equal(await win.getByLabel('Email').inputValue(), 'owner@sinimart.test')
    await win.getByLabel('Password').first().fill('owner-pass-1')
    await win.getByRole('button', { name: /^sign in$/i }).click()
    await win.getByRole('button', { name: 'DOWNLOAD & CONNECT' }).click()
    await page.locator('.modal').last().locator('.modal-foot .btn').last().click()
    await page.getByText('This device is now synced').waitFor()
    await card.waitFor({ state: 'detached' })

    // the owner's own PIN works, and nothing was written over the owner
    await page.keyboard.type('7391')
    await page.locator('.login').waitFor({ state: 'detached' })
    await page.waitForTimeout(500)
    assert.equal(await page.evaluate(() => window.__cloud.sent.filter((r) => r.coll === 'employees').length), 0)
    // and it stays after opening the app again
    await page.reload()
    await page.waitForTimeout(1500)
    assert.equal(await card.count(), 0)
    assert.deepEqual(errors, [])
    await context.close()
  })
