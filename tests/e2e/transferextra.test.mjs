// More arrived than the sending shop recorded (sent 5, 6 in the box): the receiving shop is asked to confirm, gets all 6,
// and the extra 1 comes off the sending shop's stock. Less arriving still works as before.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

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
const readDb = (page, pick) => page.evaluate(async (pick) => {
  await new Promise((r) => setTimeout(r, 600))
  const d = await new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const db = await new Promise((r) => { const q = d.transaction('kv').objectStore('kv').get('db'); q.onsuccess = () => r(q.result) })
  d.close()
  return new Function('db', 'return ' + pick)(db)
}, pick)

test('more arrived than was sent: the extra is taken off the sending shop', { timeout: 120000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 360, height: 740 })
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const dialog = () => page.locator('.modal').last()
  const found = []

  await page.goto(server.url + '/pos.html')
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login'); await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  // Seri Riana sent 5 Mineral Water to Riana Green (its stock already went down by 5 when it was sent)
  await patchDb(page, `const it = db.items.find((i) => i.id === 'i_1001'); db.transfers.push({ id: 'to_x', no: 'TO-9001', from: 'st_2', to: 'st_1', note: '', lines: [{ itemId: 'i_1001', qty: 5, received: 0 }], status: 'in_transit', createdAt: Date.now(), createdBy: db.employees[0].id })`)
  await page.reload()
  await page.waitForSelector('.login, [aria-label="Menu"]')
  if (await page.locator('.login').count()) await page.keyboard.type('1111')
  await button('Menu', { exact: true }).waitFor()
  const stock = (store) => readDb(page, `db.stockMoves.filter((m) => m.itemId === 'i_1001' && m.storeId === '${store}').reduce((a, m) => a + m.qty, 0)`)
  const [here0, there0] = [await stock('st_1'), await stock('st_2')]

  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Transfer stock' }).click()
  await page.locator('tr, .tbl-card, .list-item', { hasText: 'TO-9001' }).first().getByRole('button', { name: 'Receive' }).click()
  const box = dialog().getByLabel('Arrived')
  await box.fill('6')
  // 6 is no longer refused, and the screen says where the extra comes from
  await dialog().getByText(/\+1 more than sent — taken off Sini Mart Seri Riana/).waitFor()
  assert.equal(await dialog().getByRole('button', { name: 'RECEIVE' }).isDisabled(), false)
  found.push(...await problems(page, 'receive more than sent'))
  await dialog().getByRole('button', { name: 'RECEIVE' }).click()
  await page.getByText(/1 unit more than sent/).waitFor()
  await page.getByRole('button', { name: /YES, RECEIVED MORE/i }).click()
  await page.getByText(/the extra was taken off the sending shop/).first().waitFor()

  assert.equal(await stock('st_1'), here0 + 6, 'Riana Green gets everything that arrived')
  assert.equal(await stock('st_2'), there0 - 1, 'Seri Riana is down by the extra 1')
  const after = await readDb(page, `({ to: db.transfers.find((t) => t.no === 'TO-9001'), audit: (db.auditLog || []).filter((a) => a.type === 'transfer_extra').map((a) => a.detail), moves: db.stockMoves.filter((m) => m.reason === 'Transfer extra').map((m) => [m.storeId, m.qty]) })`)
  assert.equal(after.to.status, 'received')
  assert.equal(after.to.lines[0].received, 6)
  assert.deepEqual(after.moves, [['st_2', -1]])
  assert.equal(after.audit.length, 1)
  assert.match(after.audit[0], /TO-9001: 6 × Mineral Water 1\.5L arrived, 5 sent — 1 taken off Sini Mart Seri Riana/i)

  // arriving short still asks about what is missing, as before
  await patchDb(page, `db.transfers.push({ id: 'to_y', no: 'TO-9002', from: 'st_2', to: 'st_1', note: '', lines: [{ itemId: 'i_1001', qty: 5, received: 0 }], status: 'in_transit', createdAt: Date.now() + 1000, createdBy: db.employees[0].id })`)
  await page.reload()
  await page.waitForSelector('.login, [aria-label="Menu"]')
  if (await page.locator('.login').count()) await page.keyboard.type('1111')
  await button('Menu', { exact: true }).click()
  await page.locator('aside.drawer nav').getByRole('button', { name: 'Transfer stock' }).click()
  await page.locator('tr, .tbl-card, .list-item', { hasText: 'TO-9002' }).first().getByRole('button', { name: 'Receive' }).click()
  await dialog().getByLabel('Arrived').fill('4')
  await dialog().getByRole('button', { name: 'RECEIVE' }).click()
  await page.getByText(/1 unit missing/).waitFor()
  assert.deepEqual(found, [])
  assert.deepEqual(errors, [])
  await context.close()
})
