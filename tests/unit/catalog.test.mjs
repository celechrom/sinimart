// Finding items: every barcode of an item (main, extra, carton) works in scans and in search boxes.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { findCode, findBarcode, matchesText, searchItems, priceOf, levelPrice } =
  await import('../../src/items/catalog.js')

const milo = {
  id: 'i1',
  name: 'MILO 1KG',
  sku: 'SM-1',
  barcode: '111',
  barcodes: ['112'],
  units: [{ id: 'u1', name: 'CARTON', qty: 12, barcode: '113', price: 250 }],
  price: 21.9,
  priceBy: { st_2: 22.5 },
  levelPrices: { lv_w: 20 },
}
const sugar = { id: 'i2', name: 'SUGAR 1KG', sku: 'SM-2', barcode: '221', price: 2.85 }
const items = [sugar, milo]

test('a scan finds the item by its main, extra or carton barcode, then by SKU', () => {
  assert.equal(findCode(items, '111').item, milo)
  assert.equal(findCode(items, '112').item, milo)
  const carton = findCode(items, ' 113 ')
  assert.equal(carton.item, milo)
  assert.equal(carton.unit.name, 'CARTON')
  assert.equal(findCode(items, 'sm-2').item, sugar)
  assert.equal(findBarcode(items, 'SM-2'), null, 'a SKU is not a barcode')
  assert.equal(findCode(items, ''), null)
})

test('search boxes look through names, SKUs and every barcode', () => {
  assert.ok(matchesText(milo, 'milo'))
  assert.ok(matchesText(milo, '113'), 'carton barcode')
  assert.ok(matchesText(milo, '112'), 'extra barcode')
  assert.ok(!matchesText(sugar, 'milo'))
  assert.deepEqual(
    searchItems(items, '1kg').map((i) => i.id),
    ['i2', 'i1'],
    'keeps the A–Z order of the list',
  )
  assert.deepEqual(
    searchItems(items, 'sug').map((i) => i.id),
    ['i2'],
  )
  assert.deepEqual(searchItems(items, '  '), [])
})

test('a shop price and a price list replace the item price only when set', () => {
  assert.equal(priceOf(milo, 'st_2'), 22.5)
  assert.equal(priceOf(milo, 'st_1'), 21.9)
  assert.equal(levelPrice(milo, 'lv_w'), 20)
  assert.equal(levelPrice(sugar, 'lv_w'), null)
})
