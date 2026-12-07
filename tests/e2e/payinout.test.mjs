// Pay in and Pay out on the till's Shift screen open the cash drawer once they are saved (not before:
// the cash is only touched when the amount and the reason are written down).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

test('the drawer opens when a pay in or pay out is saved', { timeout: 120000 }, async () => {
  const { page, context } = await device(browser, { width: 1280, height: 800 })
  // a stand-in for the Android app's printer and drawer: it counts the times the drawer is told to open
  await context.addInitScript(() => { window.__kicks = 0; window.SiniMartNative = { openDrawer: () => { window.__kicks++; return 'true' } } })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  // the app is told a moment after the screen changes: wait for it (and give a drawer that must stay shut time to prove it)
  const kicks = async (settle = 400) => { await page.waitForTimeout(settle); return page.evaluate(() => window.__kicks) }
  const kicksReach = async (n) => { await page.waitForFunction((n) => window.__kicks >= n, n); return page.evaluate(() => window.__kicks) }

  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('50'); await button('OPEN SHIFT').click() }
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Shift' }).click()
  // no shift is open yet on a new till: open one (starting cash 50)
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('50'); await button('OPEN SHIFT').click() }
  await button('Pay in', { exact: true }).waitFor()
  const opened = await kicks()

  // pressing Pay in only asks for the amount: the drawer stays shut
  await button('Pay in', { exact: true }).click()
  assert.equal(await kicks(), opened, 'the drawer does not open just because Pay in was pressed')
  await dialog().getByLabel('Amount').fill('20')
  await dialog().getByRole('button', { name: 'SAVE' }).click()
  await page.getByText('Pay in RM 20.00 saved').waitFor()
  assert.equal(await kicksReach(opened + 1), opened + 1, 'the drawer opens when the pay in is saved')

  // a pay out needs a reason; with it and the confirmation the drawer opens
  await button('Pay out', { exact: true }).click()
  await dialog().getByLabel('Amount').fill('5')
  assert.equal(await dialog().getByRole('button', { name: 'SAVE' }).isDisabled(), true, 'no reason yet: SAVE is off')
  assert.equal(await kicks(), opened + 1, 'a pay out without a reason does not open the drawer')
  await dialog().getByLabel('Comment').fill('Tea for the staff')
  await dialog().getByRole('button', { name: 'SAVE' }).click()
  await button('YES, PAY OUT').click()
  await page.getByText('Pay out RM 5.00 saved').waitFor()
  assert.equal(await kicksReach(opened + 2), opened + 2, 'the drawer opens when the pay out is saved')

  // changing your mind at the confirmation leaves the drawer shut and nothing saved
  await button('Pay out', { exact: true }).click()
  await dialog().getByLabel('Amount').fill('3')
  await dialog().getByLabel('Comment').fill('Cancelled one')
  await dialog().getByRole('button', { name: 'SAVE' }).click()
  await page.locator('.modal').last().getByRole('button', { name: /cancel|no|keep/i }).first().click()
  assert.equal(await kicks(), opened + 2, 'a cancelled pay out does not open the drawer')
  await context.close()
})
