// Transfer stock on the POS: a cashier sends stock from their own shop to another shop, and the other shop's till
// receives it. The cashier can't send from another shop, can't receive at the wrong end, and the owner can turn it off.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

const IDB = `const open = () => new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })`
// change the shop data stored on this device, then the page reads it afresh
const patchDb = (page, body) => page.evaluate(async ([body, IDB]) => {
  const open = new Function(IDB + '; return open')()
  for (let i = 0; i < 50; i++) { const d = await open(); const has = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(!!q.result) }); d.close(); if (has) break; await new Promise((r) => setTimeout(r, 100)) }
  const d = await open()
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  new Function('db', body)(db)
  db._stamp = 'patched' + Math.random()
  await new Promise((r) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(db, 'db'); t.oncomplete = r })
  d.close()
}, [body, IDB])
const readDb = (page, pick) => page.evaluate(async ([pick, IDB]) => {
  const open = new Function(IDB + '; return open')()
  const d = await open()
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  d.close()
  return new Function('db', 'return ' + pick)(db)
}, [pick, IDB])

const ISOTONIC = '9556001000035'

test('a cashier sends stock to another shop and that shop receives it', { timeout: 180000 }, async () => {
  const { page, context } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const drawerButton = (n) => page.locator('aside.drawer nav').getByRole('button', { name: n })
  const login = async (pin) => {
    // a reload may keep the person signed in; otherwise type the PIN
    await page.waitForSelector('.login, [aria-label="Menu"]')
    if (await page.locator('.login').count()) await page.keyboard.type(pin)
    await button('Menu', { exact: true }).waitFor()
    if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('0'); await button('OPEN SHIFT').click() }
  }
  const goTransfers = async () => { await button('Menu', { exact: true }).click(); await drawerButton('Transfer stock').click(); await page.locator('.toolbar').getByRole('button', { name: 'NEW TRANSFER' }).waitFor() }
  const stockAt = (store) => readDb(page, `db.stockMoves.filter((m) => m.itemId === db.items.find((i) => i.barcode === '${ISOTONIC}').id && m.storeId === '${store}').reduce((a, m) => a + m.qty, 0)`)

  // ---- the owner can turn it off for cashiers ----
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await patchDb(page, `db.roles.find((r) => r.id === 'r_cashier').posPerms.transfers = false`)
  await page.reload()
  await login('1111')
  await button('Menu', { exact: true }).click()
  await drawerButton('Receive stock').waitFor()
  assert.equal(await drawerButton('Transfer stock').count(), 0, 'no Transfer stock without the permission')
  await page.keyboard.press('Escape')
  await patchDb(page, `db.roles.find((r) => r.id === 'r_cashier').posPerms.transfers = true`)
  await page.reload()
  await login('1111')

  // ---- send from Riana Green ----
  await goTransfers()
  const found = []
  found.push(...await problems(page, 'Transfer stock'))
  await page.locator('.toolbar').getByRole('button', { name: 'NEW TRANSFER' }).click()
  const from = dialog().getByLabel('From shop')
  assert.equal(await from.isDisabled(), true, 'the cashier can only send from this shop')
  assert.match(await from.locator('option:checked').innerText(), /Riana Green/)
  await dialog().getByLabel('To shop').selectOption({ label: 'Sini Mart Seri Riana' })
  const before1 = await stockAt('st_1'), before2 = await stockAt('st_2')
  await dialog().getByLabel(/Add item/).fill(ISOTONIC); await page.keyboard.press('Enter')
  await dialog().getByLabel(/^Send /).fill('2')
  found.push(...await problems(page, 'new transfer'))
  await dialog().getByRole('button', { name: 'SEND' }).click()
  await button('SEND', { exact: true }).last().click() // "Send 2 units?"
  await page.getByText('Transfer sent').waitFor()
  const row = page.locator('tr', { hasText: /TO-/ }).first()
  await row.getByText('In transit').waitFor()
  assert.equal(await row.getByRole('button', { name: 'Receive' }).count(), 0, 'the sending shop cannot receive its own transfer')
  assert.equal(await row.getByRole('button', { name: /Cancel/ }).count(), 1, 'the sending shop can still cancel it')
  assert.equal(await stockAt('st_1'), before1 - 2, 'the stock left Riana Green')
  assert.equal(await stockAt('st_2'), before2, 'Seri Riana has not got it yet')

  // ---- the other shop's till (a till only moves to its new shop when nobody is signed in and no shift is open) ----
  await button('Menu', { exact: true }).click(); await drawerButton(/Lock/).click(); await page.waitForSelector('.login')
  // the code this device calls itself (kept next to the cloud settings)
  const code = await page.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (v && typeof v.device === 'string') return v.device } catch { /* */ } } return null })
  assert.ok(code, 'this device has a code')
  await patchDb(page, `db.shifts.forEach((s) => { s.closedAt = s.closedAt || Date.now() }); db.devices = [{ id: ${JSON.stringify(code)}, name: 'Counter 2', createdAt: Date.now(), apps: {}, lastSeen: Date.now(), assignedStoreId: 'st_2' }]`)
  await page.reload()
  await page.waitForFunction(() => /Seri Riana/.test(document.body.innerText))
  await login('1111')
  await button('Menu', { exact: true }).click()
  assert.equal(await drawerButton('Transfer stock').locator('.nav-count').innerText(), '1', 'the menu counts transfers on their way here')
  await drawerButton('Transfer stock').click()
  const row2 = page.locator('tr', { hasText: /TO-/ }).first()
  await row2.getByText('In transit').waitFor()
  assert.equal(await row2.getByRole('button', { name: /Cancel/ }).count(), 0, 'only the sending shop can cancel')
  await row2.getByRole('button', { name: 'Receive' }).click()
  found.push(...await problems(page, 'receive transfer'))
  await dialog().getByRole('button', { name: 'RECEIVE' }).click()
  await page.getByText('Transfer received').first().waitFor()
  await page.locator('tr', { hasText: /TO-/ }).first().getByText('Received', { exact: true }).waitFor()
  assert.equal(await stockAt('st_2'), before2 + 2, 'the stock arrived at Seri Riana')
  assert.equal(await stockAt('st_1'), before1 - 2, 'Riana Green stays down by what it sent')
  await button('Menu', { exact: true }).click()
  assert.equal(await drawerButton('Transfer stock').locator('.nav-count').count(), 0, 'nothing left on its way')
  assert.deepEqual(found, [])
  await context.close()
})

test('Transfer stock fits a phone', { timeout: 120000 }, async () => {
  const { page, context } = await device(browser, { width: 360, height: 740 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('0'); await button('OPEN SHIFT').click() }
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Transfer stock' }).click()
  await page.locator('.toolbar').getByRole('button', { name: 'NEW TRANSFER' }).click()
  const found = await problems(page, 'new transfer on a phone')
  assert.deepEqual(found, [])
  await context.close()
})

test('a shop asks another shop for stock; that shop sends less, and declines another request', { timeout: 180000 }, async () => {
  const { page, context } = await device(browser, { width: 1280, height: 800 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const drawerButton = (n) => page.locator('aside.drawer nav').getByRole('button', { name: n })
  const login = async (pin) => {
    await page.waitForSelector('.login, [aria-label="Menu"]')
    if (await page.locator('.login').count()) await page.keyboard.type(pin)
    await button('Menu', { exact: true }).waitFor()
    if (await button('OPEN SHIFT').count()) { await page.getByLabel(/starting cash/i).fill('0'); await button('OPEN SHIFT').click() }
  }
  const goTransfers = async () => { await button('Menu', { exact: true }).click(); await drawerButton('Transfer stock').click(); await page.locator('.toolbar').getByRole('button', { name: 'NEW TRANSFER' }).waitFor() }
  const stockAt = (store) => readDb(page, `db.stockMoves.filter((m) => m.itemId === db.items.find((i) => i.barcode === '${ISOTONIC}').id && m.storeId === '${store}').reduce((a, m) => a + m.qty, 0)`)
  const found = []

  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await patchDb(page, `const it = db.items.find((i) => i.barcode === '${ISOTONIC}'); it.stockBy.st_2 = (it.stockBy.st_2 || 0) + 10; db.stockMoves.push({ id: 'm_req1', date: Date.now(), itemId: it.id, storeId: 'st_2', qty: 10, reason: 'Receive items', note: '' })`)
  await page.reload()
  await login('1111')

  // ---- Riana Green asks Seri Riana for 3 ----
  await goTransfers()
  await page.locator('.toolbar').getByRole('button', { name: 'REQUEST STOCK' }).click()
  assert.equal(await dialog().getByLabel('Deliver to').isDisabled(), true, 'a till can only ask for stock to be delivered to its own shop')
  await dialog().getByLabel('Ask shop').selectOption({ label: 'Sini Mart Seri Riana' })
  await dialog().getByLabel(/Add item/).fill(ISOTONIC); await page.keyboard.press('Enter')
  await dialog().getByLabel(/^Ask for /).fill('3')
  found.push(...await problems(page, 'request stock'))
  const s1 = await stockAt('st_1'), s2 = await stockAt('st_2')
  await dialog().getByRole('button', { name: 'SEND REQUEST' }).click()
  await page.getByText('Request sent').waitFor()
  const asked = page.locator('tr', { hasText: /RQ-/ }).first()
  await asked.getByText('Requested', { exact: true }).waitFor()
  assert.equal(await asked.getByRole('button', { name: 'Send', exact: true }).count(), 0, 'the asking shop cannot send its own request')
  assert.equal(await asked.getByRole('button', { name: 'Cancel request' }).count(), 1)
  assert.equal(await stockAt('st_1'), s1); assert.equal(await stockAt('st_2'), s2, 'a request moves no stock')

  // ---- Seri Riana's till sees it, sends 2 of the 3 ----
  await button('Menu', { exact: true }).click(); await drawerButton(/Lock/).click(); await page.waitForSelector('.login')
  const code = await page.evaluate(() => { for (const k of Object.keys(localStorage)) { try { const v = JSON.parse(localStorage.getItem(k)); if (v && typeof v.device === 'string') return v.device } catch { /* */ } } return null })
  await patchDb(page, `db.shifts.forEach((s) => { s.closedAt = s.closedAt || Date.now() }); db.devices = [{ id: ${JSON.stringify(code)}, name: 'Counter 2', createdAt: Date.now(), apps: {}, lastSeen: Date.now(), assignedStoreId: 'st_2' }]`)
  await page.reload()
  await page.waitForFunction(() => /Seri Riana/.test(document.body.innerText))
  await login('1111')
  await button('Menu', { exact: true }).click()
  assert.equal(await drawerButton('Transfer stock').locator('.nav-count').innerText(), '1', 'the menu counts requests waiting for this shop')
  await drawerButton('Transfer stock').click()
  const row = page.locator('tr', { hasText: /RQ-/ }).first()
  assert.equal(await row.getByRole('button', { name: 'Cancel request' }).count(), 0, 'only the asking shop can take a request back')
  await row.getByRole('button', { name: 'Send', exact: true }).click()
  assert.equal(await dialog().getByLabel(/^Send /).inputValue(), '3', 'the asked quantity is filled in')
  assert.equal(await dialog().getByLabel('From shop').isDisabled(), true)
  await dialog().getByLabel(/^Send /).fill('2')
  found.push(...await problems(page, 'send requested stock'))
  await dialog().getByRole('button', { name: 'SEND', exact: true }).click()
  await button('SEND', { exact: true }).last().click()
  await page.getByText('Transfer sent').waitFor()
  const sent = page.locator('tr', { hasText: /TO-/ }).first()
  await sent.getByText('In transit').waitFor()
  assert.equal(await page.locator('tr', { hasText: /RQ-/ }).count(), 0, 'the request became the transfer')
  assert.equal(await stockAt('st_2'), s2 - 2, 'Seri Riana sent 2')

  // ---- a second request is declined ----
  await patchDb(page, `const it = db.items.find((i) => i.barcode === '${ISOTONIC}'); db.transfers.push({ id: 'to_req2', no: 'RQ-0002', from: 'st_2', to: 'st_1', note: '', lines: [{ itemId: it.id, qty: 4, received: 0 }], status: 'requested', createdAt: Date.now(), createdBy: 'e_owner' })`)
  await page.reload(); await login('1111'); await goTransfers()
  const second = page.locator('tr', { hasText: 'RQ-0002' })
  await second.getByRole('button', { name: 'Decline' }).click()
  await button('DECLINE', { exact: true }).last().click()
  await second.getByText('Declined', { exact: true }).waitFor()
  assert.equal(await stockAt('st_2'), s2 - 2, 'declining moves no stock')
  assert.deepEqual(found, [])
  await context.close()
})
