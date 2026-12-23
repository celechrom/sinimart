// Smart search: the words typed can be in any order, and small differences in writing do not matter.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { finder } = await import('../../src/core/search.js')
const { searchItems, matchesText } = await import('../../src/items/catalog.js')

const item = (name, more = {}) => ({ id: name, name, ...more })
const shop = [
  item('100 PLUS ORIGINAL 1.5L', { barcode: '9556404100019' }),
  item('7-UP 320ML'),
  item('CAFFÈ LATTE 240ML'),
  item('COCA-COLA ZERO 320ML'),
  item('MI SEDAAP GORENG 90G', { sku: '261210000123', barcode: '8998866200301' }),
  item('SUP MI KARI', { barcode: '8998866200999' }),
  item('TEA PEACH 15L'),
]
const names = (q) => searchItems(shop, q).map((i) => i.name)

test('item words can be typed in any order', () => {
  assert.deepEqual(names('goreng sedaap'), ['MI SEDAAP GORENG 90G'])
  assert.deepEqual(names('320 zero coca'), ['COCA-COLA ZERO 320ML'])
  assert.deepEqual(names('  90g   mi '), ['MI SEDAAP GORENG 90G'])
})
test('every word typed must be there', () => {
  assert.deepEqual(names('sedaap kari'), [])
})
test('spaces, dashes and accents make no difference', () => {
  assert.deepEqual(names('7up'), ['7-UP 320ML'])
  assert.deepEqual(names('100plus'), ['100 PLUS ORIGINAL 1.5L'])
  assert.deepEqual(names('coca cola'), ['COCA-COLA ZERO 320ML'])
  assert.deepEqual(names('cocacola'), ['COCA-COLA ZERO 320ML'])
  assert.deepEqual(names('caffe 240 ml'), ['CAFFÈ LATTE 240ML'])
  assert.deepEqual(names('zero & coca'), ['COCA-COLA ZERO 320ML'])
})
test('1.5L is not 15L, and letters across two words are not a word', () => {
  assert.deepEqual(names('1.5l'), ['100 PLUS ORIGINAL 1.5L'])
  assert.deepEqual(names('15l'), ['TEA PEACH 15L'])
  assert.deepEqual(names('ape'), [])
})
test('a word can be the name and another the barcode or SKU', () => {
  assert.deepEqual(names('goreng 200301'), ['MI SEDAAP GORENG 90G'])
  assert.deepEqual(names('261210000123'), ['MI SEDAAP GORENG 90G'])
})
test('a small number beside a word is a size, not a piece of a barcode', () => {
  assert.deepEqual(names('mi 200'), [])
  assert.deepEqual(names('200').length, 2, 'alone it still finds barcodes')
})
test('the exact wording comes first, then words that begin with what was typed', () => {
  const list = ['KEROPOK SUSU ROTI', 'XROTI SUSUX', 'BIG ROTI SUSU', 'ROTI SUSU'].map((n) => item(n))
  assert.deepEqual(
    searchItems(list, 'roti susu').map((i) => i.name),
    ['ROTI SUSU', 'BIG ROTI SUSU', 'KEROPOK SUSU ROTI', 'XROTI SUSUX'],
  )
})
test('only signs typed looks for those signs', () => {
  assert.ok(matchesText(item('GULA 50%'), '%'))
  assert.ok(!matchesText(item('GULA'), '%'))
})
test('other lists: words in any order across everything a row says', () => {
  const find = finder('siti  aminah')
  assert.ok(find('Aminah binti Ali', null, undefined, 'Siti'))
  assert.ok(!find('Aminah'))
  assert.ok(finder('  ')('anything'))
  assert.ok(finder('012-345 6789')('Ali', '0123456789'), 'a phone number however it is typed')
  assert.ok(finder('محمد')('محمد علي'))
  assert.ok(finder('牛奶')('鲜牛奶 1L'))
})
