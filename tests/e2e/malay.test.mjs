// The till in Bahasa Melayu. The Malay text is matched to the exact English on screen (src/core/i18n-ms.js), so when
// English wording changes the Malay quietly stops showing. This walks the till in Malay and lists any English left.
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

// English on purpose: example questions in the help box (it answers in any language)
const KEEP = [
  /^How do I receive stock from an invoice\?$/,
  /^The cash is short — what do I do\?$/,
  /^Macam mana nak tutup shift\?$/,
]
const ENGLISH =
  /\b(the|and|to|of|for|is|this|with|your|you|not|it|on|are|be|by|from|first|then|only|when|here|add|save|cancel|search|print|close|open|price|receipt|customer|ticket|total|items?|sale|shift|cash|stock|scan|pay)\b/i

async function englishLeft(page) {
  return page.evaluate(
    ({ re, keep }) => {
      const english = new RegExp(re, 'i'),
        kept = keep.map((k) => new RegExp(k))
      const out = new Set()
      const seen = (el) =>
        !!el && !el.closest('[data-notr], script, style, input, textarea, select') && el.getClientRects().length > 0
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const t = n.nodeValue.trim()
        if (!t || !seen(n.parentElement) || (t === t.toUpperCase() && /\d/.test(t))) continue
        if (english.test(t) && !kept.some((k) => k.test(t))) out.add(t)
      }
      for (const el of document.querySelectorAll('[placeholder], [aria-label]')) {
        if (!seen(el)) continue
        for (const a of ['placeholder', 'aria-label']) {
          const t = el.getAttribute(a)
          if (t && english.test(t)) out.add(`${a}: ${t}`)
        }
      }
      return [...out]
    },
    { re: ENGLISH.source, keep: KEEP.map((k) => k.source) },
  )
}

test('the till in Bahasa Melayu has no English left on its screens', { timeout: 120000 }, async () => {
  const d = await device(browser, { width: 1280, height: 800 })
  const { page } = d
  const button = (n, o = {}) => page.getByRole('button', { name: n, ...o })
  const found = new Set()
  const look = async (where) => {
    await page.waitForTimeout(150)
    for (const t of await englishLeft(page)) found.add(`${where}: ${t}`)
  }
  await page.goto(server.url + '/pos.html')
  await page.evaluate(() => localStorage.setItem('sinimart-lang', 'ms'))
  await page.reload()
  await button('Sini Mart Riana Green').click()
  await page.waitForSelector('.login')
  await look('sign in')
  await page.keyboard.type('1111')
  await page.locator('.topbar button[aria-label]').first().waitFor()
  await look('sales screen')
  const menu = page.locator('.topbar button.iconbtn').first()
  await menu.click()
  await look('menu')
  const pages = await page.locator('aside.drawer nav [data-page]').evaluateAll((els) => els.map((e) => e.dataset.page))
  assert.ok(pages.length >= 8)
  await page.locator('.scrim').click({ position: { x: 1270, y: 790 } })
  for (const k of pages.filter((x) => x !== 'pos')) {
    await menu.click()
    await page.locator(`aside.drawer nav [data-page="${k}"]`).click()
    await look(k)
  }
  // a sale up to the payment screen
  await menu.click()
  await page.locator('aside.drawer nav [data-page="pos"]').click()
  await page.keyboard.type('9556001000059')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(200)
  await look('ticket')
  await page.locator('button.charge').click()
  await look('payment')
  assert.deepEqual([...found], [])
  assert.deepEqual(d.errors, [])
})
