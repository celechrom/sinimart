// The Back Office menu: a few main choices, pages under headings, a box that finds any page.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { builds, launch, device, patchDb, officePages } from './helpers.mjs'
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

async function office(size, { pin = '1234', setUp } = {}) {
  const d = await device(browser, size)
  await d.page.goto(server.url + '/backoffice.html')
  await d.page.waitForSelector('.login')
  if (setUp) {
    await patchDb(d.page, setUp)
    await d.page.reload()
    await d.page.waitForSelector('.login')
  }
  await d.page.keyboard.type(pin)
  await d.page.waitForSelector('.bo-main')
  const title = async () => (await d.page.locator('h1').first().innerText()).trim()
  const main = (n) => d.page.locator(`.bo-nav [data-group="${n}"]`)
  const pageOf = (k) => d.page.locator(`.nav-pages [data-page="${k}"]`)
  return { ...d, title, main, pageOf }
}

test('phone: 8 main choices fit without scrolling; into one, back, and to a page', { timeout: 60000 }, async () => {
  const { page, context, errors, title, main, pageOf } = await office({ width: 360, height: 640 })
  await page.getByRole('button', { name: 'Menu', exact: true }).click()
  await page.locator('.bo-nav.open').waitFor()
  assert.equal(await page.locator('.nav-main button').count(), 8)
  assert.ok(
    await page.locator('.nav-main').evaluate((e) => e.scrollHeight <= e.clientHeight),
    'the main menu needs no scrolling',
  )
  await main('Stock').click()
  assert.equal(await main('Stock').isVisible(), false)
  assert.deepEqual(await page.locator('.nav-pages .grp').allInnerTexts(), ['Coming in', 'In the shops', 'Watch'])
  await page.locator('.nav-back').click()
  assert.ok(await main('Items').isVisible())
  await main('Items').click()
  await pageOf('labels').click()
  assert.equal(await title(), 'Price tags')
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.bo-nav.open').count(), 0, 'the menu closes')
  assert.deepEqual(errors, [])
  await context.close()
})

test('wide screen: one choice at a time beside the main menu, which stays', { timeout: 60000 }, async () => {
  const { page, context, title, main, pageOf } = await office({ width: 1280, height: 800 })
  assert.equal(await title(), 'Sales summary')
  await main('Stock').click()
  assert.equal(await title(), 'Sales summary', 'looking into a choice does not leave the page')
  assert.ok(await main('Items').isVisible())
  await main('People').click()
  assert.equal(await pageOf('receive').count(), 0, 'only one is open')
  await pageOf('roles').click()
  assert.equal(await title(), 'Roles & access')
  assert.equal(await page.locator('.nav-pages [aria-current="page"]').getAttribute('data-page'), 'roles')
  await main('Home').click()
  assert.equal(await title(), 'Sales summary')
  assert.equal((await officePages(page)).length, 51, 'every page is in the menu')
  await context.close()
})

test('the box finds pages by name, by other words and by the old group names', { timeout: 60000 }, async () => {
  const { page, context, title } = await office({ width: 1280, height: 800 })
  const box = page.getByRole('searchbox', { name: 'Find a page' })
  const found = () => page.locator('.nav-pages [data-page]').evaluateAll((a) => a.map((e) => e.dataset.page))
  await box.fill('hutang')
  assert.deepEqual(await found(), ['credit'])
  await box.fill('inventory')
  assert.equal((await found()).length, 11)
  await box.fill('zzzz')
  await page.getByText('No page with that name').waitFor()
  await box.fill('exp')
  assert.ok((await found()).includes('expenses'))
  await box.fill('receive')
  await page.keyboard.press('Enter')
  assert.equal(await title(), 'Receive stock')
  assert.equal(await box.inputValue(), '')
  await context.close()
})

test('work that waits is counted on the main choice; a role sees only its pages', { timeout: 60000 }, async () => {
  const { page, context, main } = await office(
    { width: 1280, height: 800 },
    {
      pin: '2222',
      setUp: `db.tagQueue = [{ id: db.items[0].id, at: 1 }, { id: db.items[1].id, at: 1 }]; const r = db.roles.find((x) => x.id === db.employees.find((e) => e.name === 'Manager').roleId); r.boPerms = { items: true }`,
    },
  )
  assert.equal(await main('Items').locator('.nav-count').innerText(), '2')
  assert.equal(await main('Money').count(), 0)
  assert.equal(await page.locator('.nav-pages [data-page="promotions"]').count(), 0)
  await context.close()
})
