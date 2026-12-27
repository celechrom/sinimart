// The buttons that came with the calmer look (25 Dec 2026): plus and minus on a ticket line and when counting the drawer.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, patchDb, readDb } from './helpers.mjs'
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

async function till(pin, setUp) {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  if (setUp) {
    await patchDb(page, setUp)
    await page.reload()
  }
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type(pin)
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
    await button('Menu', { exact: true }).waitFor()
  }
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  const total = async () => (await page.locator('.tsum.total .tnum').first().innerText()).trim()
  return { ...d, button, scan, total }
}

test(
  'plus and minus change the quantity; minus on the last one takes the item off, and it is written down',
  { timeout: 120000 },
  async () => {
    const { page, context, errors, button, scan, total } = await till('2222')
    await scan('9556001000028') // cola, RM 2.50
    await button('One more COLA CAN 320ML').click()
    await button('One more COLA CAN 320ML').click()
    assert.equal(await total(), 'RM 7.50')
    assert.equal(await page.locator('.modal').count(), 0, 'the line does not open')
    await button('One less COLA CAN 320ML').click()
    assert.equal(await total(), 'RM 5.00')
    // a scan straight after a tap on plus adds one, not two
    await scan('9556001000028')
    assert.equal(await total(), 'RM 7.50')
    for (let i = 0; i < 3; i++) await button('One less COLA CAN 320ML').click()
    await page.getByText('Tap items or scan a barcode to add them').waitFor()
    const log = await readDb(page, 'db.auditLog.map((x) => x.type)')
    assert.equal(log.filter((x) => x === 'void_qty').length, 3)
    assert.equal(log.filter((x) => x === 'void_item').length, 1)
    assert.deepEqual(errors, [])
    await context.close()
  },
)

test(
  'minus cannot take a saved item off without the right to; a shop that blocks selling below zero blocks plus too',
  { timeout: 120000 },
  async () => {
    const { page, context, button, scan, total } = await till(
      '1111',
      `const r = db.roles.find((x) => x.id === 'r_cashier'); r.posPerms.voidSaved = false; db.settings.negStockMode = 'block'; const c = db.items.find((x) => x.barcode === '9556001000028'); for (const k of Object.keys(c.stockBy)) c.stockBy[k] = 2`,
    )
    await scan('9556001000028')
    await button('One more COLA CAN 320ML').click()
    assert.equal(await total(), 'RM 5.00')
    await button('One more COLA CAN 320ML').click()
    await page.getByText(/out of stock at this shop/).waitFor()
    assert.equal(await total(), 'RM 5.00')
    await button('SAVE', { exact: true }).click()
    await page.locator('.modal input').first().fill('TABLE 9')
    await page.locator('.modal .btn.primary').click()
    await button(/^OPEN TICKETS/).click()
    await page.locator('.modal .list-item').filter({ hasText: 'TABLE 9' }).click()
    await button('One less COLA CAN 320ML').click()
    await page.getByText(/a manager must remove it/).waitFor()
    assert.equal(await total(), 'RM 5.00')
    await context.close()
  },
)

test('the drawer is counted with plus and minus or by typing', { timeout: 120000 }, async () => {
  const { page, context, errors, button } = await till('1234')
  await button('Menu', { exact: true }).click()
  await page.locator('.drawer [data-page="shift"]').click()
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
  }
  await button(/^CLOSE SHIFT/).click()
  assert.equal(await page.getByText('Difference:').count(), 0, 'nothing is called short before counting')
  await button('One more RM50').click()
  await button('One more RM50').click()
  await button('One less RM50').click()
  await page.getByLabel('Number of RM10').last().fill('4')
  await page.getByText('Difference:').waitFor()
  assert.match(await page.locator('.modal').innerText(), /-RM 10\.00/)
  assert.deepEqual(errors, [])
  await context.close()
})
