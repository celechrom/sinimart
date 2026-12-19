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
