// Every box for money on every page takes digits the same way (1 2 3 4 5 is 123.45), keeps what was typed, and can be
// emptied; also with the cursor in the middle, and with the way a phone keyboard hands over its keys.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device } from './helpers.mjs'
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

// types into each money box in sight; returns the names of those tried
async function tryAll(page, where, seen) {
  const boxes = page.locator('input[data-money]:visible:not([disabled])')
  for (let i = 0; i < Math.min(await boxes.count(), 12); i++) {
    const box = boxes.nth(i)
    const name = await box.evaluate(
      (e) => e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || e.id || 'money',
    )
    await box.focus()
    await page.keyboard.press('Control+A')
    for (const k of '12345') await page.keyboard.press(k)
    assert.equal(await box.inputValue(), '123.45', `${where}: ${name}`)
    await page.keyboard.press('Backspace')
    assert.equal(await box.inputValue(), '12.34', `${where}: ${name}, one back`)
    // the cursor put in the middle by a finger: the next digit still goes in at the end
    await box.evaluate((e) => e.setSelectionRange(1, 1))
    await page.keyboard.press('5')
    assert.equal(await box.inputValue(), '123.45', `${where}: ${name}, cursor in the middle`)
    await box.evaluate((e) => e.blur())
    assert.equal(await box.inputValue(), '123.45', `${where}: ${name}, after leaving it`)
    seen.add(`${where}: ${name}`)
  }
}

test('Back Office: every money box', { timeout: 240000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 1280, height: 900 })
  page.setDefaultTimeout(5000)
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  const seen = new Set()
  const go = async (id) => {
    await page.evaluate((h) => (location.hash = h), id)
    await page.waitForTimeout(250)
  }
  const leave = async () => {
    for (let i = 0; i < 4 && (await page.locator('.modal, .payscreen').count()); i++) {
      const drop = page.getByRole('button', { name: 'Close without saving' })
      if (await drop.count()) await drop.click()
      else await page.keyboard.press('Escape')
      await page.waitForTimeout(120)
    }
  }
  const press = (name) => page.getByRole('button', { name }).first().click()
  const pages = {
    items: [() => press('ADD ITEM'), () => page.locator('.bo-main tbody tr').nth(1).click()],
    pricing: [() => press('+/- RM'), () => press('Set price')],
    discounts: [() => press(/ADD DISCOUNT/i)],
    promotions: [() => press(/(ADD|NEW) PROMOTION/i)],
    posters: [() => press(/for RM|Buy/i)],
    quotes: [
      async () => {
        await press('NEW QUOTATION')
        await press('Other line (delivery, service…)')
      },
    ],
    expenses: [() => press('Add manually')],
    vouchers: [() => press('FREE VOUCHERS')],
    customers: [() => page.locator('.bo-main tbody tr').first().click()],
    settings: [async () => {}],
    ai: [async () => {}],
  }
  const missed = []
  for (const [id, ways] of Object.entries(pages))
    for (const [n, open] of ways.entries()) {
      await go(id)
      try {
        await open()
      } catch (e) {
        missed.push(`${id} ${n}: ${e.message.split('\n')[0]}`)
      }
      await page.waitForTimeout(250)
      await tryAll(page, id, seen)
      await leave()
    }
  if (process.env.SHOW) console.log([...seen].join('\n'), missed)
  assert.ok(seen.size >= 15, `${seen.size} boxes tried: ${[...seen].join(', ')}`)
  assert.deepEqual(missed, [])
  assert.deepEqual(errors, [])
  await context.close()
})

test('a phone keyboard: keys handed over as text, and as a word being written', { timeout: 60000 }, async () => {
  const { page, context, errors } = await device(browser, { width: 360, height: 740 })
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.locator('.drawer [data-page="shift"]').click()
  const box = page.getByLabel(/starting cash/i)
  await box.click()
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  const cdp = await context.newCDPSession(page)
  for (const k of '5000') await cdp.send('Input.insertText', { text: k })
  assert.equal(await box.inputValue(), '50.00')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  // some keyboards write each digit as a word, and some the whole number as one word that grows
  const word = (text) =>
    cdp.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
  for (const k of '5000') {
    await word(k)
    await cdp.send('Input.insertText', { text: k })
  }
  assert.equal(await box.inputValue(), '50.00', 'a word for each digit')
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Backspace')
  for (const w of ['1', '12', '123', '1234', '12345']) await word(w)
  await cdp.send('Input.insertText', { text: '12345' })
  assert.equal(await box.inputValue(), '123.45', 'one growing word')
  await page.keyboard.press('Control+A')
  for (const w of ['5', '50', '505']) await word(w)
  await cdp.send('Input.insertText', { text: '505' })
  assert.equal(await box.inputValue(), '5.05', 'over a selected amount')
  await word('9')
  await page.getByRole('button', { name: 'OPEN SHIFT' }).waitFor()
  assert.deepEqual(errors, [])
  await context.close()
})
