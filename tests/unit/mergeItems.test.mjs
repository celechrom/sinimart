// Merging two items that are the same product: everything that pointed at the one let go now points at the one kept,
// and the one let go is gone (not kept hidden as "(merged)").
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { repointItem, finishMerge, mergeItems, mergeTarget, leftovers } = await import('../../src/items/mergeRules.js')

function shop() {
  return {
    stores: [{ id: 'st_1' }, { id: 'st_2' }],
    items: [
      { id: 'i_keep', name: 'TONG GARDEN PEANUTS HONEY ROASTED 40G', barcode: '111', stockBy: { st_1: 5 } },
      {
        id: 'i_old',
        name: 'TONG GARDEN HONEY PEANUTS',
        barcode: '222',
        barcodes: ['333'],
        stockBy: { st_1: 3, st_2: 12 },
      },
      { id: 'i_set', name: 'NUT HAMPER', bundle: [{ itemId: 'i_old', qty: 2 }] },
      { id: 'i_other', name: 'OTHER', stockBy: {} },
    ],
    receipts: [
      {
        id: 'r1',
        lines: [
          { itemId: 'i_old', name: 'TONG GARDEN HONEY PEANUTS', qty: 1 },
          { itemId: 'i_other', qty: 1 },
        ],
      },
      { id: 'r2', lines: [{ itemId: 'i_other', qty: 2 }] },
    ],
    openTickets: [{ id: 't1', lines: [{ itemId: 'i_old', qty: 1 }] }],
    stockMoves: [
      { id: 'm1', itemId: 'i_old', storeId: 'st_2', qty: 12 },
      { id: 'm2', itemId: 'i_keep', storeId: 'st_1', qty: 5 },
    ],
    receivings: [{ id: 'v1', rows: [{ itemId: 'i_old', stockQty: 6 }] }],
    purchaseOrders: [{ id: 'p1', lines: [{ itemId: 'i_old', qty: 2 }] }],
    transfers: [{ id: 'x1', lines: [{ itemId: 'i_old', qty: 1 }] }],
    documents: [{ id: 'q1', lines: [{ itemId: 'i_old', qty: 1 }] }],
    priceHistory: [{ id: 'h1', itemId: 'i_old', price: 2 }],
    tagQueue: [{ id: 'i_old', at: 1 }],
    promotions: [{ id: 'pr', itemIds: ['i_other', 'i_old'] }],
    batches: [{ id: 'b1', itemId: 'i_old', qty: 3 }],
    ocrAliases: { 'LOTUS|HONEY PEANUT': { itemId: 'i_old', packSize: 1 } },
    activityLog: [{ id: 'a1', recordId: 'i_old', coll: 'items', changes: [{ f: 'barcode', from: '222', to: '' }] }],
  }
}

test('every record that pointed at the item let go points at the one kept', () => {
  const d = shop()
  const untouched = d.receipts[1]
  repointItem(d, 'i_old', 'i_keep')
  const text = JSON.stringify({ ...d, items: d.items.filter((i) => i.id !== 'i_old'), activityLog: [] })
  assert.ok(!text.includes('i_old'), 'nothing points at it any more: ' + text.match(/.{40}i_old.{20}/)?.[0])
  assert.equal(d.receipts[0].lines[0].itemId, 'i_keep')
  assert.equal(d.receipts[0].lines[0].name, 'TONG GARDEN HONEY PEANUTS', 'what the receipt said stays')
  assert.equal(d.receipts[1], untouched, 'a record that never mentioned it is left as it is')
  assert.deepEqual(d.promotions[0].itemIds, ['i_other', 'i_keep'])
  assert.equal(d.items[2].bundle[0].itemId, 'i_keep')
  assert.equal(d.ocrAliases['LOTUS|HONEY PEANUT'].itemId, 'i_keep')
  assert.equal(d.tagQueue[0].id, 'i_keep')
  assert.equal(d.activityLog[0].recordId, 'i_old', 'the activity log says what happened then')
})

test('finishing a merge: the stock and the history move to the item kept, and the other one is gone', () => {
  const d = shop()
  assert.equal(finishMerge(d, 'i_old', 'i_keep'), true)
  assert.equal(
    d.items.some((i) => i.id === 'i_old'),
    false,
  )
  const keep = d.items.find((i) => i.id === 'i_keep')
  assert.deepEqual(keep.stockBy, { st_1: 8, st_2: 12 })
  assert.deepEqual([keep.barcode, ...keep.barcodes].sort(), ['111', '222', '333'])
  assert.equal(d.stockMoves[0].itemId, 'i_keep', 'so the stock worked out from the history comes to the same')
})

test('the item check-up merge leaves no "(merged)" item behind, even when it was sold', () => {
  const d = shop()
  mergeItems(d, 'i_keep', ['i_old'])
  assert.equal(
    d.items.some((i) => i.id === 'i_old' || /merged/i.test(i.name)),
    false,
  )
  assert.equal(d.receipts[0].lines[0].itemId, 'i_keep')
  assert.deepEqual(d.items.find((i) => i.id === 'i_keep').stockBy, { st_1: 8, st_2: 12 })
})

test('an item with variants is not merged away', () => {
  const d = shop()
  d.items[1].hasVariants = true
  assert.equal(finishMerge(d, 'i_old', 'i_keep'), false)
  assert.ok(d.items.some((i) => i.id === 'i_old'))
})

test('earlier merges left hidden: found, with the item they went into when their old barcode tells', () => {
  const d = shop()
  d.items[1] = {
    ...d.items[1],
    name: 'TONG GARDEN HONEY PEANUTS (merged)',
    available: false,
    barcode: '',
    barcodes: [],
  }
  d.items[0].barcodes = ['222']
  d.items.push({ id: 'i_slow', name: 'SLOW', available: false, autoHidden: '2026-12-01' })
  d.items.push({ id: 'i_m2', name: 'KOPIKO TANPA BANCUH (MERGED)', available: false })
  assert.deepEqual(
    leftovers(d).map((i) => i.id),
    ['i_old', 'i_m2'],
  )
  assert.equal(mergeTarget(d, d.items[1])?.id, 'i_keep')
  assert.equal(
    mergeTarget(
      d,
      d.items.find((i) => i.id === 'i_m2'),
    ),
    null,
  )
})

test('inside a change of the shop data (as the screens make it), earlier edits in the same change are kept', async () => {
  const { produce } = await import('immer')
  const before = shop()
  const after = produce(before, (d) => {
    d.receipts[0].note = 'edited first'
    d.items[2].name = 'NUT HAMPER BIG'
    mergeItems(d, 'i_keep', ['i_old'])
  })
  assert.equal(after.receipts[0].note, 'edited first')
  assert.equal(after.receipts[0].lines[0].itemId, 'i_keep')
  assert.equal(after.items.find((i) => i.id === 'i_set').name, 'NUT HAMPER BIG')
  assert.equal(after.items.find((i) => i.id === 'i_set').bundle[0].itemId, 'i_keep')
  assert.equal(before.receipts[0].lines[0].itemId, 'i_old', 'the data before the change is not touched')
  assert.equal(after.receipts[1], before.receipts[1])
})
