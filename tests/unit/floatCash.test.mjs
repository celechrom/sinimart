// A new shift starts at the usual float (RM 50) or at 0 without a manager: the owner collects the cash after every shift.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { usualFloat, floatDiffers } = await import('../../src/money/shiftSummary.js')

test('the usual starting cash is RM 50 until the owner sets another amount', () => {
  assert.equal(usualFloat({}), 50)
  assert.equal(usualFloat(undefined), 50)
  assert.equal(usualFloat({ floatCash: '' }), 50)
  assert.equal(usualFloat({ floatCash: 'abc' }), 50)
  assert.equal(usualFloat({ floatCash: -5 }), 50)
  assert.equal(usualFloat({ floatCash: 100 }), 100)
  assert.equal(usualFloat({ floatCash: '80' }), 80)
  assert.equal(usualFloat({ floatCash: 0 }), 0)
})

test('starting with 0 or the usual float needs no manager, however much the last shift counted', () => {
  assert.equal(floatDiffers(50, 426, 50), false)   // the case at the till: counted RM 426, started with RM 50
  assert.equal(floatDiffers('50', 426, 50), false)
  assert.equal(floatDiffers(0, 426, 50), false)
  assert.equal(floatDiffers('', 426, 50), false)    // an empty box is 0
  assert.equal(floatDiffers(100, 426, 100), false)  // the owner's usual float is RM 100
})

test('any other starting cash must match the last count (within RM 2), or a manager approves it', () => {
  assert.equal(floatDiffers(120, 426, 50), true)
  assert.equal(floatDiffers(426, 426, 50), false)
  assert.equal(floatDiffers(427.5, 426, 50), false)
  assert.equal(floatDiffers(429, 426, 50), true)
  assert.equal(floatDiffers(80, 0, 50), true)
})
