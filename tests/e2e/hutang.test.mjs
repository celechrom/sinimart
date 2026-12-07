// Hutang at the till: any staff member can put a sale on a customer's hutang and take a repayment, whatever their role says.
// (It used to need a "Sell on credit" permission that managers had and cashiers could be denied.)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

// change the shop data stored on this device, then the page reads it afresh
const patchDb = (page, body) => page.evaluate(async (body) => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  for (let i = 0; i < 50; i++) { const d = await open(); const has = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(!!q.result) }); d.close(); if (has) break; await new Promise((r) => setTimeout(r, 100)) }
  const d = await open()
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  new Function('db', body)(db)
  db._stamp = 'patched' + Math.random()
  await new Promise((r) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(db, 'db'); t.oncomplete = r })
  d.close()
}, body)

test('a cashier whose role has no credit setting can still sell on hutang and take a repayment', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  await page.goto(server.url + '/pos.html')
  // Aisyah may owe up to RM 200; the Cashier role is the way an old shop may have set it: credit switched off
  await patchDb(page, `db.customers.find((c) => c.id === 'cu_1').creditLimit = 200; const r = db.roles.find((x) => x.id === 'r_cashier'); r.posPerms.credit = false; db.shifts = db.shifts.filter((x) => x.closedAt)`)
  await page.reload()
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')   // the Cashier
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await button('Menu', { exact: true }).waitFor() }

  // sell on hutang
  await page.keyboard.type('9556001000059'); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button('Add customer').click()
  await dialog().locator('input').first().fill('aisyah')
  await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
  await button(/^Customer: Aisyah/).waitFor()
  await button(/^CHARGE/).click()
  const hutang = page.locator('.paytypes button').filter({ hasText: /hutang|credit/i }).first()
  await hutang.waitFor().catch(async (e) => { throw new Error(e.message + '\nPay screen showed: ' + (await page.locator('.paytypes').innerText().catch(() => '(none)')) + ' | page: ' + (await page.locator('body').innerText()).slice(0, 300).replace(/\n+/g, ' / ')) })
  await hutang.click()
  if (await page.locator('.modal').count()) await dialog().getByRole('button', { name: /^(YES|OK|CONFIRM)/ }).first().click()
  await page.getByText('Sale complete').waitFor()
  await button(/new sale/i).click()

  // her window shows what she owes, with the history and the button to take a repayment
  await page.keyboard.type('9556001000059'); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()
  await button('Add customer').click()
  await dialog().locator('input').first().fill('aisyah')
  await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
  await button(/^Customer: Aisyah/).click()
  await dialog().getByText('Credit (hutang) owed').waitFor()
  await button('Hutang history').waitFor()
  await dialog().getByRole('button', { name: 'Receive payment', exact: true }).click()
  await page.getByLabel('Top up amount').fill('10')
  await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
  await dialog().getByRole('button', { name: 'YES, PAID', exact: true }).click()
  await page.getByText(/RM 10\.00 received/).waitFor()
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('the hutang tile is always on the pay screen: it says what is missing when there is no customer or no limit', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  await page.goto(server.url + '/pos.html')
  await patchDb(page, `db.customers.find((c) => c.id === 'cu_1').creditLimit = 0; db.shifts = db.shifts.filter((x) => x.closedAt)`)
  await page.reload()
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')   // the Cashier
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await button('Menu', { exact: true }).waitFor() }
  await page.keyboard.type('9556001000059'); await page.keyboard.press('Enter')
  await page.locator('.ticket').getByText('CHOCOLATE MALT').first().waitFor()

  // no customer on the ticket: the tile is there and says who to add
  await button(/^CHARGE/).click()
  const tile = page.locator('.paytypes button').filter({ hasText: /hutang/i }).first()
  await tile.waitFor()
  await tile.click()
  await page.getByText('Add the customer to the ticket first').waitFor()
  await button('Back').click()

  // a customer with no limit: still there, says "no limit set" and tells who sets it
  await button('Add customer').click()
  await dialog().locator('input').first().fill('aisyah')
  await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
  await button(/^Customer: Aisyah/).waitFor()
  await button(/^CHARGE/).click()
  const tile2 = page.locator('.paytypes button').filter({ hasText: /no limit set/i }).first()
  await tile2.waitFor()
  await tile2.click()
  await page.getByText(/no hutang limit yet/).waitFor()
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('a cashier sees every saved ticket of the shop, including one the owner saved for a customer on hutang', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await patchDb(page, `const it = db.items.find((i) => i.barcode === '9556001000059'); const owner = db.employees.find((e) => e.roleId === 'r_owner' || e.role === 'owner')
    db.settings.openTicketsEnabled = true
    db.openTickets.push({ storeId: 'st_1', id: 'ot_owner_hutang', name: 'HUTANG AISYAH', comment: '', lines: [{ key: 'k1', itemId: it.id, name: it.name, price: it.price, qty: 1, discountIds: [], taxIds: it.taxIds || [], cost: it.cost || 0 }], discountIds: [], discountVals: {}, customerId: 'cu_1', pointsRedeemedPts: 0, createdAt: Date.now(), employeeId: owner.id, priceLevelId: null, ageOk: false, log: [] })
    db.shifts = db.shifts.filter((x) => x.closedAt)`)
  await page.reload()
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')   // the Cashier
  await button('Menu', { exact: true }).or(button('OPEN SHIFT')).first().waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('100'); await button('OPEN SHIFT').click(); await button('Menu', { exact: true }).waitFor() }
  await button(/^OPEN TICKETS/).click()
  await page.locator('.modal .list-item').filter({ hasText: 'HUTANG AISYAH' }).waitFor()
  assert.deepEqual(d.errors, [])
  await context.close()
})
