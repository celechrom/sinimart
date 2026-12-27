// Popup windows (add, edit, refund, shift…) on a narrow phone: everything stays inside and has a name.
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

const SECTIONS =
  'receipts shift expenses items categories discounts promotions pricing labels posters receive purchase transfers inventory expiry suppliers customers credit vouchers employees roles timecards settings shops devices golive'.split(
    ' ',
  )
const OPENERS =
  /^(add|new|create|\+)|add (item|expense|category|discount|promotion|supplier|customer|employee|role|shop|voucher|timecard|device)|new (order|transfer|purchase|promotion|supplier|customer|role)|sell voucher|enter manually|paste from excel|stock adjustment|adjust|pay in|pay out|close shift|go live|start fresh|test/i

async function sweep(d, found, where) {
  const opened = []
  const { page } = d
  const closeAll = async () => {
    for (let i = 0; i < 4 && (await page.locator('.modal').count()); i++) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(120)
      if (await page.locator('.modal').count())
        await page
          .locator('.modal')
          .last()
          .getByRole('button', { name: /^(Close|Cancel)$/ })
          .first()
          .click({ timeout: 1000 })
          .catch(() => {})
    }
  }
  const try_ = async (label, click) => {
    try {
      await click()
    } catch {
      return
    }
    await page.waitForTimeout(200)
    if (!(await page.locator('.modal').count())) return
    opened.push(`${where}: ${label}`)
    found.push(...(await problems(page, `${where} › ${label}`)))
    await closeAll()
  }
  const main = page.locator('.bo-main')
  const names = (await main.locator('button:visible').allInnerTexts())
    .map((t) => t.trim())
    .filter((t) => OPENERS.test(t))
  for (const n of [...new Set(names)].slice(0, 5))
    await try_(n, () => main.getByRole('button', { name: n, exact: true }).first().click({ timeout: 1500 }))
  const row = main.locator('tr.click, .list-item[role=button], .list-item, tbody tr').first()
  if (await row.count()) await try_('first row', () => row.click({ timeout: 1500 }))
  return opened
}

test('Back Office popups on a phone', { timeout: 280000 }, async () => {
  const d = await device(browser, { width: 360, height: 740 })
  const found = [],
    opened = []
  await d.page.goto(server.url + '/backoffice.html')
  await d.page.waitForSelector('.login')
  await d.page.keyboard.type('1234')
  await d.page.waitForSelector('.bo-main')
  for (const s of SECTIONS) {
    await d.page.evaluate((h) => {
      location.hash = h
    }, s)
    await d.page.waitForTimeout(250)
    opened.push(...(await sweep(d, found, s)))
  }
  console.log(`${opened.length} popups checked: ${opened.join(', ')}`)
  assert.deepEqual([...found, ...d.errors], [])
  assert.ok(opened.length >= 15, `only ${opened.length} popups opened — the test is missing screens`)
  await d.context.close()
})

test('Till popups on a phone', { timeout: 200000 }, async () => {
  const d = await device(browser, { width: 360, height: 740 })
  const { page } = d
  const found = [],
    opened = []
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const closeAll = async () => {
    for (let i = 0; i < 4 && (await page.locator('.modal').count()); i++) {
      await page.keyboard.press('Escape')
      await page.waitForTimeout(120)
      if (await page.locator('.modal').count())
        await page
          .locator('.modal')
          .last()
          .getByRole('button', { name: /^(Close|Cancel)$/ })
          .first()
          .click({ timeout: 1000 })
          .catch(() => {})
    }
  }
  const popup = async (label, ...steps) => {
    for (const s of steps) await s.click()
    await page.waitForTimeout(250)
    if (await page.locator('.modal').count()) opened.push(label)
    found.push(...(await problems(page, label)))
    await closeAll()
  }
  const menu = () => button('Menu', { exact: true })
  const nav = (n) => page.locator('aside.drawer nav').getByRole('button', { name: n })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await menu().waitFor()
  // an item on the ticket (scanned), then the popups around a sale
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await button(/^Ticket \(1\)/).click()
  await popup('edit a ticket line', page.getByText('Chocolate Malt 1kg', { exact: false }).first())
  await popup('add customer', button('Add customer'))
  await popup('ticket menu', button('Ticket menu'))
  await button('Back to items').click()
  await popup('sell gift voucher', menu(), nav('Sell gift voucher'))
  await popup('change shop', menu(), nav('Change shop'))
  await popup('training mode', menu(), nav('Training mode'))
  await menu().click()
  await nav('Shift').click()
  if (await page.getByLabel(/starting cash/i).count()) {
    await page.getByLabel(/starting cash/i).fill('100.00')
    await button('OPEN SHIFT').click()
  }
  await popup('pay in', button('Pay in'))
  await popup('pay out', button('Pay out'))
  await popup('close shift', button('CLOSE SHIFT'))
  console.log(`${opened.length} till popups checked: ${opened.join(', ')}`)
  assert.deepEqual([...found, ...d.errors], [])
  assert.ok(opened.length >= 6, `only ${opened.length} popups opened`)
  await d.context.close()
})
