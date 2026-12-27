// Amounts are typed as in a bank app (5 0 0 0 is RM 50.00), the line a scan changed is marked and in sight,
// and dark mode reaches what the browser draws itself.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, readDb } from './helpers.mjs'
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

async function till(size) {
  const d = await device(browser, size)
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
  }
  const go = async (id) => {
    await button('Menu', { exact: true }).click()
    await page.locator(`.drawer [data-page="${id}"]`).click()
  }
  return { ...d, button, scan, go }
}

test('starting cash and cash received fill in from the sen', { timeout: 90000 }, async () => {
  const { page, context, errors, button, scan, go } = await till({ width: 1280, height: 800 })
  if (!(await button('OPEN SHIFT').count())) await go('shift')
  const start = page.getByLabel(/starting cash/i)
  await start.click()
  await page.keyboard.press('Control+A')
  await page.keyboard.type('10000')
  assert.equal(await start.inputValue(), '100.00')
  await button('OPEN SHIFT').click()
  await page.waitForTimeout(300)
  const shift = await readDb(page, 'db.shifts.find((x) => !x.closedAt)')
  assert.equal(shift.startCash ?? shift.start ?? shift.float, 100)
  await go('pos').catch(() => {})
  await scan('9556001000059')
  await page.locator('.charge').click()
  const box = page.locator('#pay-cash')
  await box.click()
  const seen = []
  for (const k of '5000') {
    await page.keyboard.press(k)
    seen.push(await box.inputValue())
  }
  assert.deepEqual(seen, ['0.05', '0.50', '5.00', '50.00'])
  await page
    .locator('.pay-other')
    .getByText(/^Change RM/)
    .waitFor()
  // a tap in the middle of the amount does not put digits there
  await box.evaluate((e) => e.setSelectionRange(1, 1))
  await page.waitForTimeout(50)
  await page.keyboard.press('Backspace')
  assert.equal(await box.inputValue(), '5.00')
  // with a point it is typed as before
  await page.keyboard.press('Control+A')
  await page.keyboard.type('60.')
  await page
    .locator('.pay-other')
    .getByText(/^Change RM/)
    .waitFor()
  await page.keyboard.press('Enter')
  await page.getByText('Sale complete').waitFor()
  const sale = await readDb(page, 'db.receipts.at(-1)')
  assert.ok(sale)
  assert.deepEqual(errors, [])
  await context.close()
})

test('the line a scan changed is marked and stays in sight on a long ticket', { timeout: 90000 }, async () => {
  const { page, context, button, scan, go } = await till({ width: 1280, height: 640 })
  if (await button('OPEN SHIFT').count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
    await go('pos').catch(() => {})
  }
  const codes = await readDb(
    page,
    'db.items.filter((i) => i.barcode && i.price > 0 && !i.parentId && !i.minAge).slice(0, 9).map((i) => i.barcode)',
  )
  for (const c of codes) await scan(c)
  const inSight = () =>
    page.locator('.tline.now').evaluate((e) => {
      const r = e.getBoundingClientRect()
      return r.top >= 50 && r.bottom <= document.querySelector('.charge').getBoundingClientRect().top + 1
    })
  assert.equal(await page.locator('.tline.now').count(), 1)
  assert.ok(await inSight(), 'the last item')
  await scan(codes[0])
  assert.equal(
    await page.locator('.tline-wrap').first().locator('.tline.now').count(),
    1,
    'scanned again: the first line',
  )
  assert.ok(await inSight(), 'and the list goes up to it')
  await context.close()
})

test(
  'Back Office: a cost keeps its four decimals; dark mode reaches drop-downs and the strip round the page',
  { timeout: 90000 },
  async () => {
    const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => (location.hash = 'items'))
    const row = page.locator('.bo-main tbody tr').filter({ hasText: 'COLA CAN 320ML' }).first()
    const open = () => row.click()
    const cost = page.locator('.modal').getByLabel('Cost', { exact: true })
    const save = async () => {
      await page.locator('.modal .btn.primary').last().click()
      await page.waitForTimeout(400)
    }
    await open()
    await cost.fill('0.0975')
    await save()
    await open()
    assert.equal(await cost.inputValue(), '0.0975')
    await page.locator('.modal').getByLabel('Price (RM)').fill('2.70')
    await save()
    assert.equal(await readDb(page, "db.items.find((i) => i.name === 'COLA CAN 320ML').cost"), 0.0975)
    const look = () =>
      page.evaluate(() => [
        getComputedStyle(document.documentElement).colorScheme,
        document.querySelector('meta[name="theme-color"]').content,
      ])
    assert.deepEqual(await look(), ['light', '#f2f2f7'])
    await page.evaluate(() => (location.hash = 'settings'))
    await page.getByLabel('Dark mode').evaluate((e) => e.click())
    await page.waitForTimeout(300)
    assert.deepEqual(await look(), ['dark', '#000000'])
    assert.deepEqual(errors, [])
    await context.close()
  },
)
