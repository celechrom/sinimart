// Quotations, invoices and bills in the Back Office: a quotation becomes an invoice (a sale on account) that is paid,
// a bill is paid in cash at the shop, and each prints on an A4 page.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, problems } from './helpers.mjs'
import { serve } from './serve.mjs'

let server, browser
before(async () => { server = await serve(builds.demo); browser = await launch() })
after(async () => { await browser?.close(); await server?.close() })

// what is stored on the device. A change reaches it a moment after the screen shows it, so wait until it is there.
const stored = (page) => page.evaluate(() => new Promise((res) => { const q = indexedDB.open('sinimart-data'); q.onsuccess = () => { const t = q.result.transaction('kv').objectStore('kv').get('db'); t.onsuccess = () => res(t.result) } }))
async function saved(page, ready = () => true) {
  let db
  for (let i = 0; i < 50; i++) { db = await stored(page); if (db && ready(db)) return db; await page.waitForTimeout(100) }
  return db
}

for (const [name, width, height] of [['computer', 1366, 860], ['phone', 390, 844]]) {
  test(`quotation → invoice → paid, and a bill paid at once (${name})`, { timeout: 120000 }, async () => {
    const d = await device(browser, { width, height })
    const { page, context } = d
    await context.addInitScript(() => { window.__printed = []; window.print = () => window.__printed.push(document.getElementById('print-root')?.innerText || '') })
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    const dialog = () => page.locator('.modal').last()
    const found = []
    await page.goto(server.url + '/backoffice.html')
    await page.waitForSelector('.login'); await page.keyboard.type('2222') // a manager
    await page.waitForSelector('.bo-main')
    // the till's shift is open, so cash for the bill has a drawer
    await page.evaluate(() => { location.hash = 'quotes' })
    await button('NEW QUOTATION').click()
    await dialog().getByLabel('Find the customer').fill('aisyah')
    await dialog().locator('.list-item').filter({ hasText: 'Aisyah Rahman' }).first().click()
    await dialog().getByLabel('Add item').fill('9556001000059'); await page.keyboard.press('Enter')
    await dialog().getByLabel(/^Quantity of/).fill('10')
    await dialog().getByLabel(/^Price of/).fill('20')
    await dialog().getByRole('button', { name: 'Other line (delivery, service…)' }).click()
    await dialog().getByLabel('Line description').fill('Delivery')
    await dialog().getByLabel('Price of Delivery').fill('15')
    found.push(...await problems(page, 'new quotation'))
    await button('SAVE QUOTATION').click()
    await dialog().getByText('Q-00001').first().waitFor()
    found.push(...await problems(page, 'quotation'))
    await button('Print / PDF').click(); await page.waitForTimeout(300)
    const printed = await page.evaluate(() => window.__printed.at(-1))
    assert.match(printed, /QUOTATION/); assert.match(printed, /Aisyah Rahman/); assert.match(printed, /RM ?215\.00/)
    // the quotation becomes an invoice: a sale on Aisyah's account
    await button('Make invoice').click()
    await dialog().getByRole('button', { name: 'ISSUE INVOICE' }).click()
    await dialog().getByText('INV-00001').first().waitFor()
    let db = await saved(page, (d) => d.documents.some((x) => x.no === 'INV-00001'))
    const inv = db.documents.find((x) => x.no === 'INV-00001')
    assert.equal(inv.total, 215); assert.equal(inv.status, 'unpaid')
    const sale = db.receipts.find((r) => r.id === inv.receiptId)
    assert.equal(sale.payments[0].type, 'Credit (hutang)')
    assert.equal(db.documents.find((x) => x.no === 'Q-00001').status, 'invoiced')
    await button('Record payment').click()
    await dialog().getByLabel(/^Amount/).fill('215')
    await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
    await dialog().getByRole('button', { name: 'YES, PAID' }).click()
    db = await saved(page, (d) => d.documents.find((x) => x.no === 'INV-00001')?.status === 'paid')
    assert.equal(db.documents.find((x) => x.no === 'INV-00001').status, 'paid')
    await page.keyboard.press('Escape')
    // a bill, paid at once by card
    await page.evaluate(() => { location.hash = 'bills' })
    await button('NEW BILL').click()
    await dialog().getByRole('button', { name: 'Someone not in the list' }).click()
    await dialog().getByLabel('Name', { exact: true }).fill('Kedai Ah Seng')
    await dialog().getByLabel('Add item').fill('9556001000059'); await page.keyboard.press('Enter')
    await button('SAVE BILL').click()
    await dialog().getByText('BILL-00001').first().waitFor()
    await button('Mark paid').click()
    await dialog().getByLabel('Paid by').selectOption('Card')
    await dialog().getByRole('button', { name: 'SAVE', exact: true }).click()
    await dialog().getByRole('button', { name: 'YES, PAID' }).click()
    db = await saved(page, (d) => d.documents.find((x) => x.no === 'BILL-00001')?.status === 'paid')
    const bill = db.documents.find((x) => x.no === 'BILL-00001')
    assert.equal(bill.status, 'paid'); assert.ok(db.receipts.some((r) => r.id === bill.receiptId && r.billNo === 'BILL-00001'))
    found.push(...await problems(page, 'paid bill'))
    await page.keyboard.press('Escape')
    found.push(...await problems(page, 'bills list'))
    assert.deepEqual([...found, ...d.errors], [])
    await context.close()
  })
}

