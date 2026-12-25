// Everything can be reached, read and understood: rows open from the keyboard, pop-ups hold the keyboard, every
// screen has its heading, chart amounts show without a mouse, nothing is cut off on a small phone, every box has a
// name, and an empty page says what to do next. Each case here was missing once (anti-slop check 001, Dec 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, patchDb } from './helpers.mjs'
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
  await page.waitForTimeout(200)
}
async function reopen(page, change, ready) {
  await patchDb(page, change)
  await page.reload()
  await page
    .locator(ready + ', .login')
    .first()
    .waitFor()
  if (await page.locator('.login').count()) await page.keyboard.type('1234')
  await page.locator(ready).first().waitFor()
}
// where the keyboard is now, in words
// true once this control has the keyboard; false if it still has not after a second
const hasKeyboardSoon = (control) =>
  control.evaluate(
    (el) =>
      new Promise((done) => {
        const t0 = Date.now()
        const look = () =>
          el === document.activeElement ? done(true) : Date.now() - t0 > 1000 ? done(false) : setTimeout(look, 20)
        look()
      }),
  )
const focusIs = (page) =>
  page.evaluate(() => {
    const a = document.activeElement
    return a
      ? a.tagName.toLowerCase() +
          (a.className ? '.' + String(a.className).split(' ')[0] : '') +
          ' "' +
          (a.getAttribute('aria-label') || a.textContent || '').trim().slice(0, 30) +
          '"'
      : 'nothing'
  })

test('every row that opens a record can be reached with Tab and opened with Enter', { timeout: 180000 }, async () => {
  const wrong = []
  const { page, context } = await device(browser, { width: 1366, height: 768 })
  await office(page)
  for (const p of ['items', 'categories', 'discounts', 'customers', 'employees', 'suppliers', 'shops', 'roles']) {
    await go(page, p)
    await page.locator('.bo-main').click({ position: { x: 5, y: 5 } })
    let n = 0
    while (
      n < 90 &&
      !(await page.evaluate(
        () => !!document.activeElement?.matches('.bo-main tbody tr[role=button], .bo-main tbody .row-open'),
      ))
    ) {
      await page.keyboard.press('Tab')
      n++
    }
    if (n >= 90) {
      wrong.push(`${p}: Tab never reaches a row`)
      continue
    }
    await page.keyboard.press('Enter')
    if (
      !(await page
        .locator('.modal')
        .first()
        .isVisible()
        .catch(() => false))
    )
      await page.waitForTimeout(300)
    if (!(await page.locator('.modal').count())) wrong.push(`${p}: Enter on a row opens nothing`)
    else {
      await page.keyboard.press('Escape')
      await page.locator('.modal').waitFor({ state: 'detached' })
    }
  }
  // everything else that answers a click is a button the keyboard can reach
  const loose = async (where, scope = 'body') => {
    for (const x of await page.evaluate(
      (scope) =>
        [
          ...document
            .querySelector(scope)
            .querySelectorAll('tr.click, .list-item, .kpi, .sync-dot, .ie-photo > div, th'),
        ]
          .filter((el) => {
            if (!el.getBoundingClientRect().width) return false
            if (el.matches('th')) return getComputedStyle(el).cursor === 'pointer' && !el.querySelector('button')
            if (el.matches('.kpi') && getComputedStyle(el).cursor !== 'pointer') return false
            if (el.tagName === 'TR' && !el.matches('.click')) return false
            return !(el.matches('button, a[href]') || (el.getAttribute('role') === 'button' && el.tabIndex >= 0))
          })
          .map((el) => el.className || el.tagName),
      scope,
    ))
      wrong.push(`${where}: ${x} is clicked but is not a button`)
  }
  for (const p of [
    'dashboard',
    'salesbyitem',
    'receipts',
    'promotions',
    'vouchers',
    'purchase',
    'timeclock',
    'credit',
    'settings',
  ]) {
    await go(page, p)
    await loose(p)
  }
  await go(page, 'items')
  await page.getByRole('button', { name: 'ADD ITEM' }).click()
  await loose('Create item', '.modal')
  await context.close()
  assert.deepEqual(wrong, [])
})

test('a pop-up holds the keyboard while it is open and gives it back when it closes', { timeout: 90000 }, async () => {
  const wrong = []
  const { page, context } = await device(browser, { width: 1366, height: 768 })
  await office(page)
  await go(page, 'customers')
  const add = page.getByRole('button', { name: 'ADD CUSTOMER' })
  await add.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'New customer' })
  if (!(await dialog.count())) wrong.push('the pop-up is not announced as a dialog named "New customer"')
  else if ((await dialog.getAttribute('aria-modal')) !== 'true')
    wrong.push('the dialog does not say that the page behind is off limits')
  for (let i = 0; i < 40; i++) {
    if (!(await page.evaluate(() => !!document.activeElement?.closest('.modal')))) {
      wrong.push(`Tab ${i} leaves the pop-up: ${await focusIs(page)}`)
      break
    }
    await page.keyboard.press('Tab')
  }
  await page.keyboard.press('Escape')
  await page.locator('.modal').waitFor({ state: 'detached' })
  // the keyboard goes back a moment after the pop-up has gone (the app waits for the page to settle first)
  if (!(await hasKeyboardSoon(add)))
    wrong.push(`after closing, the keyboard is on ${await focusIs(page)}, not ADD CUSTOMER`)
  // a pop-up with no box in it: the keyboard still goes in
  await go(page, 'receipts')
  await page.getByRole('button', { name: '30 days' }).click()
  const row = page.locator('.bo-main tbody tr.click').first()
  await row.focus()
  await page.keyboard.press('Enter')
  await page.locator('.modal').waitFor()
  if (!(await page.evaluate(() => !!document.activeElement?.closest('.modal'))))
    wrong.push(`a receipt opens but the keyboard stays on ${await focusIs(page)}`)
  await context.close()
  assert.deepEqual(wrong, [])
})

test(
  'Escape closes the menus and goes back from the pay screen; a closed phone menu takes no Tab',
  { timeout: 120000 },
  async () => {
    const wrong = []
    const { page, context } = await device(browser)
    await till(page)
    await menu(page).click()
    await page.locator('aside.drawer').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    if (await page.locator('aside.drawer').count()) {
      wrong.push('the till menu stays open on Escape')
      await page.locator('.scrim').click({ position: { x: 1200, y: 700 } })
    }
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
    await page.locator('.charge').click()
    await page.locator('.payscreen').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    if (await page.locator('.payscreen').count()) wrong.push('Escape does not go back from the pay screen')
    else if (!(await page.locator('.ticket .tline').count()))
      wrong.push('going back from the pay screen lost the ticket')
    await context.close()

    const phone = await device(browser, { width: 360, height: 740 })
    await office(phone.page)
    await menu(phone.page).click()
    await phone.page.locator('.bo-nav.open').waitFor()
    await phone.page.keyboard.press('Escape')
    await phone.page.waitForTimeout(300)
    if (await phone.page.locator('.bo-nav.open').count())
      wrong.push('the Back Office menu on a phone stays open on Escape')
    await menu(phone.page).focus()
    for (let i = 0; i < 25; i++) {
      await phone.page.keyboard.press('Tab')
      if (await phone.page.evaluate(() => !!document.activeElement?.closest('.bo-nav'))) {
        wrong.push(`Tab ${i + 1} goes into the closed menu: ${await focusIs(phone.page)}`)
        break
      }
    }
    await phone.context.close()
    assert.deepEqual(wrong, [])
  },
)

test('every screen has one main heading, a header and a main area', { timeout: 90000 }, async () => {
  const wrong = []
  const look = async (page, where, title) => {
    const s = await page.evaluate(() => ({
      h1: [...document.querySelectorAll('h1')].map((h) => h.textContent.trim()),
      header: !!document.querySelector('header .topbar, header.topbar, [role=banner] .topbar, .topbar[role=banner]'),
      main: document.querySelectorAll('main').length,
    }))
    if (s.h1.length !== 1 || s.h1[0] !== title)
      wrong.push(`${where}: main headings ${JSON.stringify(s.h1)}, wanted ["${title}"]`)
    if (!s.header) wrong.push(`${where}: the top bar is not marked as the header`)
    if (s.main !== 1) wrong.push(`${where}: ${s.main} main areas`)
  }
  const { page, context } = await device(browser, { width: 1366, height: 768 })
  await office(page)
  await look(page, 'Back Office, Sales summary', 'Sales summary')
  await go(page, 'customers')
  await look(page, 'Back Office, Customers', 'Customers')
  await context.close()
  const t = await device(browser)
  await till(t.page)
  await look(t.page, 'till, sales screen', 'Sales')
  await menu(t.page).click()
  await t.page.locator('aside.drawer nav button[data-page="receipts"]').click()
  await look(t.page, 'till, Receipts', 'Receipts')
  await t.context.close()
  assert.deepEqual(wrong, [])
})

test('the amount of a day on the sales chart shows on a tap and from the keyboard', { timeout: 90000 }, async () => {
  const wrong = []
  const tap = await device(browser, { width: 1024, height: 768, touch: true })
  await office(tap.page)
  await tap.page.getByRole('button', { name: '7 days' }).click()
  const bar = tap.page.locator('.bo-main svg [data-bar]').last()
  if (!(await bar.count())) wrong.push('the chart has no bar to tap')
  else {
    await bar.tap()
    await tap.page.waitForTimeout(150)
    const tip = await tap.page
      .locator('.chart-tip')
      .textContent()
      .catch(() => '')
    if (!/RM/.test(tip || '')) wrong.push(`a tap on a bar shows "${tip}"`)
  }
  await tap.context.close()
  const kb = await device(browser, { width: 1366, height: 768 })
  await office(kb.page)
  await kb.page.getByRole('button', { name: '7 days' }).click()
  let n = 0
  while (n < 80 && !(await kb.page.evaluate(() => !!document.activeElement?.closest('svg')))) {
    await kb.page.keyboard.press('Tab')
    n++
  }
  if (n >= 80) wrong.push('Tab never reaches the chart')
  else {
    const tip = await kb.page
      .locator('.chart-tip')
      .textContent()
      .catch(() => '')
    const said = await kb.page.evaluate(() => document.activeElement.getAttribute('aria-label') || '')
    if (!/RM/.test(tip || '')) wrong.push(`on a bar from the keyboard the chart shows "${tip}"`)
    if (!/RM/.test(said)) wrong.push(`a screen reader hears "${said}" on a bar`)
  }
  await kb.context.close()
  assert.deepEqual(wrong, [])
})

test('nothing is cut off on a 320 px phone, and every category shows on a phone till', { timeout: 90000 }, async () => {
  const wrong = []
  const small = await device(browser, { width: 320, height: 640 })
  await office(small.page)
  for (const x of await small.page.evaluate(() =>
    [...document.querySelectorAll('.bo-main .card')]
      .filter((el) => el.getBoundingClientRect().right > innerWidth + 0.5)
      .map(
        (el) =>
          (el.querySelector('h4')?.textContent || el.className) +
          ' ends at ' +
          Math.round(el.getBoundingClientRect().right),
      ),
  ))
    wrong.push(`Sales summary at 320 px: ${x}`)
  await small.context.close()
  const phone = await device(browser, { width: 360, height: 740 })
  await till(phone.page)
  await phone.page.getByRole('button', { name: 'Search', exact: true }).click()
  // a chip that cannot be seen: off the side, or below the part of the row that shows
  const unseen = () =>
    phone.page.evaluate(() =>
      [...document.querySelectorAll('.cattabs button')]
        .filter((b) => {
          const r = b.getBoundingClientRect(),
            box = b.closest('.cattabs').getBoundingClientRect()
          return (
            r.right > Math.min(innerWidth, box.right) + 0.5 ||
            r.left < Math.max(0, box.left) - 0.5 ||
            r.bottom > box.bottom + 0.5 ||
            r.top < box.top - 0.5
          )
        })
        .map((b) => b.textContent.trim()),
    )
  const hidden = await unseen()
  if (hidden.length) {
    const more = phone.page.getByRole('button', { name: 'MORE', exact: true })
    if (!(await more.isVisible().catch(() => false)))
      wrong.push(`phone till: ${hidden.length} categories are out of sight and nothing says so (${hidden.join(', ')})`)
    else {
      await more.click()
      for (const x of await unseen()) wrong.push(`phone till: after MORE the category ${x} is still out of sight`)
    }
  }
  await phone.context.close()
  assert.deepEqual(wrong, [])
})

test('every box has a name of its own, not only the grey hint inside it', { timeout: 120000 }, async () => {
  const wrong = []
  const nameless = (page, where) =>
    page.evaluate(
      (where) =>
        [...document.querySelectorAll('input, select, textarea')]
          .filter((el) => {
            if (!el.getBoundingClientRect().width || ['hidden', 'checkbox', 'radio', 'file'].includes(el.type))
              return false
            return !(
              el.getAttribute('aria-label') ||
              el.getAttribute('aria-labelledby') ||
              [...(el.labels || [])].some((l) => l.textContent.trim()) ||
              el.title
            )
          })
          .map((el) => `${where}: "${el.placeholder}"`),
      where,
    )
  // a form box needs a name that can be seen, not one only a screen reader hears
  const unseen = (page, where, hints) =>
    page.evaluate(
      ([where, hints]) =>
        hints
          .filter((h) => {
            const el = document.querySelector(`input[placeholder="${h}"]`)
            return !el || ![...(el.labels || [])].some((l) => l.textContent.trim() && l.getBoundingClientRect().width)
          })
          .map((h) => `${where}: "${h}" has no label that can be seen`),
      [where, hints],
    )
  const { page, context } = await device(browser, { width: 1366, height: 768 })
  await office(page)
  for (const p of ['salesbyitem', 'receipts', 'items', 'pricing', 'labels', 'customers', 'vouchers', 'golive']) {
    await go(page, p)
    wrong.push(...(await nameless(page, p)))
  }
  wrong.push(...(await unseen(page, 'Go live', ['Address', 'Phone'])))
  await context.close()
  const t = await device(browser)
  await till(t.page)
  await t.page.getByRole('button', { name: 'Search', exact: true }).click()
  wrong.push(...(await nameless(t.page, 'till search')))
  await t.page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await t.page.locator('.charge').click()
  await t.page.locator('.payscreen').waitFor()
  wrong.push(...(await nameless(t.page, 'pay screen')))
  const cash = t.page.locator('.payscreen input[inputmode="decimal"]').first()
  if (
    !(await cash.evaluate((el) =>
      [...(el.labels || [])].some((l) => /cash received/i.test(l.textContent) && l.getBoundingClientRect().width),
    ))
  )
    wrong.push('pay screen: the cash box has no "Cash received" label that can be seen')
  await t.page.evaluate(() => {
    window.__keepSaleDone = true
  })
  await t.page.locator('.payscreen .btn.primary.block').click()
  await t.page.waitForTimeout(400)
  wrong.push(...(await nameless(t.page, 'sale complete')))
  wrong.push(...(await unseen(t.page, 'sale complete', ["Customer's phone for WhatsApp receipt", 'Email receipt to…'])))
  await t.context.close()
  assert.deepEqual(wrong, [])
})

test('an empty page says what to do next', { timeout: 120000 }, async () => {
  const wrong = []
  const says = async (page, where, scope, want) => {
    const text = (
      await page
        .locator(scope)
        .first()
        .innerText()
        .catch(() => '')
    ).replace(/\s+/g, ' ')
    if (!want.test(text)) wrong.push(`${where}: "${text.slice(0, 160)}"`)
  }
  const { page, context } = await device(browser, { width: 1366, height: 768 })
  await office(page)
  await reopen(
    page,
    'db.categories = []; db.items = []; db.customers = []; db.discounts = []; db.expenses = []; db.receipts = []',
    '.bo-main',
  )
  await go(page, 'dashboard')
  await says(page, 'Sales summary chart', '.bo-main', /No sales in this period\. Pick other dates above\./)
  await go(page, 'categories')
  await says(page, 'Categories', '.bo-main', /No categories yet\. Press ADD CATEGORY to make one\./)
  await go(page, 'items')
  await says(page, 'Item list', '.bo-main', /No items yet\. Press ADD ITEM to add one\./)
  await go(page, 'customers')
  await says(page, 'Customers', '.bo-main', /No customers yet\. Press ADD CUSTOMER to add one\./)
  await go(page, 'discounts')
  await says(page, 'Discounts', '.bo-main', /No discounts yet\. Press ADD DISCOUNT to make one\./)
  await go(page, 'expenses')
  await says(
    page,
    'Expenses',
    '.bo-main',
    /No expenses in \d{4}-\d{2}\. Press Add manually or take a photo of the bill\./,
  )
  await context.close()
  const t = await device(browser)
  await till(t.page)
  await reopen(t.page, 'db.openTickets = []', '.ticket-actions')
  await t.page.locator('.ticket-actions button').first().click()
  await t.page.locator('.modal').waitFor()
  await says(t.page, 'Open tickets', '.modal', /No open tickets\. Press SAVE on a sale to keep it here\./)
  await t.context.close()
  assert.deepEqual(wrong, [])
})

test('a scan right after a ticket-line pop-up closes adds the scanned item', { timeout: 60000 }, async () => {
  // the keyboard goes back to the ticket line when its pop-up closes; the Enter at the end of a scan must not open it again
  const { page, context } = await device(browser)
  await till(page)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('button', { name: /^COLA CAN 320ML/ }).click()
  await page.locator('.ticket .tline').first().click()
  await page.locator('.modal').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.modal-wrap').waitFor({ state: 'detached' })
  await page.waitForTimeout(50)
  await page.keyboard.type('9556001000028', { delay: 0 })
  await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  const lines = await page.locator('.ticket .tline').allInnerTexts()
  const popup = await page.locator('.modal').count()
  await context.close()
  assert.deepEqual(
    { popup, lines: lines.map((l) => l.replace(/\s+/g, ' ').trim()) },
    { popup: 0, lines: ['COLA CAN 320ML x 2 RM 2.50 each RM 5.00'] },
  )
})
