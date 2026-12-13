// Each till (device) has its own shift and cash drawer, like Loyverse: two tills in one shop are open at the same time,
// a till never works in another till's shift, and Back Office shows each till's drawer. The owner can also give a device
// its shop (Back Office → Devices): the device uses it without asking.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

// change the shop data stored on this device (as if another till had put it there), then the page reads it afresh
const patchDb = (page, body) => page.evaluate(async (body) => {
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  for (let i = 0; i < 50; i++) { const d = await open(); const has = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(!!q.result) }); d.close(); if (has) break; await new Promise((r) => setTimeout(r, 100)) }
  const d = await open()
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  new Function('db', body)(db)
  db._stamp = 'patched' + Math.random()
  await new Promise((r) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(db._stamp, 'stamp'); t.objectStore('kv').put(db, 'db'); t.oncomplete = r })   // the stamp record too, or the open page writes its own copy over this
  d.close()
}, body)
// the code this device calls itself (kept next to the cloud settings)
const myCode = (page) => page.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (v && typeof v.device === 'string') return v.device } catch { /* */ } } return null })

function till(page) {
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  return {
    button, dialog,
    scan: async (code) => { await page.keyboard.type(code); await page.keyboard.press('Enter'); await page.waitForTimeout(200) },
    menu: async (view) => { await button('Menu', { exact: true }).click(); await page.locator('aside.drawer nav').getByRole('button', { name: view }).click() },
    drawer: async () => {
      await till(page).menu('Shift')
      await page.getByText('Expected cash amount').waitFor()
      const text = await page.locator('body').innerText()
      const read = (label) => { const m = text.match(new RegExp(label + '\\s*\\n\\s*(-?)RM ([\\d,.]+)')); assert.ok(m, `no "${label}" on the Shift screen`); return Number((m[1] + m[2]).replace(/,/g, '')) }
      return { start: read('Starting cash'), expected: read('Expected cash amount') }
    },
  }
}

test('two tills in one shop each have their own shift and drawer', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const t = till(page)
  await page.goto(server.url + '/pos.html')
  // another till of the same shop already has a shift open, with RM 50 in its drawer
  await patchDb(page, `db.settings.requireShift = true; db.shifts = db.shifts.filter((x) => x.closedAt); db.shifts.push({ id: 'sh_other', storeId: 'st_1', deviceId: 'OTHER-TILL', openedAt: Date.now() - 3600e3, openedBy: 'e_owner', startCash: 50, moves: [] })`)
  await page.reload()
  await t.button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('2222')

  // this till does not work in the other till's shift: it must open its own
  await page.getByText(/no shift is open on this till/i).waitFor()
  await page.getByLabel(/starting cash/i).fill('100')
  await t.button('OPEN SHIFT').click()
  await t.button('Menu', { exact: true }).waitFor()
  assert.deepEqual(await t.drawer(), { start: 100, expected: 100 })

  // a cash sale lands in this till's drawer only
  await t.menu('Sales')
  await t.scan('9556001000059')
  await t.button(/^CHARGE/).click()
  await t.button(/^PAY CASH/).click()
  await page.getByText('Sale complete').waitFor()
  await t.button(/new sale/i).click()
  assert.deepEqual(await t.drawer(), { start: 100, expected: 121.9 })

  // Back Office sees both tills and each drawer
  await page.waitForTimeout(600)
  const bo = await context.newPage(); bo.setDefaultTimeout(10000)
  await bo.goto(server.url + '/backoffice.html')
  await bo.waitForSelector('.login'); await bo.keyboard.type('1234'); await bo.waitForSelector('.bo-main')
  await bo.locator('select.store-switch').first().selectOption('st_1')
  await bo.evaluate(() => { location.hash = 'shift' })
  await bo.getByText(/2 tills are open at Sini Mart Riana Green/).waitFor()
  await bo.locator('.list-item').filter({ hasText: 'Till OTHER-TILL' }).click()
  await bo.getByText('Expected cash amount').waitFor()
  assert.match(await bo.locator('.bo-main').innerText(), /Expected cash amount\s*\n\s*RM 50\.00/, 'the other till drawer holds its own RM 50')
  await bo.getByRole('button', { name: 'All tills' }).click()
  await bo.locator('.list-item').filter({ hasNotText: 'Till OTHER-TILL' }).first().click()
  await bo.getByText('Expected cash amount').waitFor()
  assert.match(await bo.locator('.bo-main').innerText(), /Expected cash amount\s*\n\s*RM 121\.90/, 'this till drawer holds its start and its sale')
  // Back Office does not open shifts: that is done on the till
  assert.equal(await bo.getByRole('button', { name: 'OPEN SHIFT' }).count(), 0)
  assert.deepEqual(d.errors, [])
  await context.close()
})

test('a shift opened on a till stays with that till when someone else signs in', { timeout: 90000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const t = till(page)
  await page.goto(server.url + '/pos.html')
  await patchDb(page, `db.settings.requireShift = true; db.shifts = db.shifts.filter((x) => x.closedAt)`)
  await page.reload()
  await t.button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')
  await page.getByLabel(/starting cash/i).fill('80')
  await t.button('OPEN SHIFT').click()
  await t.button('Menu', { exact: true }).waitFor()
  // the cashier locks the till; the manager signs in and finds the same shift, not a new one
  await t.menu('Lock')
  await page.waitForSelector('.login'); await page.keyboard.type('2222')
  await t.button('Menu', { exact: true }).waitFor()
  assert.deepEqual(await t.drawer(), { start: 80, expected: 80 })
  await context.close()
})

test('the owner gives a device its shop in Devices and it uses it without asking', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page, context } = d
  const t = till(page)
  await page.goto(server.url + '/pos.html')
  const code = await myCode(page)
  assert.ok(code, 'this device has a code')
  const device0 = { id: code, name: 'Counter 1', createdAt: Date.now(), apps: {}, lastSeen: Date.now() }
  // a new device with a shop set for it never sees the "which shop?" question
  await patchDb(page, `db.devices = [${JSON.stringify({ ...device0, assignedStoreId: 'st_2' })}]`)
  await page.reload()
  await page.waitForSelector('.login')
  assert.match(await page.locator('body').innerText(), /Seri Riana/)
  assert.equal(await page.getByText('Which shop is this device in?').count(), 0)

  // a device already in another shop moves when nobody is signed in and nothing is open
  await patchDb(page, `db.devices = [${JSON.stringify({ ...device0, assignedStoreId: 'st_3' })}]`)
  await page.reload()
  await page.waitForSelector('.login')
  await page.waitForFunction(() => /Hamilton/.test(document.body.innerText))

  // but not in the middle of a shift: it stays until the shift is closed and the till is locked
  await patchDb(page, `db.settings.requireShift = true; db.devices = [${JSON.stringify({ ...device0, assignedStoreId: 'st_1' })}]; db.shifts.push({ id: 'sh_mine', storeId: 'st_3', deviceId: ${JSON.stringify(code)}, openedAt: Date.now() - 1000, openedBy: 'e_owner', startCash: 10, moves: [] })`)
  await page.reload()
  await page.waitForSelector('.login')
  await page.waitForTimeout(800)
  assert.match(await page.locator('body').innerText(), /Hamilton/, 'a till with an open shift is not moved')
  await patchDb(page, `db.shifts.find((x) => x.id === 'sh_mine').closedAt = Date.now()`)
  await page.reload()
  await page.waitForSelector('.login')
  await page.waitForFunction(() => /Riana Green/.test(document.body.innerText))

  // Back Office on the same device starts on that shop too
  const bo = await context.newPage(); bo.setDefaultTimeout(10000)
  await bo.goto(server.url + '/backoffice.html')
  await bo.waitForSelector('.login'); await bo.keyboard.type('1234'); await bo.waitForSelector('.bo-main')
  await bo.waitForFunction(() => document.querySelector('select.store-switch')?.value === 'st_1')
  assert.deepEqual(d.errors, [])
  await context.close()
})
