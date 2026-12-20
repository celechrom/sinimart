// Sales by item: what was sold of each item, added up — the same sums as the plain way, on random receipts.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { itemSales } = await import('../../src/reports/itemSales.js')
const { r2 } = await import('../../src/core/format.js')

// the plain way (as it was in the report)
function plain(recs, itemById) {
  const by = {}
  for (const r of recs) {
    for (const l of r.lines) {
      const k = l.itemId || l.name
      const it = itemById.get(l.itemId)
      const parent = it?.parentId ? itemById.get(it.parentId) : null
      by[k] ??= {
        name: (it && !l.unitQty ? it.name : null) || l.name,
        cat: (parent || it)?.categoryId || null,
        sku: it?.sku || '',
        qty: 0,
        gross: 0,
        disc: 0,
        net: 0,
        cost: 0,
      }
      const x = by[k]
      x.qty = r2(x.qty + l.qty * (l.unitQty || 1))
      x.gross += l.gross
      x.disc += l.discountTotal || 0
      x.net += l.net ?? l.gross
      x.cost += (l.cost || 0) * l.qty
    }
  }
  return by
}

test('the same sums, names, categories and order as the plain way', () => {
  let s = 7
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648
  const items = []
  for (let k = 0; k < 40; k++)
    items.push({
      id: 'i' + k,
      name: 'ITEM ' + k,
      sku: k % 3 ? 'S' + k : '',
      categoryId: k % 4 ? 'c' + (k % 4) : null,
      parentId: k > 30 ? 'i' + (k - 30) : undefined,
    })
  const itemById = new Map(items.map((i) => [i.id, i]))
  for (let round = 0; round < 30; round++) {
    const recs = []
    for (let r = 0; r < 200; r++) {
      const lines = []
      for (let k = 0; k < 1 + rnd() * 4; k++) {
        const qty = (rnd() < 0.1 ? -1 : 1) * (rnd() < 0.2 ? 0.25 + Math.floor(rnd() * 8) / 3 : Math.ceil(rnd() * 5))
        const gross = r2(qty * rnd() * 20)
        lines.push({
          itemId: rnd() < 0.05 ? null : 'i' + Math.floor(rnd() * 45),
          name: 'LINE ' + Math.floor(rnd() * 5),
          qty: rnd() < 0.02 ? -0 : qty,
          unitQty: rnd() < 0.15 ? [6, 12, 0.5][Math.floor(rnd() * 3)] : undefined,
          gross,
          net: rnd() < 0.5 ? r2(gross * 0.9) : undefined,
          discountTotal: rnd() < 0.3 ? r2(rnd() * 2) : undefined,
          cost: rnd() < 0.8 ? r2(rnd() * 10) : undefined,
        })
      }
      recs.push({ lines })
    }
    const want = plain(recs, itemById)
    const got = itemSales(recs, itemById)
    assert.deepEqual(Object.keys(got), Object.keys(want))
    for (const k of Object.keys(want)) {
      assert.deepEqual(Object.keys(got[k]), Object.keys(want[k]))
      for (const f of Object.keys(want[k]))
        assert.ok(Object.is(got[k][f], want[k][f]), `${k}.${f}: ${got[k][f]} vs ${want[k][f]}`)
    }
  }
})
