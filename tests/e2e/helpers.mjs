// Shared by the browser tests: start the browser, and check a screen the way a person would judge it.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')
export const builds = {
  real: fileURLToPath(new URL('./.build/real', import.meta.url)),
  demo: fileURLToPath(new URL('./.build/demo', import.meta.url)),
}

export const launch = () => chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})

// phones differ in their letters; some are much wider than others, so screens are also checked with a wide font
const WIDE = '* { font-family: "DejaVu Sans", Verdana, sans-serif !important }'

// autoNewSale: let the Sale complete screen close by itself after 10 seconds, as it does in the shops (tests that read it keep it open)
// calm: the device asks for less movement (the "reduce motion" setting)
// touch: a finger and no mouse. Phones always are; say touch: true for a tablet (the tills in the shops are touch tablets)
export async function device(
  browser,
  {
    width = 1280,
    height = 800,
    wide = !!process.env.WIDE_FONT,
    autoNewSale = false,
    calm = false,
    touch = width < 600,
  } = {},
) {
  const context = await browser.newContext({
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: calm ? 'reduce' : 'no-preference',
  })
  await context.addInitScript(axe)
  if (!autoNewSale)
    await context.addInitScript(() => {
      window.__keepSaleDone = true
    })
  // Devices save only what changed (src/core/persist.js). SM_LOG_SAVES=0 runs every test with whole copies instead,
  // the way a version that only READS change records behaves (SM_LOG_SAVES=1 forces it on).
  if (process.env.SM_LOG_SAVES)
    await context.addInitScript((on) => {
      window.__SM_LOG_SAVES = on
    }, process.env.SM_LOG_SAVES !== '0')
  if (wide)
    await context.addInitScript(
      (css) =>
        addEventListener('DOMContentLoaded', () =>
          document.head.append(Object.assign(document.createElement('style'), { textContent: css })),
        ),
      WIDE,
    )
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
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    ),
  )
  const found = await page.evaluate(async () => {
    const out = []
    const width = document.documentElement.clientWidth
    for (const el of [document.documentElement, document.querySelector('.bo-main')])
      if (el && el.scrollWidth > el.clientWidth + 2)
        out.push(`scrolls sideways by ${el.scrollWidth - el.clientWidth}px`)
    const clipped = (el) => {
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement)
        if (!a.matches('.bo-main, .bo, .app') && /auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowX))
          return true
      return false
    }
    for (const el of document.querySelectorAll('button, input, select, a')) {
      const r = el.getBoundingClientRect()
      if (r.width && r.left < width && r.right > width + 2 && !clipped(el)) {
        out.push(
          `${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || '').slice(0, 30)}" is cut off on the right`,
        )
        break
      }
    }
    // popup windows: every button and box must be inside the window (a phone is narrow)
    const win = [...document.querySelectorAll('.modal')].pop()
    if (win) {
      const w = win.getBoundingClientRect()
      const scrollable = (el) => {
        for (let a = el.parentElement; a && a !== win; a = a.parentElement)
          if (/auto|scroll/.test(getComputedStyle(a).overflowX) && !a.matches('.modal-body')) return true
        return false
      }
      for (const el of win.querySelectorAll('button, input:not([type=file]), select, textarea')) {
        const r = el.getBoundingClientRect()
        if (r.width > 1 && !scrollable(el) && (r.left < w.left - 2 || r.right > w.right + 2))
          out.push(
            `"${(el.innerText || el.getAttribute('aria-label') || el.type || '').slice(0, 30)}" sticks out of the popup window`,
          )
      }
    }
    // the till and customer screen stay un-zoomable on purpose (a stray double tap must not zoom a counter tablet)
    const rules = /backoffice/.test(location.pathname) ? {} : { 'meta-viewport': { enabled: false } }
    const res = await window.axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      rules,
      resultTypes: ['violations'],
    })
    for (const v of res.violations)
      out.push(
        `${v.id}: ${v.nodes
          .slice(0, 3)
          .map((n) => n.target.join(' ') + (n.any[0]?.data?.contrastRatio ? ` (${n.any[0].data.contrastRatio}:1)` : ''))
          .join(', ')}`,
      )
    return out
  })
  return found.map((f) => `${where} — ${f}`)
}

// The shop data stored on this device, read the way the app reads it: the whole copy and the change records that
// follow on from it (src/core/persist.js). Tests look at it, or change it as if another till had put it there.
const STORE = `
  const open = () => new Promise((res, rej) => { const r = indexedDB.open('sinimart-data', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
  const logs = () => IDBKeyRange.bound(['log'], ['log', []])
  const read = async () => {
    const d = await open()
    const [db, recs] = await new Promise((res) => { const t = d.transaction('kv'), s = t.objectStore('kv'); const a = s.get('db'), b = s.getAll(logs()); t.oncomplete = () => res([a.result, b.result]) })
    d.close()
    if (!db) return db
    const next = new Map(recs.map((r) => [r.from, r]))
    for (let left = recs.length, r; left > 0 && (r = next.get(db._stamp)); left--) {
      for (const e of r.ch) {
        if (e.gone) { delete db[e.k]; continue }
        if (!e.at) { db[e.k] = e.all; continue }
        let l = db[e.k]
        for (const [i, v] of e.at) l[i] = v
        if (e.del.length) { const dead = new Set(e.del); l = l.filter((_, i) => !dead.has(i)) }
        for (const v of e.add) l.push(v)
        db[e.k] = l
      }
      db._stamp = r.to
    }
    return db
  }
  const write = async (db) => { const d = await open(); await new Promise((res) => { const t = d.transaction('kv', 'readwrite'), s = t.objectStore('kv'); s.put(db._stamp, 'stamp'); s.put(db, 'db'); s.delete(logs()); t.oncomplete = res }); d.close() }
`
// everything stored
export const storedDb = (page) => page.evaluate((src) => new Function(src + '; return read()')(), STORE)
// one thing from it, e.g. readDb(page, 'db.shifts.length') — a change reaches the storage a moment after the screen shows it
export const readDb = (page, pick, wait = 600) =>
  page.evaluate(
    async ([src, pick, wait]) => {
      await new Promise((r) => setTimeout(r, wait))
      const db = await new Function(src + '; return read()')()
      return new Function('db', 'return ' + pick)(db)
    },
    [STORE, pick, wait],
  )
// change it (body is code that works on `db`); the page reads it afresh when it is opened again.
// The stamp is written too, so a page that is still open lays its own changes on top instead of writing over this.
export const patchDb = (page, body) =>
  page.evaluate(
    async ([src, body]) => {
      const { read, write } = new Function(src + '; return { read, write }')()
      let db
      for (let i = 0; i < 50 && !(db = await read()); i++) await new Promise((r) => setTimeout(r, 100))
      new Function('db', body)(db)
      db._stamp = 'patched' + Math.random()
      await write(db)
    },
    [STORE, body],
  )

// ---- what a person can read, see under the keyboard, and hit with a finger ----

// Every piece of text inside `scope` (words, typed text, the grey hint in a box) that is hard to read against
// what is really behind it. The line is WCAG AA: 4.5 to 1, or 3 to 1 for big text (24 px, or 18.66 px bold).
// A see-through label laid over a picture (the stock and pack labels on an item square) is judged over white
// and over black, whichever is worse. Text over a pattern or a photo that cannot be measured is left out.
export const hardToRead = (page, scope = 'body') =>
  page.evaluate(async (scope) => {
    // let fade-ins finish first: text that is still appearing is paler than it will be
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    )
    const lin = (c) => {
      c /= 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
    const ratio = (a, b) => {
      const x = lum(a),
        y = lum(b)
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const rgba = (s) => {
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/.exec(s || '')
      return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null
    }
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const hex = (c) =>
      '#' +
      c
        .slice(0, 3)
        .map((v) => Math.round(v).toString(16).padStart(2, '0'))
        .join('')
    const shown = (el) => {
      const r = el.getBoundingClientRect()
      if (r.width < 1 || r.height < 1) return false
      for (let a = el; a; a = a.parentElement) {
        const cs = getComputedStyle(a)
        if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false
      }
      return true
    }
    // the colours laid one over another behind an element; null when a pattern or photo is in the way
    const behind = (el, floor) => {
      const layers = []
      let opacity = 1
      for (let a = el; a; a = a.parentElement) {
        const cs = getComputedStyle(a)
        opacity *= +cs.opacity
        if (cs.backgroundImage !== 'none') return null
        const c = rgba(cs.backgroundColor)
        if (c && c[3] > 0) {
          layers.push(c)
          if (c[3] === 1) break
        }
        if (floor && a === el) break
      }
      let base = floor || [255, 255, 255, 1]
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base)
      return { base, opacity }
    }
    const out = []
    const judge = (el, colour, what, sample) => {
      if (el.closest(':disabled, [aria-disabled="true"], [aria-hidden="true"]')) return
      const cs = getComputedStyle(el),
        fg0 = rgba(colour)
      if (!fg0) return
      const own = rgba(cs.backgroundColor)
      const floating = cs.position === 'absolute' && own && own[3] > 0 && own[3] < 1
      const floors = floating
        ? [
            [255, 255, 255, 1],
            [0, 0, 0, 1],
          ]
        : [null]
      let worst = null
      for (const floor of floors) {
        const b = behind(el, floor)
        if (!b) return
        const fg = over([fg0[0], fg0[1], fg0[2], fg0[3] * b.opacity], b.base)
        const r = ratio(fg, b.base)
        if (!worst || r < worst.r) worst = { r, fg, bg: b.base }
      }
      const px = parseFloat(cs.fontSize),
        big = px >= 24 || (px >= 18.66 && +cs.fontWeight >= 700)
      if (worst.r < (big ? 3 : 4.5))
        out.push(`${what} "${sample}" ${worst.r.toFixed(2)}:1 (${hex(worst.fg)} on ${hex(worst.bg)}, ${px}px)`)
    }
    for (const root of document.querySelectorAll(scope)) {
      if (!shown(root)) continue
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      const seen = new Set()
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement,
          words = n.nodeValue.replace(/\s+/g, ' ').trim()
        if (!words || !el || seen.has(el) || el.closest('script, style, svg, option') || !shown(el)) continue
        seen.add(el)
        judge(el, getComputedStyle(el).color, 'text', words.slice(0, 30))
      }
      for (const el of root.querySelectorAll(
        'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=color]), textarea, select',
      )) {
        if (!shown(el)) continue
        if (el.value)
          judge(
            el,
            getComputedStyle(el).color,
            el.tagName === 'SELECT' ? 'choice' : 'typed',
            String(el.tagName === 'SELECT' ? el.selectedOptions[0]?.text : el.value).slice(0, 30),
          )
        if (el.placeholder && !el.value)
          judge(el, getComputedStyle(el, '::placeholder').color, 'hint', el.placeholder.slice(0, 30))
      }
    }
    return [...new Set(out)]
  }, scope)

// Bring the keyboard to a control the way a person does (Tab), then say how its mark looks.
// '' = a clear mark; otherwise what is wrong. A mark is an outline at least 2 px thick or a ring drawn round the
// control, in a colour that stands out 3 to 1 from the surface around it. A hidden box (an on/off switch) must show
// its mark on the part that is drawn. A mark drawn outside the control must not be cut off by a box round it.
export async function keyboardMark(page, target) {
  await target.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  if (!(await target.evaluate((el) => document.activeElement === el))) {
    // the control before it could not hand the focus back: walk to it
    await page.evaluate(() => document.activeElement?.blur())
    let there = false
    for (let i = 0; i < 150 && !there; i++) {
      await page.keyboard.press('Tab')
      there = await target.evaluate((el) => document.activeElement === el)
    }
    if (!there) return 'the Tab key never reaches it'
  }
  return target.evaluate((el) => {
    const lin = (c) => {
      c /= 255
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2])
    const ratio = (a, b) => {
      const x = lum(a),
        y = lum(b)
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
    }
    const rgba = (s) => {
      const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)/.exec(s || '')
      return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null
    }
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1)
    const surface = (from) => {
      const layers = []
      for (let a = from; a; a = a.parentElement) {
        const c = rgba(getComputedStyle(a).backgroundColor)
        if (c && c[3] > 0) {
          layers.push(c)
          if (c[3] === 1) break
        }
      }
      let base = [255, 255, 255, 1]
      for (let i = layers.length - 1; i >= 0; i--) base = over(layers[i], base)
      return base
    }
    const r = el.getBoundingClientRect()
    const hidden = r.width < 2 || r.height < 2 || +getComputedStyle(el).opacity === 0
    const drawn = hidden ? el.nextElementSibling : el
    if (!drawn) return 'the control is invisible and nothing next to it shows the mark'
    const cs = getComputedStyle(drawn)
    // a mark inside the control is seen against the control; one outside it, against the surface around it
    const inside = parseFloat(cs.outlineOffset) < 0
    const around = surface(inside ? drawn : drawn.parentElement)
    const marks = []
    if (cs.outlineStyle === 'auto') return ''
    if (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) marks.push(rgba(cs.outlineColor))
    for (const part of cs.boxShadow === 'none' ? [] : cs.boxShadow.split(/,(?![^(]*\))/)) {
      const nums = part
        .replace(/rgba?\([^)]*\)/, '')
        .trim()
        .split(/\s+/)
        .map(parseFloat)
      if (!/inset/.test(part) && nums[0] === 0 && nums[1] === 0 && nums[2] === 0 && nums[3] >= 2) marks.push(rgba(part))
    }
    if (!marks.length) return 'no mark at all'
    const best = Math.max(...marks.filter(Boolean).map((c) => ratio(over(c, around), around)))
    if (best < 3) return `the mark is too faint to see (${best.toFixed(2)}:1)`
    // a mark drawn outside the control must fit inside every box that cuts off what sticks out of it
    if (!inside && cs.outlineStyle !== 'none') {
      const grow = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth),
        d = drawn.getBoundingClientRect()
      for (let a = drawn.parentElement; a; a = a.parentElement) {
        const acs = getComputedStyle(a)
        if (acs.overflowX === 'visible' && acs.overflowY === 'visible') continue
        const b = a.getBoundingClientRect(),
          left = b.left + a.clientLeft,
          top = b.top + a.clientTop
        if (
          d.left - grow < left - 0.5 ||
          d.top - grow < top - 0.5 ||
          d.right + grow > left + a.clientWidth + 0.5 ||
          d.bottom + grow > top + a.clientHeight + 0.5
        )
          return 'the mark is cut off by the box round it'
      }
    }
    return ''
  })
}

// Can a finger hit it? Round the middle of the control, at least 44 px across and 44 px down must take the tap:
// the control itself or its label. A round button counts: the four points checked off the cross are inside a
// 44 px circle. '' = yes; otherwise the size it really has.
// Two measures are used together. Asking the browser what is under each pixel sees a tap area that is bigger than
// the drawn control (the space round an on/off switch), and sees when something lies over part of it. But where
// two layers meet (the edge of a scrolling list, the top bar) the browser gives the last pixel row to one or the
// other, so the drawn box is measured as well: the tap area only counts as bigger than the box when it is clearly
// bigger (2 px or more), and only as smaller when more than one pixel of the box is covered.
export const tooSmallToTap = (target) =>
  target.evaluate(async (el) => {
    // a pop-up that is still growing into place measures smaller than it will be
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
        .map((a) => a.finished.catch(() => {})),
    )
    el.scrollIntoView({ block: 'center', inline: 'center' })
    const r = el.getBoundingClientRect(),
      cx = Math.floor(r.left + r.width / 2),
      cy = Math.floor(r.top + r.height / 2)
    const mine = (hit) =>
      !!hit &&
      (el.contains(hit) ||
        [...(el.labels || [])].some((l) => l.contains(hit)) ||
        (el.closest('label')?.contains(hit) ?? false))
    // one whole pixel at a time, asked a quarter of a pixel inside it so that no rounding moves the question to its neighbour
    const at = (dx, dy) => mine(document.elementFromPoint(cx + dx + 0.25, cy + dy + 0.25))
    const run = (dx, dy) => {
      let n = 0
      while (n < 30 && at(dx * (n + 1), dy * (n + 1))) n++
      return n
    }
    if (!at(0, 0)) return 'something else lies over it'
    const boxes = [el, ...(el.labels || []), el.closest('label')].filter(Boolean).map((e) => e.getBoundingClientRect())
    const boxW = Math.max(...boxes.map((b) => b.right)) - Math.min(...boxes.map((b) => b.left)),
      boxH = Math.max(...boxes.map((b) => b.bottom)) - Math.min(...boxes.map((b) => b.top))
    const size = (taps, box) => Math.floor((taps >= box + 2 || taps < box - 1.01 ? taps : box) + 0.01)
    const w = size(1 + run(-1, 0) + run(1, 0), boxW),
      h = size(1 + run(0, -1) + run(0, 1), boxH)
    const round = [
      [-15, -15],
      [15, -15],
      [-15, 15],
      [15, 15],
    ].every(([dx, dy]) => at(dx, dy))
    return w >= 44 && h >= 44 && round ? '' : `only ${Math.min(w, 44)} × ${Math.min(h, 44)} px answers the tap`
  })

// What changes on a control while the mouse button or a finger is held down on it ('' = nothing: it looks dead).
export async function pressedLook(page, target) {
  const look = () =>
    target.evaluate((el) => {
      const cs = getComputedStyle(el)
      return [cs.backgroundColor, cs.filter, cs.transform, cs.boxShadow, cs.color, cs.borderTopColor].join(' | ')
    })
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const resting = await look()
  await page.mouse.down()
  const held = await look()
  await page.mouse.move(2, 2)
  await page.mouse.up() // let go somewhere else, so nothing is pressed for real
  return held === resting ? '' : held
}

// every page of the Back Office menu, in menu order: each main choice is opened in turn
export async function officePages(page) {
  const all = []
  const look = () => page.locator('.bo-nav [data-page]').evaluateAll((els) => els.map((e) => e.dataset.page))
  const groups = await page.locator('.bo-nav [data-group]').evaluateAll((els) => els.map((e) => e.dataset.group))
  for (const g of groups) {
    const b = page.locator(`.bo-nav [data-group="${g}"]`)
    if (await b.getAttribute('data-page')) continue
    await b.evaluate((e) => e.click())
    await page.waitForTimeout(30)
    all.push(...(await look()))
  }
  return [...new Set(all)]
}
