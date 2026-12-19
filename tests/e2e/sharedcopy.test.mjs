// A phone that runs both the POS and Back Office keeps one copy of the shop data. The POS dropped other shops' sales
// from it at every start, so Back Office on that phone missed them (13 Dec 2026: Riana Green showed 7 of 21 sales).
// Now Back Office brings the other shops' history back from the cloud once, and the till on that phone keeps every
// shop from then on. (Unit tests: tests/unit/sharedCopy.test.mjs.)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, storedDb } from './helpers.mjs'
import { serve } from './serve.mjs'
import { fakeCloud } from './fakecloud.mjs'

let server, browser
before(async () => {
  server = await serve(builds.demo)
  browser = await launch()
})
after(async () => {
  await browser?.close()
  await server?.close()
})

const cfgOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('sinimart-cloud')))
const has = async (page, id) => (await storedDb(page)).receipts.some((r) => r.id === id)

test(
  "Back Office on a phone that also runs the POS gets back the other shops' sales, and the till keeps them",
  { timeout: 120000 },
  async () => {
    const { page: pos, context, errors } = await device(browser, { width: 1280, height: 800 })
    await context.addInitScript(fakeCloud)

    // the till at Riana Green starts: it keeps only its own shop's history on this phone
    await pos.goto(server.url + '/pos.html')
    await pos.getByRole('button', { name: 'Sini Mart Riana Green' }).waitFor()
    await pos.waitForFunction(() => JSON.parse(localStorage.getItem('sinimart-cloud'))?.shopOnly === 'st_1')
    assert.equal((await storedDb(pos)).receipts.filter((r) => r.storeId && r.storeId !== 'st_1').length, 0)

    // meanwhile Seri Riana sold something; it is in the cloud
    const date = Date.now() - 3 * 3600e3
    const sale = {
      id: 'r_sr_1',
      no: 'SR1-00001',
      storeId: 'st_2',
      date,
      type: 'sale',
      employeeId: 'e_owner',
      lines: [],
      payments: [{ type: 'Cash', amount: 12.5 }],
      subtotal: 12.5,
      total: 12.5,
      discountTotal: 0,
      costTotal: 0,
    }
    await pos.evaluate((row) => localStorage.setItem('test-cloud-history', JSON.stringify([row])), {
      coll: 'receipts',
      id: sale.id,
      data: sale,
      deleted: false,
      ts: date,
    })

    // Back Office opens on the same phone: Seri Riana's sale comes back into the phone's copy
    const bo = await context.newPage()
    await bo.goto(server.url + '/backoffice.html')
    await bo.waitForSelector('.login')
    await bo.keyboard.type('1234')
    await bo.waitForSelector('.bo-main')
    await bo.waitForFunction(() => window.__cloud.asked.length > 0)
    const asked = await bo.evaluate(() => window.__cloud.asked[0])
    assert.ok(
      asked.some((c) => c[0] === 'neq' && c[1] === 'store_id' && c[2] === 'st_1'),
      'only the shops this phone lacked',
    )
    for (let i = 0; i < 30 && !(await has(bo, 'r_sr_1')); i++) await bo.waitForTimeout(200)
    assert.ok(await has(bo, 'r_sr_1'), "Seri Riana's sale is on the phone again")
    const cfg = await cfgOf(bo)
    assert.equal(cfg.shopOnly, undefined, 'filled in once')
    assert.ok(cfg.boUsed > Date.now() - 60000)

    // the till on this phone starts again: it no longer drops other shops, so Back Office keeps seeing them
    await pos.bringToFront()
    await pos.reload()
    await pos.getByRole('button', { name: 'Sini Mart Riana Green' }).or(pos.locator('.login')).first().waitFor()
    await pos.waitForTimeout(500)
    assert.ok(await has(pos, 'r_sr_1'))
    assert.equal((await cfgOf(pos)).shopOnly, undefined)
    assert.deepEqual(errors, [])
  },
)

test(
  'a phone whose till dropped other shops in an older version gets them back when Back Office opens first',
  { timeout: 60000 },
  async () => {
    const { page: bo, context, errors } = await device(browser, { width: 1280, height: 800 })
    await context.addInitScript(fakeCloud)
    const date = Date.now() - 2 * 3600e3
    const sale = {
      id: 'r_sr_2',
      no: 'SR1-00002',
      storeId: 'st_2',
      date,
      type: 'sale',
      employeeId: 'e_owner',
      lines: [],
      payments: [{ type: 'Cash', amount: 8 }],
      subtotal: 8,
      total: 8,
      discountTotal: 0,
      costTotal: 0,
    }
    // connected from the till at Riana Green by an older version: no marks of what it dropped
    await context.addInitScript((row) => localStorage.setItem('test-cloud-history', JSON.stringify([row])), {
      coll: 'receipts',
      id: sale.id,
      data: sale,
      deleted: false,
      ts: date,
    })
    await bo.goto(server.url + '/backoffice.html')
    await bo.waitForSelector('.login')
    await bo.keyboard.type('1234')
    await bo.waitForSelector('.bo-main')
    await bo.waitForFunction(() => window.__cloud.asked.length > 0)
    for (let i = 0; i < 30 && !(await has(bo, 'r_sr_2')); i++) await bo.waitForTimeout(200)
    assert.ok(await has(bo, 'r_sr_2'))
    const cfg = await cfgOf(bo)
    assert.equal(cfg.shopOnly, undefined)
    assert.equal(cfg.filledOnce, true)
    // only once: opening Back Office again asks nothing more
    await bo.reload()
    await bo.locator('.bo-main, .login').first().waitFor()
    await bo.waitForTimeout(1500)
    assert.equal(await bo.evaluate(() => window.__cloud.asked.length), 0)
    assert.deepEqual(errors, [])
  },
)
