import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { docPdfBytes } = await import('../../src/money/docPdf.js')

test('the document PDF is a valid file with the number, customer and total', () => {
  const db = {
    settings: { currency: 'RM', storeName: 'Sini Mart', docs: {} },
    stores: [{ id: 's1', name: 'Seri Riana' }],
    items: [],
    customers: [],
    discounts: [],
    taxes: [],
  }
  const doc = {
    kind: 'quote',
    no: 'Q-DJ1-00003',
    storeId: 's1',
    date: 1797243177381,
    validUntil: '2027-01-14',
    to: { name: 'Satria Group Sdn Bhd' },
    lines: Array.from({ length: 60 }, (_, i) => ({
      name: 'Item number ' + i + ' with a fairly long name to wrap around the line',
      qty: 2,
      price: 10,
    })),
    discount: 0,
  }
  const txt = Buffer.from(docPdfBytes(db, doc)).toString('latin1')
  assert.match(txt, /^%PDF-1\.4/)
  assert.match(txt, /%%EOF$/)
  assert.match(txt, /Q-DJ1-00003/)
  assert.match(txt, /Satria Group Sdn Bhd/)
  assert.match(txt, /1,200\.00/)
  assert.ok((txt.match(/\/Type \/Page /g) || []).length >= 2, 'long list runs onto a second page')
  const x = txt.indexOf('xref')
  assert.equal(Number(txt.slice(txt.indexOf('startxref') + 10).split('\n')[0]), x)
})
