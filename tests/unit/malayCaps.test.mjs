// Buttons written in capitals are translated on Malay screens; names the owner typed in capitals are not.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { tr } = await import('../../src/core/i18n.js')

test('the stock transfer buttons in capitals have Malay', () => {
  for (const k of ['DECLINE', 'CANCEL REQUEST', 'CANCEL TRANSFER', 'YES, RECEIVED SHORT', 'YES, RECEIVED MORE', 'SEND'])
    assert.notEqual(tr(k, 'ms'), k, k)
  assert.equal(tr('SEND', 'ms'), 'HANTAR')
})

test('a name in capitals is not translated just because a word like it has Malay', () => {
  for (const k of ['DRINKS', 'TOP UP', 'FROZEN', 'SNACKS']) assert.equal(tr(k, 'ms'), k)
})

test('a word every object has is not a translation', () => {
  for (const k of ['toString', 'constructor', 'hasOwnProperty', '__proto__', 'valueOf']) assert.equal(tr(k, 'ms'), k)
})
