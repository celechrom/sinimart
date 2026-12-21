// Item check-up → "Earlier merges to finish": an item an earlier merge left hidden as "(merged)" (it had been sold)
// is found with the item it went into (its old barcode is on that item now), and finishing moves its sale, its stock
// history and its stock there and removes it.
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

test('an earlier merge left hidden is finished from the item check-up', { timeout: 180000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await patchDb(
    page,
    `const keep = db.items.find((i) => i.trackStock && !i.hasVariants && !i.parentId)
     keep.barcodes = [...(keep.barcodes || []), '9990001112223']
     db.items.push({ id: 'i_left', name: 'OLD COPY (merged)', available: false, price: 1, cost: 0.5, stockBy: { st_2: 7 }, trackStock: true })
     db.stockMoves.push({ id: 'm_left', itemId: 'i_left', storeId: 'st_2', qty: 7, reason: 'Receive', date: Date.now() - 86400000 })
     db.receipts.push({ id: 'r_left', number: 'X-1', date: Date.now() - 3600000, storeId: 'st_2', lines: [{ itemId: 'i_left', name: 'OLD COPY', qty: 1, price: 1, gross: 1 }], payments: [], total: 1 })
     db.activityLog = [...(db.activityLog || []), { id: 'ac_left', at: Date.now() - 86400000, coll: 'items', recordId: 'i_left', action: 'changed', changes: [{ f: 'barcode', from: '9990001112223', to: '' }] }]
     db._keep = keep.id`,
  )
  const keepId = await readDb(page, 'db._keep')
  const before = await readDb(page, `(db.items.find((i) => i.id === '${keepId}').stockBy || {}).st_2 || 0`)
  await page.reload()
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'checkup'
  })
  await page.getByText('Earlier merges to finish').waitFor()
  await page.getByText('OLD COPY (merged)').waitFor()
  const keepName = await readDb(page, `db.items.find((i) => i.id === '${keepId}').name`)
  await page.locator('.card', { hasText: 'Earlier merges to finish' }).getByText(keepName).waitFor()
  await button(/^Finish 1 of 1/).click()
  await button(/^(OK|Yes|Confirm)/i)
    .first()
    .click()
  await page.getByText('1 merge finished').waitFor()
  const after = await readDb(
    page,
    `({ left: db.items.some((i) => i.id === 'i_left'), sold: db.receipts.find((r) => r.id === 'r_left').lines[0].itemId, move: db.stockMoves.find((m) => m.id === 'm_left').itemId, stock: db.items.find((i) => i.id === '${keepId}').stockBy.st_2 })`,
  )
  assert.deepEqual(after, { left: false, sold: keepId, move: keepId, stock: before + 7 })
  assert.equal(await page.getByText('Earlier merges to finish').count(), 0, 'nothing left to finish')
  assert.deepEqual(errors, [])
  await context.close()
})
