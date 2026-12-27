// Paying cash: no CASH tile any more. Tapping an amount pays at once; a typed amount is paid with the orange PAY CASH button.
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

test('quick cash amounts pay at once; typed amounts use PAY CASH', { timeout: 120000 }, async () => {
  const { page } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const menu = async (view) => {
    await button('Menu', { exact: true }).click()
    await page.locator('aside.drawer nav').getByRole('button', { name: view }).click()
  }
  const scan = async (code) => {
    await page.keyboard.type(code)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(200)
  }
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await page.keyboard.type('2222')
  await button('Menu', { exact: true }).waitFor()
  await menu('Shift')
  await page.getByLabel(/starting cash/i).fill('100.00')
  await button('OPEN SHIFT').click()
  await menu('Sales')

  // RM 21.90: the exact amount, the next ringgit, then the notes and rounded amounts that cover it
  await scan('9556001000059')
  await button(/^CHARGE/).click()
  const amounts = await page.locator('.quick button').allInnerTexts()
  assert.deepEqual(
    amounts.map((t) => t.replace(/\s+/g, ' ')),
    [
      'RM 21.90 Exact',
      'RM 22.00 Change RM 0.10',
      'RM 25.00 Change RM 3.10',
      'RM 30.00 Change RM 8.10',
      'RM 50.00 Change RM 28.10',
      'RM 100.00 Change RM 78.10',
    ],
  )
  assert.equal(await button('CASH', { exact: true }).count(), 0, 'no CASH tile')
  assert.equal(await button(/^PAY CASH/).count(), 1)
  assert.match(await button(/^PAY CASH/).innerText(), /RM 21\.90/)
  // a tap on RM 50 pays at once, change RM 28.10
  await button('RM 50.00').click()
  await page.getByText('Sale complete').waitFor()
  await page.getByText('RM 28.10').first().waitFor()

  // an odd amount, typed: RM 51.90 for RM 21.90 gives round change, paid with the orange button
  await button(/new sale/i).click()
  await scan('9556001000059')
  await button(/^CHARGE/).click()
  await page.locator('#pay-cash').fill('10.00')
  await page.getByText('RM 11.90 short').waitFor()
  await page.locator('#pay-cash').fill('51.90')
  await page.getByText('Change RM 30.00').first().waitFor()
  assert.match(await button(/^PAY CASH/).innerText(), /RM 51\.90/)
  await button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await page.getByText('RM 30.00').first().waitFor()
})

test(
  'the pay screen fits a till and a phone, light and dark, and lists what is being paid for',
  { timeout: 120000 },
  async () => {
    for (const [width, height] of [
      [1280, 800],
      [800, 1280],
      [360, 640],
    ])
      for (const dark of [false, true]) {
        const { page, context, errors } = await device(browser, { width, height })
        await page.goto(server.url + '/pos.html')
        await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
        await page.waitForSelector('.login')
        await page.keyboard.type('2222')
        await page.getByRole('button', { name: 'Menu', exact: true }).waitFor()
        if (dark) await page.evaluate(() => document.documentElement.classList.add('dark'))
        await page.keyboard.type('9556001000059')
        await page.keyboard.press('Enter')
        const narrow = page.locator('.mobile-ticket-btn') // the ticket has a screen of its own there
        if (await narrow.isVisible()) await narrow.click()
        await page.getByRole('button', { name: /^CHARGE/ }).click()
        await page.locator('.payscreen').waitFor()
        const wide = await page.evaluate(() => {
          const b = document.querySelector('.pay-body')
          return Math.max(b.scrollWidth - b.clientWidth, document.documentElement.scrollWidth - innerWidth)
        })
        assert.ok(wide <= 0, `${width}: nothing is cut off at the side (${wide}px)`)
        if (width >= 900) {
          assert.match(await page.locator('.pay-lines').innerText(), /CHOCOLATE MALT/)
          const tall = await page.evaluate(() => {
            const b = document.querySelector('.pay-body')
            return b.scrollHeight - b.clientHeight
          })
          assert.ok(tall <= 0, `${width}: no scrolling to reach a payment type (${tall}px)`)
        }
        if (process.env.SHOTS) await page.waitForTimeout(400)
        if (process.env.SHOTS)
          await page.screenshot({ path: `${process.env.SHOTS}/pay-${width}-${dark ? 'dark' : 'light'}.png` })
        assert.deepEqual(errors, [])
        await context.close()
      }
  },
)
