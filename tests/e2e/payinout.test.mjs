// Pay in and Pay out on the till's Shift screen ask for a PIN, and only then open the cash drawer,
// before the amount is typed (the cash is moved while it is written down).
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

test(
  'Pay in and Pay out ask for a PIN, then open the drawer before the amount is typed',
  { timeout: 120000 },
  async () => {
    const { page, context } = await device(browser, { width: 1280, height: 800 })
    // a stand-in for the Android app's printer and drawer: it counts the times the drawer is told to open
    await context.addInitScript(() => {
      window.__kicks = 0
      window.SiniMartNative = {
        openDrawer: () => {
          window.__kicks++
          return 'true'
        },
      }
    })
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    const dialog = () => page.locator('.modal').last()
    // the app is told a moment after the screen changes: wait for it (and give a drawer that must stay shut time to prove it)
    const kicks = async (settle = 400) => {
      await page.waitForTimeout(settle)
      return page.evaluate(() => window.__kicks)
    }
    const kicksReach = async (n) => {
      await page.waitForFunction((n) => window.__kicks >= n, n)
      return page.evaluate(() => window.__kicks)
    }

    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1111')
    await button('Menu', { exact: true }).waitFor()
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('50.00')
      await button('OPEN SHIFT').click()
    }
    await button('Menu', { exact: true }).click()
    await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
    // no shift is open yet on a new till: open one (starting cash 50)
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('50.00')
      await button('OPEN SHIFT').click()
    }
    await button('Pay in', { exact: true }).waitFor()
    const opened = await kicks()

    // pressing Pay in asks for a PIN first; a wrong PIN or cancelling keeps the drawer shut and the amount box closed
    await button('Pay in', { exact: true }).click()
    await page.getByText('Enter your PIN to open the cash drawer').waitFor()
    assert.equal(await kicks(), opened, 'no PIN yet: the drawer stays shut')
    await page.keyboard.type('9999')
    assert.equal(await kicks(), opened, 'a wrong PIN does not open the drawer')
    await page.getByRole('button', { name: 'Cancel' }).click()
    assert.equal(await page.getByLabel('Amount').count(), 0, 'cancelled: no amount box')
    assert.equal(await kicks(), opened, 'cancelled: the drawer stays shut')

    // the right PIN opens the drawer at once, then the amount is typed and saved (no second kick on save)
    await button('Pay in', { exact: true }).click()
    await page.keyboard.type('1111')
    assert.equal(await kicksReach(opened + 1), opened + 1, 'the drawer opens as soon as the PIN is right')
    await dialog().getByLabel('Amount').fill('20.00')
    await dialog().getByRole('button', { name: 'SAVE' }).click()
    await page.getByText('Pay in RM 20.00 saved').waitFor()
    assert.equal(await kicks(), opened + 1, 'saving does not open the drawer again')

    // a pay out: PIN, drawer, then a reason is needed and the confirmation
    await button('Pay out', { exact: true }).click()
    await page.keyboard.type('1111')
    assert.equal(await kicksReach(opened + 2), opened + 2, 'the drawer opens for the pay out after the PIN')
    await dialog().getByLabel('Amount').fill('5.00')
    assert.equal(await dialog().getByRole('button', { name: 'SAVE' }).isDisabled(), true, 'no reason yet: SAVE is off')
    await dialog().getByLabel('Comment').fill('Tea for the staff')
    await dialog().getByRole('button', { name: 'SAVE' }).click()
    await button('YES, PAY OUT').click()
    await page.getByText('Pay out RM 5.00 saved').waitFor()
    assert.equal(await kicks(), opened + 2, 'saving the pay out does not open the drawer again')

    await context.close()
  },
)
