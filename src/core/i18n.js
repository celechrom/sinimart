// Bahasa Melayu for the POS, customer display and receipts
// The POS screens are translated on the fly: text on screen that matches the
// dictionary is swapped for the Malay version (English stays the source text).
// Receipts use their own language setting (Back Office → Settings).
import { useEffect, useState } from 'react'
import { MS, MS_PATTERNS } from './i18n-ms'
import { readText, writeText } from './device'

const KEY = 'sinimart-lang'
export const getLang = () => readText(KEY, 'en')
export const setLang = (l) => writeText(KEY, l)

// The text every match of a pattern must begin with: 'Note: ' for /^Note: (.+)$/. '' when there is none, or when
// that cannot be told for sure (a flag, no ^, an "or" at the top level).
export function fixedStart(re) {
  const src = re.source
  if (re.flags || src[0] !== '^') return ''
  let depth = 0,
    inClass = false
  for (let k = 0; k < src.length; k++) {
    const c = src[k]
    if (c === '\\') k++
    else if (inClass) inClass = c !== ']'
    else if (c === '[') inClass = true
    else if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === '|' && !depth) return ''
  }
  let start = ''
  for (let k = 1; k < src.length; k++) {
    let c = src[k]
    if (c === '\\') {
      c = src[++k]
      if (c === undefined || /[A-Za-z0-9]/.test(c)) break // \d, \b, \n …: not one plain character
    } else if ('^$.|?*+()[]{}'.includes(c)) break
    const next = src[k + 1]
    if (next === '?' || next === '*' || next === '{') break // this character may be missing
    start += c
  }
  return start
}
// a pattern is only tried on a text that begins like it (most texts on screen are item names and prices, which no
// pattern matches: all 118 were tried on each of them)
const PATTERNS = MS_PATTERNS.map(([re, rep]) => ({ re, rep, start: fixedStart(re) }))

function toMalay(raw) {
  const key = raw.trim()
  if (!key) return raw
  // (own entries only: every object also has words like "toString"). Texts in capitals have entries of their own; a
  // general "capitals → translate the normal form" rule would also translate names the owner typed in capitals.
  let out = Object.hasOwn(MS, key) ? MS[key] : undefined
  if (out === undefined)
    for (const p of PATTERNS) {
      if ((!p.start || key.startsWith(p.start)) && p.re.test(key)) {
        out = key.replace(p.re, p.rep)
        break
      }
    }
  if (out === undefined) return raw
  return raw.replace(key, out)
}
// The same texts are drawn again and again: an answer is worked out once and remembered (the newest few thousand).
const answers = new Map()
const MAX_ANSWERS = 5000
export function tr(text, lang = getLang()) {
  if (lang !== 'ms' || text == null) return text
  const raw = String(text)
  let out = answers.get(raw)
  if (out === undefined) {
    out = toMalay(raw)
    if (answers.size >= MAX_ANSWERS) answers.clear()
    answers.set(raw, out)
  }
  return out
}

// Translate the page as React draws it. Only text nodes and a few attributes are
// changed in place (never replaced), so React keeps working normally. The English
// text is remembered, so the language can be switched back without reloading.
const origText = new WeakMap(),
  setText = new WeakMap(),
  origAttr = new WeakMap()
const ATTRS = ['placeholder', 'title', 'aria-label']
let running = null
export function startTranslator(root = document.body) {
  if (getLang() !== 'ms' || typeof MutationObserver === 'undefined') return () => {}
  if (running) return running
  const skip = (n) => {
    const el = n.nodeType === 3 ? n.parentElement : n
    return !el || !!el.closest?.('[data-notr], input, textarea, script, style')
  }
  const doText = (n) => {
    if (skip(n)) return
    const v = n.nodeValue
    if (setText.get(n) === v) return // already ours
    const t = tr(v, 'ms')
    origText.set(n, v)
    if (t !== v) {
      setText.set(n, t)
      n.nodeValue = t
    } else setText.delete(n)
  }
  const doAttrs = (el) => {
    if (el.closest?.('[data-notr]')) return
    for (const a of ATTRS) {
      const v = el.getAttribute?.(a)
      if (!v) continue
      const mem = origAttr.get(el) || {}
      if (mem[a]?.set === v) continue
      const t = tr(v, 'ms')
      mem[a] = { orig: v, set: t }
      origAttr.set(el, mem)
      if (t !== v) el.setAttribute(a, t)
    }
  }
  const walk = (n) => {
    if (n.nodeType === 3) return doText(n)
    if (n.nodeType !== 1) return
    doAttrs(n)
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let x = w.nextNode(); x; x = w.nextNode()) {
      if (x.nodeType === 3) doText(x)
      else doAttrs(x)
    }
  }
  walk(root)
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target)
      else if (m.type === 'attributes') doAttrs(m.target)
      else for (const n of m.addedNodes) walk(n)
    }
  })
  obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS })
  document.documentElement.lang = 'ms'
  running = () => {
    obs.disconnect()
    running = null
    // put the English back
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let x = w.nextNode(); x; x = w.nextNode()) {
      if (x.nodeType === 3) {
        if (setText.has(x) && setText.get(x) === x.nodeValue) {
          x.nodeValue = origText.get(x)
          setText.delete(x)
        }
      } else {
        const mem = origAttr.get(x)
        if (mem) {
          for (const a of ATTRS) if (mem[a] && x.getAttribute(a) === mem[a].set) x.setAttribute(a, mem[a].orig)
          origAttr.delete(x)
        }
      }
    }
    document.documentElement.lang = 'en-GB'
  }
  return running
}
// switch language now, without reloading (POS, PIN screen, menu)
export function switchLang(l) {
  if (getLang() === l) return
  setLang(l)
  if (l === 'ms') startTranslator(document.body)
  else running?.()
  window.dispatchEvent(new Event('sm-lang'))
}
export function useLang() {
  const [l, setL] = useState(getLang())
  useEffect(() => {
    const f = () => setL(getLang())
    window.addEventListener('sm-lang', f)
    return () => window.removeEventListener('sm-lang', f)
  }, [])
  return l
}
