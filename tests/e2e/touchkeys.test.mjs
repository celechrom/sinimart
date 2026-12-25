// Using the app with a keyboard, a finger and a mouse: the keyboard always shows where it is, things to tap are big
// enough for a finger, a pressed button looks pressed, the pointer becomes a hand over anything that can be clicked,
// a device that asks for less movement gets none, and pictures keep their place while they load.
// Each case here was missing once (anti-slop check 001, Dec 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, patchDb, keyboardMark, tooSmallToTap, pressedLook } from './helpers.mjs'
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

const menu = (page) => page.getByRole('button', { name: 'Menu', exact: true })
async function till(page) {
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await menu(page).waitFor()
}
async function office(page) {
  await page.goto(server.url + '/backoffice.html')
  await page.waitForSelector('.login')
  await page.keyboard.type('1234')
  await page.waitForSelector('.bo-main')
}
const go = async (page, section) => {
  await page.evaluate((h) => {
    location.hash = h
  }, section)
  await page.waitForTimeout(150)
}
// a barcode nothing in the shop has: the till answers with a message that stays until it is closed
const scanUnknown = async (page) => {
  await page.keyboard.type('9990000000017', { delay: 0 })
  await page.keyboard.press('Enter')
  await page.locator('.toast.problem .toast-x').waitFor()
}

test('the keyboard always shows where it is', { timeout: 120000 }, async () => {
  const faint = []
  const mark = async (where, target) => {
    const wrong = await keyboardMark(target.page(), target)
    if (wrong) faint.push(`${where}: ${wrong}`)
  }

  const bo = await device(browser, { width: 1366, height: 768 })
  await office(bo.page)
  await mark('Back Office, the shop picker in the top bar', bo.page.locator('.topbar select.store-switch'))
  await go(bo.page, 'settings')
  await mark('Back Office, an on/off switch in Settings', bo.page.locator('.bo-main label.switch input').first())
  await bo.context.close()

  const { page, context } = await device(browser)
  await page.goto(server.url + '/pos.html')
  await mark('till, a shop on the "Which shop" card', page.getByRole('button', { name: 'Sini Mart Riana Green' }))
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await mark('till, key 1 on the sign-in card', page.locator('.keypad button').filter({ hasText: /^1$/ }))
  await mark('till, the language buttons on the sign-in card', page.locator('.lang-toggle button').first())
  await page.keyboard.type('1234')
  await menu(page).waitFor()
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await mark('till, the search box', page.locator('input.search'))
  await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await page.locator('.ticket .tline').first().click()
  await mark('till, the quantity box of a ticket line', page.locator('.qty-ctl input'))
  await page.keyboard.press('Escape')
  await page.locator('.modal-wrap').waitFor({ state: 'detached' })
  await page.waitForTimeout(50) // the keyboard goes back to the search box after a pop-up closes
  await page.locator('input.search').blur()
  await scanUnknown(page)
  await mark('till, the close button of a message that stays', page.locator('.toast.problem .toast-x'))
  await context.close()

  assert.deepEqual(faint, [])
})

test('on a touch screen every control is big enough for a finger (44 px)', { timeout: 120000 }, async () => {
  const small = []
  const tap = async (where, target) => {
    await target.waitFor()
    const wrong = await tooSmallToTap(target)
    if (wrong) small.push(`${where}: ${wrong}`)
  }

  const bo = await device(browser, { width: 360, height: 740 })
  await office(bo.page)
  await tap('Back Office, the shop picker strip', bo.page.locator('.bo-shopbar select.store-switch'))
  await menu(bo.page).click()
  await bo.page.locator('.bo-nav.open').waitFor()
  await bo.page.waitForTimeout(300)
  await tap('Back Office menu, a main choice', bo.page.locator('.bo-nav .grp-btn').nth(1))
  await tap('Back Office menu, the search box', bo.page.locator('.nav-find input'))
  await bo.page.locator('.bo-nav .grp-btn').nth(1).click()
  await tap('Back Office menu, a page', bo.page.locator('.nav-pages button[data-page]').nth(1))
  await tap('Back Office menu, the way back', bo.page.locator('.nav-back'))
  await bo.page.locator('.nav-pages button[data-page]').first().click()
  await go(bo.page, 'settings')
  await tap('Settings, an on/off switch', bo.page.locator('.bo-main label.switch').first())
  await go(bo.page, 'items')
  await bo.page.getByRole('button', { name: 'ADD ITEM' }).click()
  await tap('Create item, a colour dot', bo.page.locator('.modal button.dot').nth(2))
  await tap(
    'Create item, the camera button beside the barcode',
    bo.page.locator('.modal').getByRole('button', { name: 'Scan with the camera' }).first(),
  )
  await bo.page.keyboard.press('Escape')
  await go(bo.page, 'pricing')
  await tap('Bulk pricing, the tick-box of an item', bo.page.getByLabel(/^Include /).first())
  await go(bo.page, 'roles')
  await bo.page.getByRole('button', { name: 'ADD ROLE' }).click()
  await tap('Create role, a tick-box row', bo.page.locator('.modal label.check').first())
  await bo.page.keyboard.press('Escape')
  await go(bo.page, 'quotes')
  await tap('Quotations, the narrow "All" tab', bo.page.getByRole('tab', { name: 'All', exact: true }))
  await go(bo.page, 'posters')
  await tap('Posters, the tick-box of a shop', bo.page.locator('.posters label', { hasText: 'Sini Mart Riana Green' }))
  await bo.page.getByLabel('Search items').fill('cola')
  await bo.page.locator('.poster-results .list-item').first().click()
  await tap('Posters, the small drop-down on an item row', bo.page.locator('.poster-row select.input.sm').first())
  await go(bo.page, 'ai')
  await tap(
    'AI assistant, the monthly credit box',
    bo.page.locator('label', { hasText: 'Monthly credit' }).locator('input'),
  )
  // on a phone this tick-box has a narrow column of its own, beside the name of the line
  await go(bo.page, 'receive')
  await bo.page.locator('.bo-main').getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await bo.page.getByRole('button', { name: 'Enter manually' }).click()
  await bo.page.getByRole('button', { name: 'Add line' }).click()
  await tap('Receive stock, the tick-box of a line', bo.page.getByLabel('Include this line'))
  await bo.context.close()

  const { page, context } = await device(browser, { width: 360, height: 740 })
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await tap('till sign-in, the language buttons', page.locator('.lang-toggle button').first())
  await page.keyboard.type('1234')
  await menu(page).waitFor()
  await scanUnknown(page)
  await tap('till, the close button of a message that stays', page.locator('.toast.problem .toast-x'))
  await context.close()

  // the tills and the owner's tablet are touch screens too, and wider than a phone
  const tablet = await device(browser, { width: 1024, height: 768, touch: true })
  await office(tablet.page)
  await tap(
    'Back Office on a tablet, the shop picker in the top bar',
    tablet.page.locator('.topbar select.store-switch'),
  )
  await tap('Back Office on a tablet, the Open POS link', tablet.page.locator('.topbar a.applink'))
  await tablet.context.close()
  const counter = await device(browser, { touch: true })
  await till(counter.page)
  await counter.page.getByRole('button', { name: 'Search', exact: true }).click()
  await counter.page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await tap(
    'till on a tablet, a line on the ticket (Remove sits behind it and is as tall as the line)',
    counter.page.locator('.ticket .tline').first(),
  )
  // where shifts are used and none is open, the owner sees a bar across the sales screen that opens one
  await patchDb(counter.page, 'db.settings.requireShift = true; db.shifts = db.shifts.filter((x) => x.closedAt)')
  await counter.page.reload()
  await counter.page.locator('.noshift-bar, .login').first().waitFor()
  if (await counter.page.locator('.login').count()) await counter.page.keyboard.type('1234')
  await tap('till on a tablet, the "No shift open" bar', counter.page.locator('.noshift-bar'))
  await counter.context.close()

  assert.deepEqual(small, [])
})

test('a button that is being pressed looks pressed', { timeout: 120000 }, async () => {
  const dead = []
  const { page, context } = await device(browser)
  const press = async (what, target) => {
    await target.waitFor()
    if (!(await pressedLook(page, target))) dead.push(what)
  }
  await till(page)
  await press('OPEN TICKETS', page.locator('.ticket-actions button').first())
  await press('the Menu button in the top bar', menu(page))
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await press('a category chip', page.locator('.cattabs button').nth(1))
  await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await press('CHARGE', page.locator('.charge'))
  await page.locator('.ticket .tline').first().click()
  await press('Remove in the ticket-line pop-up (a plain button)', page.locator('.modal-foot .btn').first())
  await page.keyboard.press('Escape')
  await page.locator('.modal-wrap').waitFor({ state: 'detached' })
  await page.locator('.charge').click()
  await press('a quick cash amount', page.locator('.quick button').first())
  await press('a payment type', page.locator('.paytypes button').first())
  await press('PAY CASH', page.locator('.payscreen .btn.primary.block'))
  await page.getByRole('button', { name: 'Back' }).click()
  await menu(page).click()
  await press('a page in the till menu', page.locator('aside.drawer nav button[data-page]').nth(1))
  await page.locator('.scrim').click({ position: { x: 1200, y: 700 } })
  await page.evaluate(() => document.documentElement.classList.add('dark'))
  await press('OPEN TICKETS in dark mode', page.locator('.ticket-actions button').first())
  await press('CHARGE in dark mode', page.locator('.charge'))
  await context.close()
  assert.deepEqual(dead, [])
})

test(
  'the pointer becomes a hand over what can be clicked, and a "no entry" sign over what cannot',
  { timeout: 90000 },
  async () => {
    const wrong = []
    const pointer = async (what, target, want = 'pointer') => {
      await target.waitFor()
      const got = await target.evaluate((el) => getComputedStyle(el).cursor)
      if (got !== want) wrong.push(`${what}: ${got}`)
    }

    const bo = await device(browser, { width: 1366, height: 768 })
    await office(bo.page)
    await pointer('a drop-down list', bo.page.locator('.toolbar select.input').first())
    await go(bo.page, 'settings')
    await pointer('an on/off switch', bo.page.locator('.bo-main label.switch').first())
    await go(bo.page, 'customers')
    await bo.page.getByRole('button', { name: 'ADD CUSTOMER' }).click()
    await pointer(
      'the name of a field (a click on it goes into the box)',
      bo.page.locator('.modal .field label').first(),
    )
    await bo.page.keyboard.press('Escape')
    await go(bo.page, 'roles')
    await bo.page.getByRole('button', { name: 'ADD ROLE' }).click()
    await pointer('a tick-box', bo.page.locator('.modal label.check input').first())
    await bo.context.close()

    const { page, context } = await device(browser)
    await till(page)
    await pointer('CHARGE with nothing on the ticket', page.locator('.charge'), 'not-allowed')
    await context.close()
    assert.deepEqual(wrong, [])
  },
)

test('a device that asks for less movement gets pop-ups and menus without animation', { timeout: 90000 }, async () => {
  const moving = []
  const still = async (what, page) =>
    moving.push(
      ...(
        await page.evaluate(() =>
          document
            .getAnimations()
            .filter((a) => a.playState === 'running')
            .map((a) => a.animationName || 'a slide'),
        )
      ).map((x) => `${what}: ${x}`),
    )

  const bo = await device(browser, { width: 1366, height: 768, calm: true })
  await office(bo.page)
  await go(bo.page, 'customers')
  await bo.page.getByRole('button', { name: 'ADD CUSTOMER' }).click()
  await still('a pop-up opening in Back Office', bo.page)
  await bo.page.keyboard.press('Escape')
  await go(bo.page, 'settings')
  await bo.page.locator('.bo-main label.switch').first().click()
  await still('an on/off switch being flipped', bo.page)
  await bo.context.close()

  const phone = await device(browser, { width: 360, height: 740, calm: true })
  await office(phone.page)
  await menu(phone.page).click()
  await still('the Back Office menu opening on a phone', phone.page)
  await phone.context.close()

  const { page, context } = await device(browser, { calm: true })
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await page.waitForSelector('.login')
  await page.keyboard.type('9999')
  await page.getByText('Incorrect PIN').waitFor() // the card shakes from the moment it says so
  await still('the sign-in card after a wrong PIN', page)
  await page.waitForTimeout(400)
  await page.keyboard.type('1234')
  await menu(page).waitFor()
  await menu(page).click()
  await still('the till menu opening', page)
  await page.locator('.scrim').click({ position: { x: 1200, y: 700 } })
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await page.locator('.charge').click()
  await still('the pay screen opening', page)
  await page.getByRole('button', { name: 'Back' }).click()
  await page.locator('input.search').blur()
  await page.keyboard.type('9990000000017', { delay: 0 })
  await page.keyboard.press('Enter')
  await page.locator('.toast').waitFor()
  await still('a message appearing', page)
  await context.close()
  assert.deepEqual(moving, [])
})

test('pictures keep their place while they load', { timeout: 90000 }, async () => {
  const jumps = []
  // the height of the picture's box with the picture, and with the picture not there yet
  const holds = async (what, target) => {
    await target.waitFor()
    const [withIt, without] = await target.evaluate((img) => {
      const a = img.getBoundingClientRect().height
      img.removeAttribute('src')
      img.removeAttribute('srcset')
      return [a, img.getBoundingClientRect().height]
    })
    if (withIt < 10 || Math.abs(withIt - without) > 1)
      jumps.push(`${what}: ${Math.round(withIt)} px with the picture, ${Math.round(without)} px before it arrives`)
  }
  const { page, context } = await device(browser)
  await page.goto(server.url + '/index.html')
  await holds('start page, the mascot', page.locator('.w > img'))
  await page.goto(server.url + '/pos.html')
  await page.getByRole('button', { name: 'Sini Mart Riana Green' }).click()
  await holds('sign-in card, the mascot', page.locator('.login-card img').first())
  await page.keyboard.type('1234')
  await menu(page).waitFor()
  await menu(page).click()
  await holds('till menu, the mascot', page.locator('.drawer-head img'))
  await page.goto(server.url + '/cds.html')
  await page.locator('.cds-side').waitFor()
  await page.evaluate((m) => window.__cds(m), {
    type: 'pay',
    total: 12.5,
    currency: 'RM',
    qrText:
      '00020101021126580014A000000615000101065887340208SINIMART5204541153034585802MY5909SINI MART6006KAJANG6304ABCD',
    look: { theme: 'off', promo: '' },
    at: Date.now(),
  })
  await holds('customer screen, the DuitNow QR', page.locator('img.cds-qr'))
  await context.close()
  assert.deepEqual(jumps, [])
})
