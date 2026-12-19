// The Malay text is matched to the exact English on screen. A Malay line whose English is no longer anywhere
// in the app does nothing: either the English was reworded (the Malay must follow) or it is gone.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const { MS } = await import('../../src/core/i18n-ms.js')
const dir = new URL('../../src/', import.meta.url)
const code = readdirSync(dir, { recursive: true })
  .filter((f) => /\.jsx?$/.test(f) && !/i18n/.test(f))
  .map((f) => readFileSync(new URL(f, dir), 'utf8'))
  .join('\n')
  .replace(/\s+/g, ' ')
// English put together from pieces in the code
const BUILT = new Set(['Price (not allowed for your role)'])

test('every Malay line still has its English in the app', () => {
  const lower = code.toLowerCase()
  const gone = Object.keys(MS).filter(
    (k) =>
      !BUILT.has(k) && !code.includes(k) && !code.includes(k.replace(/'/g, "\\'")) && !lower.includes(k.toLowerCase()),
  )
  assert.deepEqual(gone, [], 'reword the Malay key to the new English, or remove it')
})

// ── The translator's short cuts (an answer is remembered; a pattern is only tried on a text that begins like it)
// must not change a single answer. The plain way is kept here and the quick one is held to it. ──
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
globalThis.window ??= globalThis
const { MS_PATTERNS } = await import('../../src/core/i18n-ms.js')
const { tr, fixedStart } = await import('../../src/core/i18n.js')

const cap = (k) => k.charAt(0) + k.slice(1).toLowerCase()
function trPlain(text) {
  if (text == null) return text
  const raw = String(text)
  const key = raw.trim()
  if (!key) return raw
  let out = MS[key]
  if (out === undefined && /[a-z]/.test(key) && key === key.toUpperCase()) {
    const v = MS[cap(key)]
    if (v !== undefined) out = v.toUpperCase()
  }
  if (out === undefined)
    for (const [re, rep] of MS_PATTERNS) {
      if (re.test(key)) {
        out = key.replace(re, rep)
        break
      }
    }
  if (out === undefined) return raw
  return raw.replace(key, out)
}
// A text that a pattern matches, made from the pattern itself: (\d+) → 7, (.+) → Ab, items? → items or item.
function sampleOf(re, optional) {
  const src = re.source
  let k = 0
  const fromClass = (body, not) => (not ? 'x' : /\\d/.test(body) ? '7' : /A-Z/.test(body) ? 'A' : body[0])
  const alt = () => {
    const first = seq()
    while (src[k] === '|') {
      k++
      seq()
    }
    return first
  }
  const seq = () => {
    let out = ''
    while (k < src.length && src[k] !== '|' && src[k] !== ')') out += many(atom())
    return out
  }
  const atom = () => {
    const c = src[k++]
    if (c === '(') {
      const v = alt()
      k++
      return v
    }
    if (c === '[') {
      const not = src[k] === '^'
      let body = ''
      while (src[k] !== ']') {
        if (src[k] === '\\') body += src[k++]
        body += src[k++]
      }
      k++
      return fromClass(body, not)
    }
    if (c === '\\') {
      const e = src[k++]
      return e === 'd' ? '7' : e === 'S' ? 'RM' : e === 'b' ? '' : e
    }
    return c === '.' ? 'Ab' : c === '^' || c === '$' ? '' : c
  }
  const many = (v) => {
    const q = src[k]
    if (q === '?' || q === '*' || q === '+') {
      k++
      if (src[k] === '?') k++
      return q === '+' || optional ? v : ''
    }
    if (q === '{') {
      const m = /^\{(\d+)(,\d*)?\}/.exec(src.slice(k))
      k += m[0].length
      return v.repeat(Number(m[1]))
    }
    return v
  }
  return alt()
}
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
const samples = MS_PATTERNS.flatMap(([re]) => [sampleOf(re, true), sampleOf(re, false)].map((text) => ({ re, text })))

test('the made-up texts really are texts the patterns translate', () => {
  for (const { re, text } of samples) assert.ok(re.test(text), `"${text}" is not matched by ${re}`)
  assert.ok(samples.length >= 200)
})

test('tr() answers the same with its short cuts as without', () => {
  const rnd = rng(4)
  const texts = []
  for (const k of Object.keys(MS)) texts.push(k, k.toUpperCase(), k.toLowerCase(), `  ${k}\n`, k + '.', 'x ' + k)
  for (const { text } of samples)
    texts.push(text, text.toUpperCase(), text.toLowerCase(), ` ${text} `, text + ' x', 'x' + text, text.slice(1))
  const WORDS = ['MILO', 'NESCAFE', 'ROTI', 'GULA', 'Remove', 'Note:', 'last', 'Items from', 'RM', '12', '3 FOR']
  for (let k = 0; k < 500; k++) {
    const w = () => WORDS[Math.floor(rnd() * WORDS.length)]
    texts.push(
      `${w()} ${w()} ${Math.floor(rnd() * 500)}G`,
      `RM ${(rnd() * 300).toFixed(2)}`,
      `${Math.floor(rnd() * 40)} left`,
      `${Math.floor(rnd() * 9)} × ${w()}`,
      `${Math.floor(rnd() * 30)} items`,
      `${1 + Math.floor(rnd() * 28)} Dec 2026, 10:${10 + Math.floor(rnd() * 49)}`,
    )
  }
  texts.push('', '   ', '\n', null, undefined, 0, 12.5, true, 'Tiket (3)', '+2 more than sent — taken off Hamilton')
  let changed = 0
  // twice over, the second time in another order: an answer that was remembered must be the same answer
  for (const list of [texts, [...texts].reverse()])
    for (const t of list) {
      const quick = tr(t, 'ms')
      assert.equal(quick, trPlain(t), JSON.stringify(t))
      if (quick !== t) changed++
    }
  assert.ok(texts.length > 9000 && changed > 4000, `${texts.length} texts, ${changed} translated`)
  // English stays English, whatever was remembered for Malay
  assert.equal(tr('Remove MILO', 'en'), 'Remove MILO')
  assert.equal(tr('Remove MILO', 'ms'), 'Buang MILO')
})

test('the fixed beginning of a pattern is only what every match must begin with', () => {
  const cases = [
    [/^Note: (.+)$/, 'Note: '],
    [/^Show more \((\d+) more\)$/, 'Show more ('],
    [/^\+([\d.]+) more than sent$/, '+'],
    [/^· cash (.+)$/, '· cash '],
    [/^SHOW DUITNOW QR(.*)$/, 'SHOW DUITNOW QR'],
    [/^items? left$/, 'item'],
    [/^a+b$/, 'a'],
    [/^a*b$/, ''],
    [/^ab{2,3}c$/, 'a'],
    [new RegExp('^a/b\\-c\\.d\\?$'), 'a/b-c.d?'], // (written this way: \- in a pattern is flagged as not needed)
    [/^a\|b$/, 'a|b'],
    [/^a.b$/, 'a'],
    [/^a\d$/, 'a'],
    [/^ab(?=c)/, 'ab'],
    [/^(\d+) items?$/, ''],
    [/^[ab]c$/, ''],
    [/^\bword$/, ''],
    [/^$/, ''],
    [/^abc$/, 'abc'],
    // a second way to match need not begin the same
    [/^abc|def$/, ''],
    [/^a[|]b|c$/, ''],
    [/^a(b|c)d$/, 'a'],
    // not anchored at the start, or matched in another way than letter for letter
    [/abc$/, ''],
    [/^Abc$/i, ''],
    [/^abc$/m, ''],
  ]
  for (const [re, want] of cases) assert.equal(fixedStart(re), want, String(re))
  for (const { re, text } of samples)
    assert.ok(text.startsWith(fixedStart(re)), `"${text}" does not begin with "${fixedStart(re)}" (${re})`)
  // most patterns have one, or the short cut is not worth having
  assert.ok(MS_PATTERNS.filter(([re]) => fixedStart(re)).length > MS_PATTERNS.length / 2)
})

test('a text is worked out once: asked again, no pattern is tried, and the first time only those that could match', () => {
  let tried = 0
  for (const [re] of MS_PATTERNS) {
    const real = re.test.bind(re)
    re.test = (s) => (tried++, real(s))
  }
  try {
    const name = 'KOPI KAW 3IN1 (fresh for this test)'
    assert.equal(tr(name, 'ms'), name)
    assert.ok(tried > 0 && tried < MS_PATTERNS.length / 2, `${tried} of ${MS_PATTERNS.length} patterns tried`)
    tried = 0
    assert.equal(tr(name, 'ms'), name)
    assert.equal(tr('Remove ' + name, 'ms'), 'Buang ' + name)
    const first = tried
    assert.equal(tr('Remove ' + name, 'ms'), 'Buang ' + name)
    assert.equal(tried, first)
    // what is remembered has an end: after thousands of other texts an old one is worked out again, and still right
    for (let k = 0; k < 12000; k++) tr('ITEM NUMBER ' + k, 'ms')
    tried = 0
    assert.equal(tr('Remove ' + name, 'ms'), 'Buang ' + name)
    assert.equal(tr(name, 'ms'), name)
    assert.ok(tried > 0, 'nothing is ever forgotten')
  } finally {
    for (const [re] of MS_PATTERNS) delete re.test
  }
})
