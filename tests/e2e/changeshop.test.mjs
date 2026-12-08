// A till with no open shift can be moved to another shop by whoever is signed in (no manager PIN).
// While the shop has an open shift the move stays blocked until the shift is closed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

const readDb = (page, pick) => page.evaluate(async (pick) => {
  await new Promise((r) => setTimeout(r, 600))
  const d = await new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  d.close()
  return new Function('db', 'return ' + pick)(db)
}, pick)

test('a cashier moves the till to another shop when no shift is open, and cannot while one is', { timeout: 120000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const menu = async (view) => { await button('Menu', { exact: true }).click(); await page.locator('aside.drawer nav').getByRole('button', { name: view }).click() }

  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')   // a cashier
  await button('Menu', { exact: true }).waitFor()

  // with a shift open the move is blocked, and no PIN is asked
  await menu('Shift')
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await page.getByText('Shift opened').waitFor() }
  await menu('Change shop')
  await dialog().getByText(/still open — close it first/).waitFor()
  assert.equal(await page.getByText(/Manager PIN|Manager approval/i).count(), 0, 'no PIN asked')
  assert.equal(await dialog().getByRole('button', { name: /Move this till to/ }).first().isDisabled(), true, 'blocked while the shift is open')
  await dialog().getByRole('button', { name: /cancel/i }).click()

  // the shift gets closed (done in the data here; closing it on screen is covered elsewhere), then the till starts again
  await page.evaluate(async () => {
    const d = await new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
    const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
    for (const x of db.shifts) if (!x.closedAt) { x.closedAt = Date.now(); x.actualCash = x.startCash }
    // 17 hutang tickets are kept as saved tickets at this shop: they never stop the till moving, and they stay here
    for (let i = 0; i < 17; i++) db.openTickets.push({ storeId: db.stores[0].id, id: 'ot_h' + i, name: 'Hutang ' + i, comment: '', lines: [], discountIds: [], discountVals: {}, customerId: null, pointsRedeemedPts: 0, createdAt: Date.now(), employeeId: db.employees[0].id, priceLevelId: null, ageOk: false, log: [] })
    db._stamp = 'patched' + Math.random()
    await new Promise((r) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(db, 'db'); t.oncomplete = r })
    d.close()
  })
  await page.reload()
  await page.waitForSelector('.login, [aria-label="Menu"]')
  if (await page.locator('.login').count()) await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  assert.equal(await readDb(page, 'db.shifts.filter((x) => !x.closedAt).length'), 0, 'no shift is open')

  // no shift: anyone can change shop, no PIN
  await menu('Change shop')
  await dialog().getByText(/No shift is open here/).waitFor()
  assert.equal(await page.getByText(/Manager PIN|Manager approval/i).count(), 0, 'no PIN asked')
  const targets = dialog().getByRole('button', { name: /Move this till to/ })
  assert.equal(await targets.first().isDisabled(), false)
  const target = (await targets.first().innerText()).replace(/Move this till to\s*/i, '').trim()
  await targets.first().click()

  // the till has moved: signed out, and the move is on record with the cashier's name
  await page.waitForSelector('.login')
  const audit = await readDb(page, `(db.auditLog || []).filter((a) => a.type === 'change_shop').map((a) => a.detail)`)
  assert.equal(audit.length, 1)
  assert.match(audit[0], new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  assert.match(audit[0], /moved by .*no shift open/)
  assert.equal(await readDb(page, `db.openTickets.filter((t) => t.storeId === db.stores[0].id && /^Hutang/.test(t.name)).length`), 17, 'the saved tickets stay at their shop')
  assert.deepEqual(errors, [])
  await context.close()
})
