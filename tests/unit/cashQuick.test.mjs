import test from 'node:test'
import assert from 'node:assert/strict'
import { cashOptions } from '../../src/money/cashQuick.js'

test('quick cash buttons', () => {
  assert.deepEqual(cashOptions(2.5), [2.5, 3, 5, 10, 20, 50, 100])
  assert.deepEqual(cashOptions(27.5), [27.5, 28, 30, 50, 100])
  assert.deepEqual(cashOptions(3.5), [3.5, 4, 5, 10, 20, 50, 100])
  assert.deepEqual(cashOptions(17.3), [17.3, 18, 20, 50, 100])
  assert.deepEqual(cashOptions(62), [62, 65, 70, 100])
  assert.deepEqual(cashOptions(100), [100])
  assert.deepEqual(cashOptions(137.5), [137.5, 138, 140, 150, 200])
  assert.deepEqual(cashOptions(0), [])
  assert.deepEqual(cashOptions(-3), [])
})
test('every option covers the amount due and the first is the exact amount', () => {
  for (let c = 5; c <= 30000; c += 5) {
    const due = c / 100,
      o = cashOptions(due)
    assert.equal(o[0], due)
    assert.ok(o.every((v) => v >= due))
    assert.equal(new Set(o).size, o.length)
  }
})
