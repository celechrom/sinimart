// Several suppliers per item, price history by supplier, and the QR that carries the sale amount by default.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const {
  supplierIdsOf,
  itemsOfSupplier,
  tagSupplier,
  untagSupplier,
  recordPurchase,
  buyHistory,
  pricesBySupplier,
  lastBuyFrom,
} = await import('../../src/stock/supplierItems.js')
const { saleQrText, qrAmountOn, parseEmv, crc16, crcOk } = await import('../../src/money/duitnow.js')
const { migrateMulti } = await import('../../src/core/model.js')
const { demoDb } = await import('../../src/core/demo.js')

const mk = () => ({
  suppliers: [
    { id: 'sp_aeon', name: 'AEON' },
    { id: 'sp_lotus', name: "Lotus's" },
    { id: 'sp_etika', name: 'Etika' },
  ],
  items: [
    { id: 'i_7up', name: '7-UP 325ML', supplierId: 'sp_aeon' },
    { id: 'i_100', name: '100 PLUS 325ML' },
    { id: 'i_par', name: 'T-SHIRT', hasVariants: true, supplierIds: ['sp_etika'] },
    { id: 'i_var', name: 'T-SHIRT M', parentId: 'i_par' },
  ],
  priceHistory: [],
})

test('an item can be bought from several suppliers; the main one counts too', () => {
  const d = mk()
  assert.deepEqual(supplierIdsOf(d, d.items[0]), ['sp_aeon'])
  tagSupplier(d.items[0], 'sp_lotus')
  tagSupplier(d.items[0], 'sp_etika')
  assert.deepEqual(supplierIdsOf(d, d.items[0]), ['sp_aeon', 'sp_lotus', 'sp_etika'])
  // tagging the main supplier again, or the same one twice, adds nothing
  assert.equal(tagSupplier(d.items[0], 'sp_aeon'), false)
  assert.equal(tagSupplier(d.items[0], 'sp_lotus'), false)
  assert.deepEqual(d.items[0].supplierIds, ['sp_lotus', 'sp_etika'])
})

test('choosing a supplier lists what can be bought from it, variants one by one', () => {
  const d = mk()
  tagSupplier(d.items[0], 'sp_lotus')
  assert.deepEqual(
    itemsOfSupplier(d, 'sp_lotus').map((i) => i.id),
    ['i_7up'],
  )
  assert.deepEqual(
    itemsOfSupplier(d, 'sp_aeon').map((i) => i.id),
    ['i_7up'],
  )
  // the T-shirt product has no stock itself; its variant takes the product's suppliers
  assert.deepEqual(
    itemsOfSupplier(d, 'sp_etika').map((i) => i.id),
    ['i_var'],
  )
  untagSupplier(d.items[0], 'sp_aeon') // the main supplier is cleared
  assert.equal(d.items[0].supplierId, null)
  assert.deepEqual(itemsOfSupplier(d, 'sp_aeon'), [])
})

test('every purchase keeps its supplier, so 2.79 and 2.81 show where each came from', () => {
  const d = mk()
  recordPurchase(d, { itemId: 'i_100', supplier: 'AEON', unitCost: 2.79, qty: 24, source: 'Invoice 1' })
  recordPurchase(d, { itemId: 'i_100', supplier: "lotus's", unitCost: 2.81, qty: 12, source: 'Invoice 2' })
  const log = buyHistory(d, 'i_100')
  assert.deepEqual(
    log.map((h) => [h.supplier, h.value]),
    [
      ["Lotus's", 2.81],
      ['AEON', 2.79],
    ],
  ) // newest first, the supplier's own spelling
  // buying from a supplier tags the item to it
  assert.deepEqual(supplierIdsOf(d, d.items[1]).sort(), ['sp_aeon', 'sp_lotus'])
  const rows = pricesBySupplier(d, d.items[1])
  assert.equal(rows.find((r) => r.id === 'sp_aeon').last.value, 2.79)
  assert.equal(rows.find((r) => r.id === 'sp_lotus').last.value, 2.81)
  assert.equal(lastBuyFrom(d, 'i_100', 'Aeon').value, 2.79)
  assert.equal(lastBuyFrom(d, 'i_100', 'Etika'), null)
})

test('a supplier that is not in the list yet is still kept by name; a zero price is not a purchase', () => {
  const d = mk()
  recordPurchase(d, { itemId: 'i_100', supplier: 'Pasar Borong', unitCost: 2.9, qty: 1 })
  assert.equal(recordPurchase(d, { itemId: 'i_100', supplier: 'AEON', unitCost: 0 }), null)
  assert.equal(buyHistory(d, 'i_100').length, 1)
  assert.deepEqual(supplierIdsOf(d, d.items[1]), []) // nothing to tag it to
  assert.equal(pricesBySupplier(d, d.items[1]).find((r) => r.name === 'Pasar Borong').last.value, 2.9)
})

test('the QR carries the sale amount unless the owner switched it off', () => {
  const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v
  const body =
    tlv('00', '01') +
    tlv('01', '11') +
    tlv('26', tlv('00', 'A0000006150001') + tlv('01', 'TESTBANK') + tlv('02', '1234567890')) +
    tlv('52', '5999') +
    tlv('53', '458') +
    tlv('58', 'MY') +
    tlv('59', 'SINI MART') +
    tlv('60', 'KUALA LUMPUR') +
    '6304'
  const payload = body + crc16(body)
  const db = { stores: [{ id: 's1', duitnowPayload: payload }], settings: {} }
  assert.ok(crcOk(payload))
  assert.equal(qrAmountOn({}), true) // nothing saved yet = on
  const withAmt = saleQrText(db, 's1', 12.5)
  assert.ok(crcOk(withAmt))
  assert.equal(parseEmv(withAmt).find((x) => x.id === '54').value, '12.50')
  assert.equal(parseEmv(withAmt).find((x) => x.id === '01').value, '12') // marked as a QR that carries an amount
  db.settings.duitnowAmount = false
  assert.equal(qrAmountOn(db.settings), false)
  assert.equal(saleQrText(db, 's1', 12.5), null) // switched off = the shop's normal QR
})

test('older data had the amount switch saved as OFF: it is turned on once, then the owner decides', () => {
  const old = demoDb()
  old.settings.duitnowAmount = false
  delete old.settings.qrAmountV1
  migrateMulti(old)
  assert.equal(old.settings.duitnowAmount, true)
  old.settings.duitnowAmount = false // the owner turns it off again
  migrateMulti(old)
  assert.equal(old.settings.duitnowAmount, false)
})
