// Words must be easy to read against what is behind them: on the orange top bar, in dark mode, on the customer's
// screen and on the item squares. Each case here was hard or impossible to read once (anti-slop check 001, Dec 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { builds, launch, device, patchDb, hardToRead } from './helpers.mjs'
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

const menu = (page) => page.getByRole('button', { name: 'Menu', exact: true })
async function till(page) {
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await menu(page).waitFor()
}
async function office(page) {
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
}
// change the stored shop data, then open the app again on it (the person stays signed in)
async function reopen(page, change, ready) {
  await patchDb(page, change)
  await page.reload()
  await page.locator(`${ready}, .login`).first().waitFor()
  if (await page.locator('.login').count()) await page.keyboard.type('1234')
  await page.locator(ready).first().waitFor()
}
const DARK = 'db.settings.darkMode = true'
const isDark = (page) => page.evaluate(() => document.documentElement.classList.contains('dark'))
// every state is looked at and the hard-to-read text gathered, then judged together: one failure does not hide the next
const look = async (found, page, scope, where) =>
  found.push(...(await hardToRead(page, scope)).map((x) => `${where}: ${x}`))

test('the till search box: typed words and the grey hint are easy to read', { timeout: 90000 }, async () => {
  const found = []
  const { page, context, errors } = await device(browser)
  await till(page)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.locator('input.search').waitFor()
  await look(found, page, '.topbar', 'the empty box with its hint')
  await page.locator('input.search').fill('cola')
  await look(found, page, '.topbar', 'with words typed in')
  assert.deepEqual([...found, ...errors], [])
  await context.close()
})

test(
  'dark mode on the till: stock labels, orange buttons under the pointer, SPLIT, Return mode and a returned item',
  { timeout: 120000 },
  async () => {
    const found = []
    const { page, context, errors } = await device(browser)
    await till(page)
    // one item sold out (BUTTER 250G is already low in the practice data)
    await reopen(page, `${DARK}; db.items.find((i) => i.name === 'BATH SOAP 3X').stockBy.st_1 = 0`, '.search-btn')
    assert.equal(await isDark(page), true, 'dark mode is on')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.locator('.stockpill.out').waitFor()
    await page.locator('.stockpill.low').first().waitFor()
    await look(found, page, '.pos-grid', 'item squares with their low-stock and sold-out labels')

    await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
    await page.getByRole('button', { name: /^CHOCOLATE BAR/ }).click()
    await page.locator('.ticket .tline').nth(1).waitFor()
    await page.locator('.charge').hover()
    await look(found, page, '.ticket', 'the ticket, with the pointer on CHARGE and Remove behind each line')

    await page.locator('.charge').click()
    await page.locator('.payscreen .btn.primary.block').hover()
    await look(found, page, '.payscreen', 'the pay screen, with the pointer on PAY CASH')
    await page.getByRole('button', { name: 'SPLIT' }).click()
    await page.mouse.move(640, 700)
    await look(found, page, '.payscreen', 'the pay screen with SPLIT switched on')
    await page.getByRole('button', { name: 'SPLIT' }).click()
    await page.getByRole('button', { name: 'Back' }).click()

    await page.getByRole('button', { name: 'Ticket menu' }).click()
    await page.getByRole('button', { name: 'Return an item (no receipt)' }).click()
    await page.getByText('Return mode').waitFor()
    await page.mouse.move(640, 700)
    await look(found, page, '.ticket', 'the Return mode bar')
    await page.getByRole('button', { name: /^ISOTONIC DRINK/ }).click()
    await page.locator('.tline.ret').waitFor()
    await look(found, page, '.ticket', 'a returned item on the ticket')
    assert.deepEqual([...found, ...errors], [])
    await context.close()
  },
)

test(
  'dark mode in Back Office: Sale and Refund badges, the grey hints in boxes, and links',
  { timeout: 90000 },
  async () => {
    const found = []
    const { page, context, errors } = await device(browser, { width: 1366, height: 768 })
    await office(page)
    // the newest receipt becomes a refund, so both kinds of badge are on the Receipts page
    await reopen(page, `${DARK}; db.receipts.reduce((a, b) => (a.date > b.date ? a : b)).type = 'refund'`, '.bo-main')
    assert.equal(await isDark(page), true, 'dark mode is on')
    await page.evaluate(() => {
      location.hash = 'receipts'
    })
    await page.getByRole('button', { name: '30 days', exact: true }).click()
    await page.locator('.badge.red').first().waitFor()
    await page.locator('.badge.green').first().waitFor()
    await look(found, page, '.bo-main', 'Receipts: badges and the search box hint')

    await page.evaluate(() => {
      location.hash = 'settings'
    })
    await page.getByRole('tab', { name: 'Owner alerts' }).click()
    await page.locator('.bo-main a[href*="callmebot"]').waitFor()
    await look(found, page, '.bo-main', 'Settings, Owner alerts: the CallMeBot link')
    assert.deepEqual([...found, ...errors], [])
    await context.close()
  },
)

// The bar only appears on the shops' own link when a newer version is waiting, which a test cannot set up,
// so it is drawn here with the same parts the app draws it with.
test('the "new version is ready" bar is readable in light and in dark mode', { timeout: 90000 }, async () => {
  const found = []
  const { page, context, errors } = await device(browser)
  await till(page)
  const bar =
    '<div class="update-bar" role="alert"><span class="grow">A new version of Sini Mart is ready.</span><button class="btn sm">UPDATE NOW</button></div>'
  const draw = () => page.evaluate((html) => document.querySelector('.app').insertAdjacentHTML('beforeend', html), bar)
  await draw()
  await look(found, page, '.update-bar', 'light')
  await reopen(page, DARK, '.search-btn')
  assert.equal(await isDark(page), true, 'dark mode is on')
  await draw()
  await look(found, page, '.update-bar', 'dark')
  assert.deepEqual([...found, ...errors], [])
  await context.close()
})

test(
  'the customer screen: shop name, date and every line of the ticket are easy to read',
  { timeout: 90000 },
  async () => {
    const found = []
    const { page, context } = await device(browser)
    await page.goto(server.url + '/cds.html')
    await page.locator('.cds-side').waitFor()
    const show = async (msg, theme) => {
      await page.evaluate((m) => window.__cds(m), { ...msg, look: { theme, promo: '' }, at: Date.now() })
      await page.waitForTimeout(700)
    }
    const ticket = {
      type: 'ticket',
      store: 'Sini Mart Riana Green',
      lines: [
        { name: 'COLA CAN 320ML', qty: 2, gross: 5 },
        { name: 'MILO 1KG', qty: 1, gross: 21.9, promo: 'MILO 2 FOR RM40', promoDiscount: 1.9 },
      ],
      subtotal: 26.9,
      discount: 1.9,
      total: 25,
      customer: 'Aisyah',
      currency: 'RM',
    }
    for (const theme of ['off', 'christmas']) {
      await show({ type: 'idle', store: 'Sini Mart Riana Green' }, theme)
      await look(found, page, '.cds-side', `the side panel, theme ${theme}`)
      await show(ticket, theme)
      await look(found, page, '.cds-main', `a ticket, theme ${theme}`)
    }
    assert.deepEqual(found, [])
    await context.close()
  },
)

test('the PACKS label on an item square is readable over any picture or colour', { timeout: 90000 }, async () => {
  const found = []
  const { page, context, errors } = await device(browser)
  await till(page)
  // a carton size with its own price puts the PACKS label on the square
  await reopen(
    page,
    `db.items.find((i) => i.name === 'COLA CAN 320ML').units = [{ id: 'u_ctn', name: 'CTN', qty: 24, price: 55, cost: 40, barcode: '' }]`,
    '.search-btn',
  )
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.locator('.unitpill').waitFor()
  await look(found, page, '.pos-grid', 'item squares')
  assert.deepEqual([...found, ...errors], [])
  await context.close()
})

test('the blank page at the top of the site ("Nothing here") is easy to read', { timeout: 30000 }, async () => {
  const { page, context } = await device(browser, { width: 360, height: 740 })
  await page.setContent(await readFile(new URL('../../scripts/site-root.html', import.meta.url), 'utf8'))
  assert.deepEqual(await hardToRead(page), [])
  await context.close()
})
