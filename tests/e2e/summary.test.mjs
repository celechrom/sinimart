// Back Office → Sales summary: the cost price card (cost of goods sold) sits between Net sales and Gross profit
// and only shows to staff who may see cost.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, patchDb } from './helpers.mjs'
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

const kpi = async (page, label) =>
  page
    .locator('.kpi')
    .filter({ has: page.locator('.l', { hasText: new RegExp('^' + label + '$') }) })
    .locator('.v')
    .first()
    .innerText()

test(
  'the sales summary shows the cost price, and hides it from staff who cannot see cost',
  { timeout: 120000 },
  async () => {
    const d = await device(browser, { width: 1280, height: 800 })
    const { page, context } = d
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => {
      location.hash = 'dashboard'
    })
    await page.locator('.kpis').waitFor()
    const labels = await page.locator('.kpi .l').allInnerTexts()
    assert.deepEqual(labels, [
      'Gross sales',
      'Returns & refunds',
      'Discounts',
      'Paid by voucher',
      'Net sales',
      'Cost price',
      'Gross profit',
      'Receipts',
    ])
    // net sales − cost price = gross profit, on the screen
    const num = (t) => Number(t.replace(/[^\d.-]/g, ''))
    const net = num(await kpi(page, 'Net sales')),
      cost = num(await kpi(page, 'Cost price')),
      profit = num(await kpi(page, 'Gross profit'))
    assert.ok(cost > 0, 'the demo shop has sold things that cost money')
    assert.equal(Math.round((net - cost) * 100), Math.round(profit * 100))
    // tapping the card draws the cost by day
    await page.locator('.kpi').filter({ hasText: 'Cost price' }).click()
    await page.getByText('Cost price by day').waitFor()
    // a manager who may not see item cost gets neither the cost price nor the profit
    await patchDb(page, `db.roles.find((r) => r.id === 'r_manager').boPerms.viewCost = false`)
    const mgr = await context.newPage()
    mgr.setDefaultTimeout(10000) // a new tab has no signed-in staff member
    await mgr.goto(server.url + '/backoffice.html')
    await mgr.waitForSelector('.login')
    await mgr.keyboard.type('2222')
    await mgr.waitForSelector('.bo-main')
    await mgr.evaluate(() => {
      location.hash = 'dashboard'
    })
    await mgr.locator('.kpis').waitFor()
    assert.deepEqual(await mgr.locator('.kpi .l').allInnerTexts(), [
      'Gross sales',
      'Returns & refunds',
      'Discounts',
      'Paid by voucher',
      'Net sales',
      'Receipts',
    ])
    assert.deepEqual(d.errors, [])
    await context.close()
  },
)

test(
  'sales paid by voucher are on their own line and are not in Net sales, Cost price or Gross profit',
  { timeout: 120000 },
  async () => {
    const d = await device(browser, { width: 1280, height: 800 })
    const { page, context } = d
    await page.goto(server.url + '/backoffice.html')
    // only three sales today: RM 10 cash (cost 6), RM 5 all on a voucher (cost 3), RM 20 a quarter on a voucher (cost 12)
    await patchDb(
      page,
      `const emp = db.employees[0].id
    const mk = (id, net, cost, payments) => ({ id, no: id, type: 'sale', date: Date.now() - 1000, storeId: 'st_1', employeeId: emp, shiftId: null, lines: [{ itemId: null, name: 'X ' + id, qty: 1, price: net, gross: net, net, cost }], subtotal: net, discountTotal: 0, costTotal: cost, taxAdded: 0, taxIncluded: 0, rounding: 0, total: net, payments })
    db.receipts = [mk('v1', 10, 6, [{ type: 'Cash', amount: 10 }]), mk('v2', 5, 3, [{ type: 'Voucher', amount: 5, voucherId: 'gv_1' }]), mk('v3', 20, 12, [{ type: 'Voucher', amount: 5, voucherId: 'gv_2' }, { type: 'Card', amount: 15 }])]`,
    )
    await page.reload()
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.waitForSelector('.bo-main')
    await page.evaluate(() => {
      location.hash = 'dashboard'
    })
    await page.locator('.kpis').waitFor()
    const num = (t) => Number(t.replace(/[^\d.-]/g, ''))
    const v = async (l) => num(await kpi(page, l))
    assert.equal(await v('Gross sales'), 35)
    assert.equal(await v('Paid by voucher'), 10)
    assert.equal(await v('Net sales'), 25)
    assert.equal(await v('Cost price'), 15)
    assert.equal(await v('Gross profit'), 10)
    assert.deepEqual(d.errors, [])
    await context.close()
  },
)

test('the sales summary counts the receipts given out, and draws them day by day', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'dashboard'
  })
  await page.locator('.kpis').waitFor()
  // the card: a count, not money, the same as the line above the chart
  const count = await kpi(page, 'Receipts')
  assert.match(count, /^\d+$/)
  const line = await page.getByText(/\d+ receipts? · avg sale/).innerText()
  assert.equal(line.match(/^(\d+) receipt/)[1], count)
  // tapping it draws the receipts by day; each day's bar holds a whole number, and the days add up to the card
  await page
    .locator('.kpi')
    .filter({ hasText: /^Receipts/ })
    .click()
  await page.getByText('Receipts by day').waitFor()
  const bars = await page.locator('[data-bar]').evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')))
  const perDay = bars.map((b) => b.split(': ').pop())
  assert.ok(
    perDay.every((n) => /^\d+$/.test(n)),
    'a count on every day: ' + perDay.join(' '),
  )
  assert.equal(
    perDay.reduce((a, n) => a + Number(n), 0),
    Number(count),
  )
  assert.deepEqual(d.errors, [])
  await context.close()
})
