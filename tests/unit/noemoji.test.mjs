// Screens use the app's own icons, not emoji or typed tick and cross marks (anti-slop check 001, finding 16).
// Messages sent to the owner's phone keep theirs (the owner's call), and so do the festive symbols that fall on the
// customer display (cdsThemes.js, the owner asked for them).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'

const dir = new URL('../../src/', import.meta.url)
const MARK = /\p{Extended_Pictographic}|[✓✔✕✖✗✘]/u
// a line that builds a message for the owner's phone, not a screen
const MESSAGE = /notify\(|sendWhatsApp\(|sendTelegram\(|const msg = /

test('no emoji or typed tick and cross marks on any screen', () => {
  const found = []
  for (const f of readdirSync(dir, { recursive: true }).filter((f) => /\.jsx$/.test(f))) {
    readFileSync(new URL(f, dir), 'utf8').split('\n').forEach((line, i) => {
      if (MARK.test(line) && !MESSAGE.test(line)) found.push(`${f}:${i + 1}: ${line.trim().slice(0, 90)}`)
    })
  }
  assert.deepEqual(found, [])
})
