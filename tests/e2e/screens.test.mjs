// Every screen of the Back Office and the till, on a phone and a computer, light and dark:
// no errors, nothing cut off, readable colours, every control has a name.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

const SECTIONS = 'dashboard monthly salesbyitem discountsreport receipts shift audit expenses pl accounting monthend ai ask morning checkup help items categories discounts promotions pricing labels posters promoai photomatch receive purchase transfers inventory expiry slow suppliers reorder statement shelf expiryphoto customers credit vouchers employees roles timecards settings shops devices golive'.split(' ')
const TILL = ['Receipts', 'Price check', 'Shift', 'Receive stock', 'Price tags', 'Void log', 'Help', 'Printer & display']

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

for (const [name, width, height, dark] of [['phone', 360, 740, false], ['phone, dark', 360, 740, true], ['computer', 1366, 768, false], ['computer, dark', 1366, 768, true]]) {
  const wide = name === 'phone, dark' || undefined // one phone pass uses wide letters
  test(`Back Office: every section on a ${name}`, { timeout: 180000 }, async () => {
    const d = await device(browser, { width, height, wide })
    const found = []
    const theme = () => d.page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark)
    await d.page.goto(server.url + '/backoffice.html')
    await d.page.waitForSelector('.login'); await theme()
    found.push(...await problems(d.page, 'sign in'))
    await d.page.keyboard.type('1234')
    await d.page.waitForSelector('.bo-main')
    for (const s of SECTIONS) {
      await d.page.evaluate((h) => { location.hash = h }, s); await theme()
      found.push(...await problems(d.page, s))
      assert.ok((await d.page.locator('.bo-main').innerText()).trim().length > 10, `${s} is blank`)
    }
    assert.deepEqual([...found, ...d.errors], [])
    await d.context.close()
  })

  test(`Till: every screen on a ${name}`, { timeout: 120000 }, async () => {
    const d = await device(browser, { width, height, wide })
    const found = []
    const theme = () => d.page.evaluate((on) => document.documentElement.classList.toggle('dark', on), dark)
    await d.page.goto(server.url + '/pos.html')
    await d.page.getByRole('button', { name: 'Sini Mart Riana Green' }).waitFor(); await theme()
    found.push(...await problems(d.page, 'choose shop'))
    await d.page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
    await d.page.waitForSelector('.login'); await theme()
    found.push(...await problems(d.page, 'sign in'))
    await d.page.keyboard.type('1234')
    await d.page.getByRole('button', { name: 'Menu', exact: true }).waitFor(); await theme()
    found.push(...await problems(d.page, 'sales screen'))
    for (const view of TILL) {
      await d.page.getByRole('button', { name: 'Menu', exact: true }).click()
      await d.page.locator('aside.drawer nav').getByRole('button', { name: view }).click(); await theme()
      found.push(...await problems(d.page, view))
    }
    await d.page.getByRole('button', { name: 'Menu', exact: true }).click()
    found.push(...await problems(d.page, 'menu'))
    assert.deepEqual([...found, ...d.errors], [])
    await d.context.close()
  })
}

test('the apps appear quickly and do not jump about while loading', { timeout: 60000 }, async () => {
  for (const app of ['pos', 'backoffice', 'cds']) {
    const d = await device(browser, { width: 360, height: 740 })
    await d.page.goto(`${server.url}/${app}.html`, { waitUntil: 'load' })
    const vitals = await d.page.evaluate(() => new Promise((done) => {
      let lcp = 0, cls = 0
      new PerformanceObserver((l) => { for (const e of l.getEntries()) lcp = e.startTime }).observe({ type: 'largest-contentful-paint', buffered: true })
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) cls += e.value }).observe({ type: 'layout-shift', buffered: true })
      setTimeout(() => done({ lcp, cls }), 1500)
    }))
    console.log(`${app}: largest paint ${Math.round(vitals.lcp)} ms, layout shift ${vitals.cls.toFixed(3)}`)
    assert.ok(vitals.lcp < 2500, `${app} took ${vitals.lcp} ms`)
    assert.ok(vitals.cls < 0.1, `${app} shifted ${vitals.cls}`)
    await d.context.close()
  }
})
