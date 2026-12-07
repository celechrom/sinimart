// Shared by the browser tests: start the browser, and check a screen the way a person would judge it.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
export const builds = { real: fileURLToPath(new URL('./.build/real', import.meta.url)), demo: fileURLToPath(new URL('./.build/demo', import.meta.url)) }

export const launch = () => chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})

// phones differ in their letters; some are much wider than others, so screens are also checked with a wide font
const WIDE = '* { font-family: "DejaVu Sans", Verdana, sans-serif !important }'

// autoNewSale: let the Sale complete screen close by itself after 10 seconds, as it does in the shops (tests that read it keep it open)
export async function device(browser, { width = 1280, height = 800, wide = !!process.env.WIDE_FONT, autoNewSale = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600 })
  await context.addInitScript(axe)
  if (!autoNewSale) await context.addInitScript(() => { window.__keepSaleDone = true })
  if (wide) await context.addInitScript((css) => addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: css }))), WIDE)
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return { context, page, errors }
}

// Accessibility (WCAG 2.1 AA: contrast, names for every control) and nothing wider than the screen.
export async function problems(page, where) {
  // let fade-ins and slides finish before judging colours
  await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => {}))))
  const found = await page.evaluate(async () => {
    const out = []
    const width = document.documentElement.clientWidth
    for (const el of [document.documentElement, document.querySelector('.bo-main')]) if (el && el.scrollWidth > el.clientWidth + 2) out.push(`scrolls sideways by ${el.scrollWidth - el.clientWidth}px`)
    const clipped = (el) => { for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (!a.matches('.bo-main, .bo, .app') && /auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX)) return true; return false }
    for (const el of document.querySelectorAll('button, input, select, a')) {
      const r = el.getBoundingClientRect()
      if (r.width && r.left < width && r.right > width + 2 && !clipped(el)) { out.push(`${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || '').slice(0, 30)}" is cut off on the right`); break }
    }
    // popup windows: every button and box must be inside the window (a phone is narrow)
    const win = [...document.querySelectorAll('.modal')].pop()
    if (win) {
      const w = win.getBoundingClientRect()
      const scrollable = (el) => { for (let a = el.parentElement; a && a !== win; a = a.parentElement) if (/auto|scroll/.test(getComputedStyle(a).overflowX) && !a.matches('.modal-body')) return true; return false }
      for (const el of win.querySelectorAll('button, input:not([type=file]), select, textarea')) {
        const r = el.getBoundingClientRect()
        if (r.width > 1 && !scrollable(el) && (r.left < w.left - 2 || r.right > w.right + 2)) out.push(`"${(el.innerText || el.getAttribute('aria-label') || el.type || '').slice(0, 30)}" sticks out of the popup window`)
      }
    }
    // the till and customer screen stay un-zoomable on purpose (a stray double tap must not zoom a counter tablet)
    const rules = /backoffice/.test(location.pathname) ? {} : { 'meta-viewport': { enabled: false } }
    const res = await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], rules, resultTypes: ['violations'] })
    for (const v of res.violations) out.push(`${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ` (${n.any[0].data.contrastRatio}:1)` : '')).join(', ')}`)
    return out
  })
  return found.map((f) => `${where} — ${f}`)
}
