// The owner collects the cash after every shift, so the next shift starts at the usual float (RM 50) or 0 without a manager.
// Any other starting cash must still match what the last shift counted, or a manager approves it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, readDb, patchDb } from './helpers.mjs'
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
  'a cashier opens the shift at the usual float after a shift that counted RM 426, without a manager',
  { timeout: 180000 },
  async () => {
    const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    const dialog = () => page.locator('.modal').last()
    const menu = async (view) => {
      await button('Menu', { exact: true }).click()
      await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
    }

    // the first shift here counted RM 426 (the whole drawer); the owner then took the takings
    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1111')
    await button('Menu', { exact: true }).waitFor()
    await patchDb(
      page,
      `db.shifts = db.shifts.filter((x) => x.closedAt); db.shifts.push({ id: 'sh_last', storeId: db.stores[0].id, deviceId: null, openedAt: Date.now() - 36e5, openedBy: 'e_cashier', startCash: 50, moves: [], closedAt: Date.now() - 6e5, closedBy: 'e_cashier', actualCash: 426 })`,
    )
    await page.reload()
    await page.waitForSelector('.login, [aria-label="Menu"]')
    if (await page.locator('.login').count()) await page.keyboard.type('1111')
    await button('Menu', { exact: true }).waitFor()
    await menu('Shift')

    // the box already holds the usual float: one press opens the shift, no PIN asked
    const box = page.getByLabel(/starting cash/i)
    assert.equal(await box.inputValue(), '50.00', 'the usual float is already typed')
    await button('OPEN SHIFT').click()
    await page.getByText('Shift opened').waitFor()
    assert.equal(await dialog().count(), 0, 'no manager approval window')
    const opened = await readDb(
      page,
      `({ open: db.shifts.filter((x) => !x.closedAt), audit: (db.audit || db.auditLog || []).filter((a) => a.type === 'float_differs').length })`,
    )
    assert.equal(opened.open.length, 1)
    assert.equal(opened.open[0].startCash, 50)
    assert.equal(opened.audit, 0, 'a normal float is not written to the audit log')
    assert.equal((await button('CLOSE SHIFT').count()) > 0, true)

    // a shift starting at 0 is just as normal: close this one (nothing sold, expected RM 50) and open with 0
    await patchDb(
      page,
      `db.shifts = db.shifts.filter((x) => x.closedAt); db.shifts[db.shifts.length - 1].closedAt = Date.now() - 1000`,
    )
    await page.reload()
    await page.waitForSelector('.login, [aria-label="Menu"]')
    if (await page.locator('.login').count()) await page.keyboard.type('1111')
    await menu('Shift')
    await page.getByLabel(/starting cash/i).fill('0.00')
    await button('OPEN SHIFT').click()
    await page.getByText('Shift opened').waitFor()
    assert.equal(await dialog().count(), 0)

    // any other amount that does not match the last count still needs a manager: RM 120 after RM 426
    await patchDb(
      page,
      `db.shifts = db.shifts.filter((x) => x.closedAt); db.shifts.push({ id: 'sh_last2', storeId: db.stores[0].id, deviceId: null, openedAt: Date.now() - 36e5, openedBy: 'e_cashier', startCash: 50, moves: [], closedAt: Date.now() + 5000, closedBy: 'e_cashier', actualCash: 426 })`,
    )
    await page.reload()
    await page.waitForSelector('.login, [aria-label="Menu"]')
    if (await page.locator('.login').count()) await page.keyboard.type('1111')
    await menu('Shift')
    await page.getByLabel(/starting cash/i).fill('120.00')
    await button('OPEN SHIFT').click()
    await page.getByText(/last shift here was closed with RM 426\.00 counted/).waitFor()
    await page
      .getByRole('button', { name: /cancel/i })
      .last()
      .click()
    assert.equal(await readDb(page, `db.shifts.filter((x) => !x.closedAt).length`), 0, 'declined: no shift opened')
    assert.deepEqual(errors, [])
    await context.close()
  },
)
