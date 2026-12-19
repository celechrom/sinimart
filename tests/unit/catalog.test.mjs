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

// What a scan at the till is: a pack, an item, a weighed item, a customer
const { readCode } = await import('../../src/items/catalog.js')

test('a scanned code is read as a pack, an item, a weighed item or a customer, in that order', () => {
  const apples = { id: 'i3', name: 'EPAL', barcode: '2012345000009', soldBy: 'weight', price: 12 }
  // (its number shares the first four digits with the apples' and it comes first in the list)
  const grapes = { id: 'i4', name: 'ANGGUR', barcode: '2012399000004', soldBy: 'weight', price: 30 }
  const stock = [sugar, milo, grapes, apples]
  const ali = { id: 'c1', name: 'ALI', code: 'M-0007', phone: '+60 12-345 6789' }
  const siti = { id: 'c2', name: 'SITI', phone: '0198887777', priceLevelId: 'lv_w' }
  const people = [ali, siti]
  // a carton's barcode is the carton; an item's own or extra barcode, or its SKU, is the item
  assert.deepEqual(readCode(' 113 ', stock, people), { item: milo, pack: milo.units[0] })
  assert.deepEqual(readCode('112', stock, people), { item: milo })
  assert.deepEqual(readCode('sm-2', stock, people), { item: sugar })
  // a scale label: 2 + the item's 5-digit number + the weight in grams + a check digit
  assert.deepEqual(readCode('2012345012504', stock, people), { item: apples, kg: 1.25 })
  assert.deepEqual(readCode('2012345000355', stock, people), { item: apples, kg: 0.035 })
  assert.deepEqual(readCode('2012399020007', stock, people), { item: grapes, kg: 2 })
  assert.deepEqual(readCode(' 2012345012504\n', stock, people), { item: apples, kg: 1.25 })
  // … a label that says 0 g is just the item (the till then asks for the weight), and so is its own barcode
  assert.deepEqual(readCode('2012345000001', stock, people), { item: apples })
  assert.deepEqual(readCode('2012345000009', stock, people), { item: apples })
  // … and a label for an item the shop does not have is nothing
  assert.equal(readCode('2099999012504', stock, people), null)
  // a member card, or a phone number however it is written (9 digits or more)
  assert.deepEqual(readCode('M-0007', stock, people), { customer: ali })
  assert.deepEqual(readCode(' M-0007 ', stock, people), { customer: ali })
  assert.deepEqual(readCode('0123456789', stock, people), { customer: ali })
  assert.deepEqual(readCode('60123456789', stock, people), { customer: ali })
  assert.deepEqual(readCode('019-888 7777', stock, people), { customer: siti })
  assert.equal(readCode('6789', stock, people), null)
  assert.equal(readCode('m-0007', stock, people), null) // a card number is matched as it is written
  // an item wins over a customer with the same code
  assert.deepEqual(readCode('111', stock, [{ id: 'c3', code: '111' }]), { item: milo })
  assert.equal(readCode('nothing like it', stock, people), null)
  assert.equal(readCode('   ', stock, people), null)
})
