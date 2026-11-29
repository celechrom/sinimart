// ---------- Bahasa Melayu for the POS, customer display and receipts ----------
// The POS screens are translated on the fly: text on screen that matches the
// dictionary is swapped for the Malay version (English stays the source text).
// Receipts use their own language setting (Back Office → Settings).
import { MS, MS_PATTERNS } from './i18n-ms'

const KEY = 'sinimart-lang'
export const getLang = () => { try { return localStorage.getItem(KEY) || 'en' } catch { return 'en' } }
export const setLang = (l) => { try { localStorage.setItem(KEY, l) } catch { /* */ } }

export function tr(text, lang = getLang()) {
  if (lang !== 'ms' || text == null) return text
  const raw = String(text)
  const key = raw.trim()
  if (!key) return raw
  let out = MS[key]
  if (out === undefined && /[a-z]/.test(key) && key === key.toUpperCase()) { const v = MS[cap(key)]; if (v !== undefined) out = v.toUpperCase() }
  if (out === undefined) for (const [re, rep] of MS_PATTERNS) { if (re.test(key)) { out = key.replace(re, rep); break } }
  if (out === undefined) return raw
  return raw.replace(key, out)
}
const cap = (k) => k.charAt(0) + k.slice(1).toLowerCase()

// Translate the page as React draws it. Only text nodes and a few attributes are
// changed in place (never replaced), so React keeps working normally.
export function startTranslator(root = document.body) {
  if (getLang() !== 'ms' || typeof MutationObserver === 'undefined') return () => {}
  const skip = (n) => { const el = n.nodeType === 3 ? n.parentElement : n; return !el || !!el.closest?.('[data-notr], input, textarea, script, style') }
  const doText = (n) => { if (skip(n)) return; const v = n.nodeValue; const t = tr(v, 'ms'); if (t !== v) n.nodeValue = t }
  const doAttrs = (el) => { if (el.closest?.('[data-notr]')) return; for (const a of ['placeholder', 'title', 'aria-label']) { const v = el.getAttribute?.(a); if (v) { const t = tr(v, 'ms'); if (t !== v) el.setAttribute(a, t) } } }
  const walk = (n) => {
    if (n.nodeType === 3) return doText(n)
    if (n.nodeType !== 1) return
    doAttrs(n)
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let x = w.nextNode(); x; x = w.nextNode()) { if (x.nodeType === 3) doText(x); else doAttrs(x) }
  }
  walk(root)
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') doText(m.target)
      else if (m.type === 'attributes') doAttrs(m.target)
      else for (const n of m.addedNodes) walk(n)
    }
  })
  obs.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title', 'aria-label'] })
  document.documentElement.lang = 'ms'
  return () => obs.disconnect()
}
