// Screens use the app's own icons, not emoji or typed tick and cross marks (anti-slop check 001, finding 16).
// Messages sent to the owner's phone keep theirs (the owner's call), and so do the festive symbols that fall on the
// customer display (cdsThemes.js, the owner asked for them).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../../src/', import.meta.url)
const MARK = /\p{Extended_Pictographic}|[✓✔✕✖✗✘]/gu
// a message for the owner's phone, not a screen: what is handed to one of these, or built as `const msg =` for them
const SENDS = /\b(?:notify|sendWhatsApp|sendTelegram)\(/g
const MSG = /\bconst msg =\s*[`'"]/g

// where the bracket opened at `open` closes (text inside quotes and `…${…}…` is stepped over)
function closing(code, open) {
  let depth = 0
  for (let i = open; i < code.length; i++) {
    const c = code[i]
    if (c === "'" || c === '"') {
      for (i++; i < code.length && code[i] !== c; i++) if (code[i] === '\\') i++
    } else if (c === '`') i = templateEnd(code, i)
    else if (c === '(' || c === '{' || c === '[') depth++
    else if ((c === ')' || c === '}' || c === ']') && --depth === 0) return i
  }
  return code.length
}
// where the `…` text that starts at `tick` ends
function templateEnd(code, tick) {
  for (let i = tick + 1; i < code.length; i++) {
    if (code[i] === '\\') i++
    else if (code[i] === '`') return i
    else if (code[i] === '$' && code[i + 1] === '{') i = closing(code, i + 1)
  }
  return code.length
}
// the stretches of a file that are messages for the owner's phone
function messages(code) {
  const out = []
  for (const m of code.matchAll(SENDS)) out.push([m.index, closing(code, m.index + m[0].length - 1)])
  for (const m of code.matchAll(MSG)) {
    const at = m.index + m[0].length - 1
    out.push([m.index, code[at] === '`' ? templateEnd(code, at) : code.indexOf(code[at], at + 1)])
  }
  return out
}
function marksOnScreens(code) {
  const ok = messages(code)
  const found = []
  for (const m of code.matchAll(MARK)) {
    if (ok.some(([a, b]) => m.index > a && m.index < b)) continue
    const line = code.slice(0, m.index).split('\n').length
    found.push(`${line}: ${code.split('\n')[line - 1].trim().slice(0, 90)}`)
  }
  return found
}

test('no emoji or typed tick and cross marks on any screen', () => {
  const found = []
  for (const f of readdirSync(dir, { recursive: true }).filter((f) => /\.jsx$/.test(f))) {
    found.push(...marksOnScreens(readFileSync(new URL(f, dir), 'utf8')).map((x) => `${f}:${x}`))
  }
  assert.deepEqual(found, [])
})

test('the check tells a screen from a message to the phone', () => {
  const screen = `export const A = () => (\n  <b>\n    ✓ Saved\n  </b>\n)\n`
  assert.equal(marksOnScreens(screen).length, 1)
  const sent =
    'notify(\n  db,\n  `🔐 ${n} wrong PINs (locked) on ${f(x)}`,\n)\nconst msg =\n  `🟠 ${name}\\n` + rest(a)\n'
  assert.deepEqual(marksOnScreens(sent), [])
  // after the message ends, a mark is on a screen again
  assert.equal(marksOnScreens(sent + 'const B = () => <i>✕</i>\n').length, 1)
  // a bracket inside the words of a message does not end it early
  assert.deepEqual(marksOnScreens("notify(db, 'x', 'closed :) 🏪')\n"), [])
})
