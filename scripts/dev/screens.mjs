// Every screen of two builds of the app, side by side: the same shop data on the device, the same clock, the same
// taps. Is each page the same, letter for letter (as HTML)? For checking that a tidy-up of the code changed nothing
// a person can see.
//   node scripts/dev/screens.mjs <old build> <new build> [en|ms]      (builds: folders made by `npm run build:demo`)
//   BIG=1 …   with a shop the size of the real ones (5,400 items, a week of sales) laid into the practice shop
// The old build makes the practice shop, sells twice and leaves a ticket on the screen; both builds are then given
// exactly what it left on its device. The pages that differ are written to tests/e2e/.build/screens/.
// One difference is expected: Back Office → Devices shows the address the app was opened from, and the two builds
// are served from two addresses here.
import { chromium } from 'playwright'
import { writeFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { serve } from '../../tests/e2e/serve.mjs'

const [oldDir, newDir, lang = 'en'] = process.argv.slice(2)
const NOW = new Date('2026-12-19T03:07:00Z') // 11:07 in the shops
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})
const out = fileURLToPath(new URL('../../tests/e2e/.build/screens', import.meta.url))
mkdirSync(out, { recursive: true })

async function open(dir) {
  const server = await serve(dir)
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  await context.clock.setFixedTime(NOW)
  await context.addInitScript((l) => {
    window.__keepSaleDone = true
    try {
      if (!localStorage.getItem('sinimart-lang')) localStorage.setItem('sinimart-lang', l)
    } catch {
      /* */
    }
  }, lang)
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  return { server, context, page, errors, url: server.url }
}
// the page as HTML, without what differs from run to run by itself
const quiet = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        let t = setTimeout(done, 450)
        const o = new MutationObserver(() => {
          clearTimeout(t)
          t = setTimeout(done, 450)
        })
        o.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
        const stop = setTimeout(done, 8000)
        function done() {
          clearTimeout(stop)
          clearTimeout(t)
          o.disconnect()
          res()
        }
      }),
  )
const grab = async (page) => {
  await quiet(page)
  return page.evaluate(() => {
    const c = document.body.cloneNode(true)
    for (const el of c.querySelectorAll('script, style, .toast, .toasts, #print-root')) el.remove()
    return c.innerHTML
      .replace(/blob:[^"')\s]+/g, 'blob:…')
      .replace(/(id|for|aria-controls|aria-labelledby|aria-describedby)="(:|«)[^"]*"/g, '$1="…"')
  })
}
async function tillSignIn(page, url, pin = '1111') {
  await page.goto(url + '/pos.html')
  await page.locator('.login, .login-card, .pos').first().waitFor()
  if (await page.locator('.login-card button').count()) await page.locator('.login-card button').first().click()
  if (!(await page.locator('.pos').count())) {
    await page.waitForSelector('.login')
    await page.keyboard.type(pin)
  }
  await page.locator('.pos, form').first().waitFor()
}
const scan = async (page, code) => {
  await page.keyboard.type(code)
  await page.keyboard.press('Enter')
  await page.waitForTimeout(250)
}

// ── 1. the old build makes the shop and some history ──
const A = await open(oldDir),
  B = await open(newDir)
await tillSignIn(A.page, A.url)
{
  const p = A.page
  // open a shift, sell twice (once to a customer), save a ticket
  await p.locator('aside, header').first().waitFor()
  await p.locator('button[aria-label="Menu"], button[aria-label]').first().waitFor()
  const menu = () => p.locator('header.topbar button.iconbtn').first().click()
  await menu()
  await p.locator('aside.drawer nav [data-page="shift"]').click()
  if (await p.locator('input[type="number"], input[inputmode="decimal"]').count()) {
    await p.locator('input[type="number"], input[inputmode="decimal"]').first().fill('100')
    await p.locator('button.primary').last().click()
  }
  await menu()
  await p.locator('aside.drawer nav [data-page="pos"]').first().click()
  await p.locator('.pos').waitFor()
  for (const codes of [
    ['9556001000059', '9556001000028', '9556001000028'],
    ['9556001000011', '9556001000035'],
  ]) {
    for (const c of codes) await scan(p, c)
    await p.locator('button.charge').click()
    await p
      .locator('.pay-quick button, button')
      .filter({ hasText: /^(PAY CASH|BAYAR TUNAI)/ })
      .first()
      .click()
    await p
      .locator('button')
      .filter({ hasText: /new sale|jualan baharu/i })
      .first()
      .click()
    await p.waitForTimeout(400)
  }
  await scan(p, '9556001000066')
  await scan(p, '9556001000042')
  await p.waitForTimeout(1500)
}
// what the old build's device holds now, read the way the app reads it
const held = await A.page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('sinimart-data')
      r.onsuccess = () => {
        const t = r.result.transaction('kv'),
          s = t.objectStore('kv')
        const g = s.get('db'),
          l = s.getAll(IDBKeyRange.bound(['log'], ['log', []]))
        t.oncomplete = () => {
          const d = g.result
          const byFrom = new Map(l.result.map((x) => [x.from, x]))
          for (let x, at = d._stamp, left = l.result.length; left > 0 && (x = byFrom.get(at)); left--, at = x.to) {
            for (const e of x.ch) {
              if (e.gone) delete d[e.k]
              else if (!e.at) d[e.k] = e.all
              else {
                let list = d[e.k]
                for (const [i, v] of e.at) list[i] = v
                const dead = new Set(e.del)
                list = list.filter((_, i) => !dead.has(i))
                list.push(...e.add)
                d[e.k] = list
              }
            }
            d._stamp = x.to
          }
          const local = {}
          for (let k = 0; k < localStorage.length; k++)
            local[localStorage.key(k)] = localStorage.getItem(localStorage.key(k))
          res({ db: d, local })
        }
      }
    }),
)
console.log(
  `shop made by the old build: ${held.db.items.length} items, ${held.db.receipts.length} receipts, ${held.db.stockMoves.length} stock moves, ${Object.keys(held.local).length} device settings`,
)
// two promotions on the practice shop's own items, so tiles, price tags and totals with a promotion are compared too
held.db.promotions = [
  ...(held.db.promotions || []),
  { id: 'pr_walk_1', name: 'DRINKS 10% OFF', type: 'percent', percent: 10, itemIds: [], categoryIds: ['c_drink'] },
  { id: 'pr_walk_2', name: '2 FOR RM5', type: 'multibuy', qty: 2, price: 5, itemIds: ['i_1008'], categoryIds: [] },
]
// BIG=1: a shop the size of the real ones laid into it (5,400 items and a week of sales, from the benchmarks)
if (process.env.BIG) {
  const { shopData } = await import('../../tests/bench/shopdata.mjs')
  const big = shopData({ days: 7 })
  held.db.items = [...held.db.items, ...big.items]
  for (const k of ['receipts', 'stockMoves', 'auditLog', 'activityLog', 'tagQueue', 'promotions'])
    held.db[k] = [...(held.db[k] || []), ...big[k]]
  console.log(
    `with the big shop: ${held.db.items.length} items, ${held.db.receipts.length} receipts, ${held.db.stockMoves.length} stock moves`,
  )
}
// ── 2. both builds get exactly that on their device ──
const give = async (S) => {
  await S.page.goto(S.url + '/pos.html')
  await S.page.locator('.login, .login-card, .pos').first().waitFor()
  await S.page.evaluate(
    ({ db, local }) =>
      new Promise((res) => {
        localStorage.clear()
        for (const [k, v] of Object.entries(local)) localStorage.setItem(k, v)
        const r = indexedDB.open('sinimart-data')
        r.onsuccess = () => {
          const t = r.result.transaction('kv', 'readwrite'),
            s = t.objectStore('kv')
          s.put(db._stamp, 'stamp')
          s.put(db, 'db')
          s.delete(IDBKeyRange.bound(['log'], ['log', []]))
          t.oncomplete = res
        }
      }),
    held,
  )
}
await give(A)
await give(B)

// ── 3. the same walk through both, each in a tab that nobody has signed in to ──
const shots = { old: {}, new: {} }
async function walk(S, into) {
  await S.page.close()
  const p = (S.page = await S.context.newPage())
  p.setDefaultTimeout(20000)
  p.on('pageerror', (e) => S.errors.push(e.message))
  const take = async (name) => {
    into[name] = await grab(p)
  }
  const menu = async (key) => {
    await p.locator('header.topbar button.iconbtn').first().click()
    await p.locator(`aside.drawer nav [data-page="${key}"]`).first().click()
  }
  await p.goto(S.url + '/pos.html')
  await p.waitForSelector('.login')
  await take('till: PIN screen')
  await p.keyboard.type('1111')
  await p.locator('.pos').waitFor()
  await take('till: sales screen with the ticket that was being rung up')
  await p.locator('.ticket-head > div > button.iconbtn').click()
  await take('till: ticket menu')
  await p.keyboard.press('Escape')
  await p.locator('.ticket .tline').first().click()
  await take('till: a ticket line opened')
  await p.keyboard.press('Escape')
  await p.locator('.ticket-head button.iconbtn').nth(1).click()
  await take('till: customer pop-up')
  await p.keyboard.press('Escape')
  await p.locator('.search-btn').click()
  await take('till: search, all items')
  await p.locator('input.search').fill('co')
  await take('till: search "co"')
  await p.locator('input.search').fill('955600100005')
  await take('till: search by part of a barcode')
  await p.locator('input.search').fill('')
  const chips = p.locator('.cattabs button')
  for (let k = 1; k < Math.min(4, await chips.count()); k++) {
    await chips.nth(k).click()
    await take('till: search, category chip ' + k)
  }
  await chips.last().click()
  await take('till: search, discounts')
  await p.getByRole('button', { name: /Close search|Tutup carian/i }).click()
  await p.locator('button.charge').click()
  await take('till: pay screen')
  await p.keyboard.press('Escape')
  if (!(await p.locator('.pos').count()))
    await p
      .locator('button')
      .filter({ hasText: /back|kembali/i })
      .first()
      .click()
  await p.locator('.pos').waitFor()
  const pages = await p
    .locator('header.topbar button.iconbtn')
    .first()
    .click()
    .then(() => p.locator('aside.drawer nav [data-page]').evaluateAll((els) => els.map((e) => e.dataset.page)))
  await p.keyboard.press('Escape')
  for (const key of pages) {
    if (key === 'pos') continue
    await menu(key)
    await take('till menu: ' + key)
  }
  await menu('pos')
  // Back Office, every page
  const bo = await S.context.newPage()
  bo.setDefaultTimeout(20000)
  bo.on('pageerror', (e) => S.errors.push(e.message))
  await bo.goto(S.url + '/backoffice.html')
  await bo.waitForSelector('.login')
  await bo.keyboard.type('1234')
  await bo.waitForSelector('.bo-main')
  while (
    await bo.evaluate(() => {
      const g = document.querySelector('.bo-nav .grp-btn[aria-expanded="false"]')
      g?.click()
      return !!g
    })
  )
    await bo.waitForTimeout(30)
  const sections = await bo.locator('.bo-nav [data-page]').evaluateAll((els) => els.map((e) => e.dataset.page))
  for (const s of sections) {
    await bo.evaluate((h) => {
      location.hash = h
    }, s)
    into['back office: ' + s] = await grab(bo)
  }
  // the item editor, for the first items of the list (with and without variants, pack sizes, a bundle) and a new item
  await bo.evaluate(() => {
    location.hash = 'items'
  })
  await bo.locator('tr.click').first().waitFor()
  const rows = await bo.locator('tr.click').count()
  for (let k = 0; k < Math.min(12, rows); k++) {
    await bo.locator('tr.click').nth(k).click()
    await bo.locator('.modal').waitFor()
    into['back office: item editor, row ' + k] = await grab(bo)
    await bo.keyboard.press('Escape')
    await bo.locator('.modal').waitFor({ state: 'detached' })
  }
  // one item with every part of the editor switched on: a bundle, variants that share one stock
  const sw = async (label) => {
    const x = bo.locator('.modal .row', { hasText: label }).locator('label.switch').first()
    if (await x.count()) await x.click()
  }
  await bo.locator('tr.click').first().click()
  await bo.locator('.modal').waitFor()
  await sw('Bundle / hamper')
  into['back office: item editor, bundle'] = await grab(bo)
  await sw('Bundle / hamper')
  if (!(await bo.locator('.modal .row', { hasText: 'All variants share one stock' }).count())) await sw('Track stock')
  await sw('This item has variants')
  await bo.getByPlaceholder('Values, separated by commas').fill('SMALL, LARGE')
  await bo.getByPlaceholder('Values, separated by commas').blur()
  into['back office: item editor, variants'] = await grab(bo)
  await sw('All variants share one stock')
  into['back office: item editor, variants sharing one stock'] = await grab(bo)
  await bo.keyboard.press('Escape')
  if (await bo.locator('.modal').count()) await bo.keyboard.press('Escape')
  await bo.locator('.modal').waitFor({ state: 'detached' })
  await bo
    .getByRole('button', { name: /add item|tambah item/i })
    .first()
    .click()
  await bo.locator('.modal').waitFor()
  into['back office: item editor, new item'] = await grab(bo)
  await bo.keyboard.press('Escape')
  await bo.close()
  // the customer's screen
  const cds = await S.context.newPage()
  await cds.goto(S.url + '/cds.html')
  await cds.waitForTimeout(800)
  into['customer screen'] = await grab(cds)
  await cds.close()
}
await walk(A, shots.old)
await walk(B, shots.new)

// ── 4. compare ──
let same = 0
const differ = []
// React numbers the ids that tie a label to its box by their place in the tree of components: taking a part of a
// screen out into a component of its own renumbers them. Each id is given the number of its first appearance on the
// page instead, so a label still has to point at the same box in both.
const ids = (html) => {
  const seen = new Map()
  return html.replace(/_r_[0-9a-z]+_/g, (x) => {
    if (!seen.has(x)) seen.set(x, '_id' + seen.size + '_')
    return seen.get(x)
  })
}
for (const name of Object.keys(shots.old)) {
  const a = ids(shots.old[name]),
    b = shots.new[name] && ids(shots.new[name])
  if (a === b) {
    same++
    continue
  }
  let i = 0
  while (i < a.length && a[i] === b?.[i]) i++
  differ.push(name)
  console.log(`\nDIFFERENT: ${name}  (${a.length} and ${b?.length} letters; first difference at ${i})`)
  console.log('   old: …' + a.slice(Math.max(0, i - 100), i + 160).replace(/\n/g, ' '))
  console.log('   new: …' + (b || '').slice(Math.max(0, i - 100), i + 160).replace(/\n/g, ' '))
  const safe = name.replace(/[^a-z0-9]+/gi, '_')
  writeFileSync(`${out}/${lang}-${safe}.old.html`, a)
  writeFileSync(`${out}/${lang}-${safe}.new.html`, b || '')
}
console.log(
  `\n${lang}: ${same + differ.length} screens walked on both builds — ${same} the same letter for letter, ${differ.length} different`,
)
// (so that "the same" says something about promotions too: how many of the screens show one)
const promo = Object.keys(shots.old).filter((n) => /10% OFF|2 FOR RM|PROMO\s/.test(shots.old[n]))
console.log(
  `screens that show a promotion: ${promo.length}${promo.length ? ' (' + promo.slice(0, 8).join(', ') + ')' : ''}`,
)
console.log('page errors — old:', A.errors.length, A.errors.slice(0, 3), ' new:', B.errors.length, B.errors.slice(0, 3))
await browser.close()
await A.server.close()
await B.server.close()
process.exit(differ.length ? 1 : 0)
