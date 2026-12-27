// The customer screen: what was just added is always in sight, nothing is cut off, and it follows the till's dark mode.
// SHOTS=folder keeps a picture of each screen.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

const CODES = { isotonic: '9556001000035', rice: '9556001000127' }
let server, browser
before(async () => {
  server = await serve(builds.demo)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const QR =
  '00020101021126580014A000000615000101065887340208SINIMART5204541153034585802MY5909SINI MART6006KAJANG6304ABCD'
const LONG = 'GARDENIA QUICK BITES JAGUNG FAMILY PACK SPECIAL EDITION 24 X 50G'
const line = (i, x = {}) => ({ key: 'k' + i, name: `ITEM NUMBER ${i}`, qty: 1, gross: 2.5, ...x })
const ticket = (lines, x = {}) => ({
  type: 'ticket',
  store: 'Sini Mart Riana Green',
  lines,
  total: 32.4,
  discount: 0.5,
  customer: 'Aina',
  currency: 'RM',
  ...x,
})
const many = Array.from({ length: 14 }, (_, i) => line(i + 1))

async function screen(size, theme = 'off') {
  const d = await device(browser, size)
  await d.page.goto(server.url + '/cds.html')
  await d.page.locator('.cds-side').waitFor()
  const show = async (m, promo = '') => {
    await d.page.evaluate((x) => window.__cds(x), { look: { theme, promo }, at: Date.now(), ...m })
    await d.page.waitForTimeout(250)
  }
  return { ...d, show, text: () => d.page.locator('.cds-main').innerText() }
}

test(
  'the item just added is shown big, and a long ticket never pushes it off the screen',
  { timeout: 60000 },
  async () => {
    const { page, context, errors, show, text } = await screen({ width: 1024, height: 600 })
    const big = () => page.locator('.cds-new b').first().innerText()
    await show(ticket(many.slice(0, 3)))
    assert.equal(await big(), 'ITEM NUMBER 3')
    assert.equal(await page.locator('.cds-above').count(), 0)
    await show(ticket(many.slice(0, 3).map((l, i) => (i ? l : { ...l, qty: 2 }))))
    assert.equal(await big(), 'ITEM NUMBER 1', 'scanned once more')
    assert.match(await text(), /4 items/)
    await show(ticket(many))
    assert.equal(await big(), 'ITEM NUMBER 14')
    const seen = await page.locator('.cds-line:not([hidden])').count()
    assert.ok(seen >= 2)
    assert.match(await text(), new RegExp(`${13 - seen} more items above`))
    await show(ticket([line(1, { qty: -2 })]))
    assert.match(await text(), /Returned/)
    assert.deepEqual(errors, [])
    await context.close()
  },
)

test('nothing is cut off at any size, light, dark or festive', { timeout: 240000 }, async () => {
  const bad = []
  const states = {
    hello: [{ type: 'idle', store: 'Sini Mart Riana Green' }, 'Top up your phone here'],
    few: [ticket([line(1), line(2, { promo: '2 FOR RM4.50', promoDiscount: 0.5 })])],
    long: [
      ticket([...many, line(15, { name: LONG, qty: 24, gross: 12345.6, promo: LONG, promoDiscount: 10 })], {
        total: 112345.6,
      }),
    ],
    qr: [{ type: 'pay', total: 32.4, currency: 'RM', qrText: QR }],
    qrbig: [{ type: 'pay', total: 12345.6, currency: 'RM', qrText: QR }],
    cash: [{ type: 'pay', total: 12345.6, currency: 'RM' }],
    done: [{ type: 'done', total: 32.4, change: 17.6, saved: 0.5, currency: 'RM' }, 'Top up your phone here'],
    card: [{ type: 'done', total: 32.4, change: 0, saved: 0.5, currency: 'RM' }],
  }
  for (const [width, height] of [
    [1024, 600],
    [1280, 800],
    [1920, 1080],
    [800, 480],
    [800, 1280],
  ])
    for (const [theme, dark] of [
      ['off', false],
      ['off', true],
      ['christmas', false],
      ['deepavali', true],
    ]) {
      const { page, context, show, errors } = await screen({ width, height }, theme)
      for (const [name, [m, promo]] of Object.entries(states)) {
        await show({ ...m, dark }, promo)
        const at = `${width}x${height} ${theme}${dark ? ' dark' : ''} ${name}`
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${at.replaceAll(' ', '-')}.png` })
        const out = await page.evaluate(() => {
          const W = innerWidth,
            H = innerHeight
          return [...document.querySelectorAll('.cds *')]
            .filter((e) => !e.closest('.cds-mascot, svg') && e.getClientRects().length)
            .filter((e) => {
              const r = e.getBoundingClientRect()
              const p = e.parentElement.closest('.cds-card, .cds-side, .cds-main, .cds')?.getBoundingClientRect()
              return (
                r.left < -1 ||
                r.top < -1 ||
                r.right > W + 1 ||
                r.bottom > H + 1 ||
                r.right > p.right + 1 ||
                r.bottom > p.bottom + 1
              )
            })
            .map((e) => e.className + ': ' + e.textContent.slice(0, 40))
        })
        if (out.length) bad.push(at + ' → ' + out.slice(0, 3).join(' | '))
      }
      assert.deepEqual(errors, [])
      await context.close()
    }
  assert.deepEqual(bad, [])
})

test(
  'from the till: the scanned item, the count, the shop name while paying, and dark mode',
  { timeout: 90000 },
  async () => {
    const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
    const button = (n) => page.getByRole('button', { name: n })
    const cds = await context.newPage()
    await cds.goto(server.url + '/cds.html')
    await page.bringToFront()
    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await page.getByRole('button', { name: 'Menu', exact: true }).or(button('OPEN SHIFT')).first().waitFor()
    if (await button('OPEN SHIFT').count()) {
      await page.getByLabel(/starting cash/i).fill('100.00')
      await button('OPEN SHIFT').click()
    }
    const scan = async (code) => {
      await page.keyboard.type(code)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(300)
    }
    await scan(CODES.isotonic)
    await scan(CODES.rice)
    await scan(CODES.isotonic)
    await cds.locator('.cds-new', { hasText: /isotonic/i }).waitFor()
    assert.match(await cds.locator('.cds-main').innerText(), /3 items/)
    assert.equal(await cds.locator('.night').count(), 0)
    await page.evaluate(() => document.documentElement.classList.add('dark'))
    await page.locator('.charge').click()
    await cds.locator('.cds.night').waitFor()
    assert.match(await cds.locator('.cds-side').innerText(), /Riana Green/)
    assert.deepEqual(errors, [])
    await context.close()
  },
)
