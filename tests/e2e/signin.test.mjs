// 13 Dec 2026: "Disconnect this device" on one iPhone ended the cloud sign-in of every till (they all use the owner's
// one account). The tills kept selling but nothing reached the cloud, and the only way back was Disconnect, which
// throws away the changes waiting for the cloud. (Unit tests: tests/unit/signedOut.test.mjs.)
// Now a signed-out till keeps selling and says so; the owner signs in again on it from the PIN screen, the menu or the
// bar; the sales that waited go up and nothing on the till is replaced. Disconnect signs out this device only and says
// what it would throw away.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, storedDb, problems } from './helpers.mjs'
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

test(
  'a till signed out of the cloud keeps selling, and the sales that waited go up once the owner signs in again',
  { timeout: 120000 },
  async () => {
    const { page, context, errors } = await device(browser, { width: 1280, height: 800 })
    await context.addInitScript(fakeCloud)
    const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
    const scan = async (code) => {
      await page.keyboard.type(code)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(200)
    }
    const sale = async () => {
      await scan('9556001000059')
      await button(/^CHARGE/).click()
      await button(/^PAY CASH/).click()
      await page.getByText('Sale complete').waitFor()
      await button(/new sale/i).click()
    }
    const sentReceipts = () =>
      page.evaluate(() => window.__cloud.sent.filter((r) => r.coll === 'receipts').map((r) => r.id))

    await page.goto(server.url + '/pos.html')
    await button('Sini Mart Riana Green').click()
    await page.waitForSelector('.login')
    await page.keyboard.type('1234')
    await button('Menu', { exact: true }).waitFor()

    // signed in: a sale goes straight up
    await sale()
    await page.waitForFunction(() => window.__cloud.sent.some((r) => r.coll === 'receipts'))
    const first = await sentReceipts()
    assert.equal(first.length, 1)

    // the owner's account is signed out somewhere else: this till's sign-in ends while it runs
    await page.evaluate(() => {
      window.__cloud.session = null
      for (const f of window.__cloud.listeners) f('SIGNED_OUT', null)
    })
    const bar = page.locator('.cloud-out-bar')
    await bar.waitFor()
    // selling goes on, and the sale waits on the till
    await sale()
    await page.waitForTimeout(800)
    assert.deepEqual(await sentReceipts(), first, 'nothing is sent while signed out')
    assert.match(await bar.innerText(), /signed out\.\s*\d+ changes? kept on it/i)
    assert.deepEqual(await problems(page, 'till signed out of the cloud'), [])

    // the PIN screen, where a till waits, offers Sign in again (no PIN needed: it takes the owner's cloud password).
    // A small till from here on (Sunmi V3: 360 px wide), where the form was once squeezed into narrow columns.
    await button('Menu', { exact: true }).click()
    await page.locator('aside.drawer nav').getByRole('button', { name: /lock/i }).click()
    await page.waitForSelector('.login')
    await page.setViewportSize({ width: 360, height: 740 })
    await button(/signed out of the cloud: sign in again/i).click()
    const win = page.locator('.modal').last()
    await page.getByText('Sign in to the cloud again').waitFor()
    assert.match(
      await win.innerText(),
      /This device was signed out of the cloud\.[\s\S]*\d+ changes? (is|are) kept on this device/,
    )
    assert.deepEqual(await problems(page, 'Sign in to the cloud again'), [])
    // readable on the small till: the email, the password and the button each take the full width, one under the other
    const box = async (l) => await l.boundingBox()
    const [mail, pass, go] = [
      await box(win.getByLabel('Email')),
      await box(win.getByLabel('Password', { exact: true })),
      await box(win.getByRole('button', { name: 'SIGN IN AGAIN' })),
    ]
    for (const b of [mail, pass, go])
      assert.ok(b.width >= 260, `full width on a 360 px till (${Math.round(b.width)} px)`)
    assert.ok(pass.y >= mail.y + mail.height && go.y >= pass.y + pass.height, 'one under the other')
    assert.equal(await win.getByLabel('Email').inputValue(), 'owner@sinimart.test', 'the email is filled in')
    // the password can be shown to check what was typed
    await win.getByLabel('Password', { exact: true }).fill('typed-on-a-till')
    assert.equal(await win.getByLabel('Password', { exact: true }).getAttribute('type'), 'password')
    await win.getByLabel('Show password').check()
    assert.equal(await win.getByLabel('Password', { exact: true }).getAttribute('type'), 'text')

    // Disconnect says what it would throw away; Cancel keeps everything
    await win.getByRole('button', { name: /disconnect this device/i }).click()
    const ask = page.locator('.modal').last()
    assert.match(
      await ask.innerText(),
      /not reached the cloud yet[\s\S]*will never reach the cloud[\s\S]*Sign in again instead/,
    )
    await ask.getByRole('button', { name: 'Cancel' }).click()

    // a wrong password changes nothing
    await win.getByLabel('Password', { exact: true }).fill('wrong-pass')
    await win.getByRole('button', { name: 'SIGN IN AGAIN' }).click()
    await win.getByText(/Wrong email or password\. Tick Show password/).waitFor()
    assert.deepEqual(await sentReceipts(), first)

    // the owner's password: the sale that waited goes up, the window closes and the bar goes away
    await win.getByLabel('Password', { exact: true }).fill('owner-pass-1')
    await win.getByRole('button', { name: 'SIGN IN AGAIN' }).click()
    await page.waitForFunction(() => window.__cloud.sent.filter((r) => r.coll === 'receipts').length >= 2)
    await page.locator('.modal').waitFor({ state: 'detached' })
    await bar.waitFor({ state: 'detached' })
    const sent = await sentReceipts()
    assert.equal(new Set(sent).size, 2)
    // nothing on the till was replaced: both sales are still in its own data
    const mine = (await storedDb(page)).receipts.map((r) => r.id)
    for (const id of sent) assert.ok(mine.includes(id), `sale ${id} is still on the till`)
    // and nobody was signed out along the way
    assert.deepEqual(await page.evaluate(() => window.__cloud.signOuts), [])

    // a sale made now goes straight up again (back on the big till screen)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.keyboard.type('1234')
    await button('Menu', { exact: true }).waitFor()
    await sale()
    await page.waitForFunction(() => window.__cloud.sent.filter((r) => r.coll === 'receipts').length >= 3)
    assert.deepEqual(errors, [])
  },
)

test('Disconnect this device signs out this device only', { timeout: 60000 }, async () => {
  const { page, context } = await device(browser, { width: 1280, height: 800 })
  await context.addInitScript(fakeCloud)
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
  await page.evaluate(() => {
    location.hash = 'settings'
  })
  await page.getByRole('tab', { name: 'Cloud & data' }).click()
  await page.getByText(/Connected to Sini Mart cloud/).waitFor()
  await page.waitForFunction(() => window.__cloud.sent.length > 0)
  await page.getByRole('button', { name: /disconnect this device/i }).click()
  const ask = page.locator('.modal').last()
  assert.match(await ask.innerText(), /Only this device stops syncing; the other devices stay signed in/)
  await ask.getByRole('button', { name: 'OK' }).click()
  await page.waitForFunction(() => window.__cloud.signOuts.length > 0)
  assert.deepEqual(await page.evaluate(() => window.__cloud.signOuts), [{ scope: 'local' }])
})
