import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { typeMoney, showMoney } from '../../src/core/typeMoney.js'

// press keys one after the other at the end of the box; '<' is backspace
const press = (keys, start = '') => {
  let s = { text: start, value: '', free: false }
  const seen = []
  for (const k of keys) {
    s = typeMoney(s.text, k === '<' ? s.text.slice(0, -1) : s.text + k, s.free)
    seen.push(s.text)
  }
  return { ...s, seen }
}

test('digits fill in from the sen, like a bank app', () => {
  assert.deepEqual(press('5000').seen, ['0.05', '0.50', '5.00', '50.00'])
  assert.equal(press('5000').value, '50.00')
  assert.equal(press('125000').text, '1,250.00')
  assert.equal(press('125000').value, '1250.00')
  assert.equal(press('2190').value, '21.90')
})
test('backspace takes the last digit; the last one empties the box', () => {
  assert.deepEqual(press('5000<<<<').seen.slice(4), ['5.00', '0.50', '0.05', ''])
  assert.equal(press('5<').value, '')
  assert.equal(press('125000<').text, '125.00')
})
test('zero can be typed, and typing goes on from it', () => {
  assert.equal(press('0').value, '0.00')
  assert.equal(press('0500').value, '5.00')
})
test('a decimal point means what was typed is whole ringgit', () => {
  assert.equal(press('50.').value, '50')
  assert.equal(press('50.5').value, '50.5')
  assert.equal(press('0.0975').value, '0.0975')
  assert.equal(press('50.<<').text, '5')
  assert.equal(press('.5').value, '0.5')
  assert.equal(press('50,').value, '50', 'keyboards that have a comma there')
})
test('replacing the whole box starts again; a pasted amount keeps its point', () => {
  assert.equal(typeMoney('50.00', '7', false).value, '0.07')
  assert.equal(typeMoney('', '21.90', false).value, '21.90')
  assert.equal(typeMoney('50.00', '1,250.5', false).value, '1250.5')
  assert.equal(typeMoney('50.00', '1,250.5', false).text, '1,250.50')
  assert.equal(typeMoney('50.00', '', false).value, '')
})
test('a long cost can be corrected without losing its decimals', () => {
  assert.equal(typeMoney('0.0975', '0.097', false).value, '0.097')
  assert.equal(typeMoney('0.0975', '9', false).value, '0.09')
})
test('a key pressed with the cursor inside the amount counts at the end; a paste is a paste', () => {
  assert.equal(typeMoney('50.00', '570.00', false, '7').value, '500.07')
  assert.equal(typeMoney('50.00', '750.00', false, '7').value, '500.07')
  assert.equal(typeMoney('50.00', '5.00', false, 'delete').value, '5.00')
  assert.equal(typeMoney('52.31', '5.31', false, 'delete').value, '5.23')
  assert.equal(typeMoney('5.00', '15.00', false, '15.00').value, '15.00', 'pasted over')
  assert.equal(typeMoney('50.00', '7', false, '7').value, '0.07', 'all of it selected')
  assert.equal(typeMoney('50.5', '570.5', true, '7').value, '50.57', 'the same in ordinary typing')
})
test('it stops at 9,999,999.99 and keeps letters out', () => {
  assert.equal(press('99999999999').value, '9999999.99')
  assert.equal(press('5a0b').value, '0.50')
})
test('a minus is kept', () => {
  assert.equal(press('-500').value, '-5.00')
})
test('stored amounts are shown in full', () => {
  assert.equal(showMoney(21.9), '21.90')
  assert.equal(showMoney('1250'), '1,250.00')
  assert.equal(showMoney(0.0975), '0.0975')
  assert.equal(showMoney(0.1 + 0.2), '0.30')
  assert.equal(showMoney(0), '0.00')
  assert.equal(showMoney(''), '')
  assert.equal(showMoney(null), '')
  assert.equal(showMoney(1234567.891), '1,234,567.891')
})
test('a cost keeps four decimals', async () => {
  const { r4 } = await import('../../src/core/format.js')
  assert.equal(r4('0.0975'), 0.0975)
  assert.equal(r4(1.23456), 1.2346)
  assert.equal(r4(''), 0)
  assert.equal(r4('12.10'), 12.1)
})
