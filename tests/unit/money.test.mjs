// The sums that must never be wrong: totals, discounts, cash rounding, refunds, QR amounts.
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { produce, setAutoFreeze } from 'immer'
setAutoFreeze(false)

const { seedDb } = await import('../../src/core/data.js')
const { calcTicket, takeReceiptNo, buildReceipt, isVariableDisc, discLabel } = await import('../../src/sales/ticket.js')
const { roundCash, r2, money, toCsv, parseTable, phoneOk, emailOk } = await import('../../src/core/format.js')
const { planRefund, pointsFor, refundableLeft } = await import('../../src/sales/refunds.js')
const { withAmount, crcOk, crc16, describeQr } = await import('../../src/money/duitnow.js')
const { parseNum, runItemImport } = await import('../../src/items/itemImport.js')

const line = (price, qty, extra = {}) => ({
  key: 'k' + price + qty,
  itemId: 'i1',
  name: 'MILO',
  price,
  qty,
  discountIds: [],
  taxIds: [],
  ...extra,
})
const shop = (patch = {}) => ({ ...seedDb(), ...patch })

test('cash is rounded to 5 sen, both ways, including refunds', () => {
  assert.equal(roundCash(10.02, 0.05), 10)
  assert.equal(roundCash(10.03, 0.05), 10.05)
  assert.equal(roundCash(-10.03, 0.05), -10.05)
  assert.equal(r2(1.005), 1.01)
  assert.equal(r2(-17.595), -17.6)
  assert.equal(money(-1234.5, { currency: 'RM' }), '-RM 1,234.50')
})

test('ticket totals add up to the sen', () => {
  const db = shop({ discounts: [{ id: 'd10', name: '10%', type: 'percent', value: 10 }] })
  const c = calcTicket({ lines: [line(3.33, 3)], discountIds: ['d10'] }, db)
  assert.equal(c.subtotal, 9.99)
  assert.equal(c.total, 8.99)
  assert.equal(r2(c.subtotal - c.discountTotal), c.total)
  assert.equal(r2(c.lines.reduce((s, l) => s + l.net, 0)), c.total)
})

test('a discount with no value in Back Office uses the value typed at the POS', () => {
  const db = shop({
    discounts: [
      { id: 'staff', name: 'STAFF', type: 'percent', value: null },
      { id: 'off', name: 'LESS', type: 'amount', value: null },
      { id: 'old', name: 'OLD', type: 'amount' },
    ],
  })
  assert.ok(isVariableDisc(db.discounts[0]) && isVariableDisc(db.discounts[2]))
  // nothing typed yet → no discount
  assert.equal(calcTicket({ lines: [line(10, 2)], discountIds: ['staff'] }, db).total, 20)
  // ticket: 15 % typed
  assert.equal(calcTicket({ lines: [line(10, 2)], discountIds: ['staff'], discountVals: { staff: 15 } }, db).total, 17)
  // ticket: RM 3 typed, never below zero, never above 100 %
  assert.equal(calcTicket({ lines: [line(10, 2)], discountIds: ['off'], discountVals: { off: 3 } }, db).total, 17)
  assert.equal(calcTicket({ lines: [line(2, 1)], discountIds: ['off'], discountVals: { off: 50 } }, db).total, 0)
  assert.equal(calcTicket({ lines: [line(2, 1)], discountIds: ['staff'], discountVals: { staff: 300 } }, db).total, 0)
  // line: the value typed on that line only (amount is per piece, like fixed discounts)
  const c = calcTicket(
    { lines: [line(10, 2, { discountIds: ['off'], discountVals: { off: 1.5 } }), line(5, 1, { key: 'b' })] },
    db,
  )
  assert.equal(c.total, 22)
  assert.equal(r2(c.subtotal - c.discountTotal), c.total)
  // two tickets with the same discount and different values
  assert.equal(calcTicket({ lines: [line(100, 1)], discountIds: ['staff'], discountVals: { staff: 5 } }, db).total, 95)
  assert.equal(calcTicket({ lines: [line(100, 1)], discountIds: ['staff'], discountVals: { staff: 20 } }, db).total, 80)
  // labels and the receipt keep the typed value
  const rm = (v) => 'RM ' + v.toFixed(2)
  assert.equal(discLabel(db.discounts[0], null, rm), 'Type value')
  assert.equal(discLabel(db.discounts[0], { staff: 15 }, rm), '15%')
  assert.equal(discLabel(db.discounts[1], { off: 3 }, rm), 'RM 3.00')
  const t = calcTicket({ lines: [line(10, 2)], discountIds: ['staff'], discountVals: { staff: 15 } }, db)
  const r = buildReceipt({
    no: 1,
    date: 0,
    lines: t.lines,
    calc: t,
    discountIds: ['staff'],
    discountVals: { staff: 15 },
    payments: [],
  })
  assert.deepEqual(r.discountVals, { staff: 15 })
  // a fixed discount still uses its own value
  const fixed = shop({ discounts: [{ id: 'd10', name: '10%', type: 'percent', value: 10 }] })
  assert.equal(calcTicket({ lines: [line(10, 1)], discountIds: ['d10'], discountVals: { d10: 50 } }, fixed).total, 9)
})

test('a discount can never take a ticket below zero', () => {
  const db = shop({
    discounts: [
      { id: 'big', name: 'RM 50', type: 'amount', value: 50 },
      { id: 'crazy', name: '300%', type: 'percent', value: 300 },
    ],
  })
  assert.equal(calcTicket({ lines: [line(2, 1)], discountIds: ['big'] }, db).total, 0)
  assert.equal(calcTicket({ lines: [line(2, 1)], discountIds: ['crazy'] }, db).total, 0)
  assert.equal(calcTicket({ lines: [line(2, 1, { discountIds: ['big'] })] }, db).total, 0)
})

test('typed prices and contacts are checked', () => {
  assert.equal(parseNum('RM 3,50'), 3.5)
  assert.equal(parseNum('1,234.50'), 1234.5)
  assert.equal(parseNum('1e3'), undefined)
  assert.equal(parseNum('Infinity'), undefined)
  assert.ok(phoneOk('012-345 6789'))
  assert.ok(!phoneOk('call me'))
  assert.ok(emailOk('a@b.my'))
  assert.ok(!emailOk('a@b'))
})

test('receipt numbers are never reused', () => {
  const d = { settings: { nextReceiptNo: 1 }, receipts: [{ no: '00001' }, { no: '00002' }] }
  assert.equal(takeReceiptNo(d), '00003')
  assert.equal(takeReceiptNo(d), '00004')
})

test('takeReceiptNo skips a number used by a receipt added in the same change', () => {
  const db = { settings: { nextReceiptNo: 3 }, receipts: [{ no: '00001' }, { no: '00002' }] }
  const out = produce(db, (d) => {
    d.receipts.push({ no: '00003' }) // an exchange writes the return first
    d.receipts.push({ no: 4 }) // (a number kept as a number counts too)
    assert.equal(takeReceiptNo(d), '00005')
    d.receipts.push({ no: '00006' })
    assert.equal(takeReceiptNo(d), '00007')
  })
  assert.equal(out.settings.nextReceiptNo, 8)
})

test('a refund never gives back more than was paid, split by how it was paid', () => {
  const sale = {
    id: 's1',
    total: 20,
    payments: [
      { type: 'Cash', amount: 5 },
      { type: 'Card', amount: 15 },
    ],
  }
  const db = { receipts: [sale] }
  const all = planRefund(db, sale, 999, false, 0.05)
  assert.equal(all.amount, 20)
  const half = planRefund(db, sale, 10, false, 0.05)
  assert.equal(half.amount, 10)
  for (const p of half.split) assert.ok(p.amount <= p.left)
  const after = {
    receipts: [
      sale,
      {
        id: 'x',
        refundOf: 's1',
        total: -20,
        payments: [
          { type: 'Cash', amount: -5 },
          { type: 'Card', amount: -15 },
        ],
      },
    ],
  }
  assert.equal(refundableLeft(after, sale), 0)
  assert.equal(planRefund(after, sale, 5, false, 0.05).amount, 0)
})

test('loyalty points are counted in whole sen', () => {
  assert.equal(pointsFor(29, { loyaltyEnabled: true, loyaltyPercent: 1, pointValue: 0.01 }), 29)
  assert.equal(pointsFor(29, { loyaltyEnabled: false, loyaltyPercent: 1, pointValue: 0.01 }), 0)
})

test('the DuitNow QR gets the sale amount and a correct checksum', () => {
  const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v
  const body =
    tlv('00', '01') +
    tlv('01', '11') +
    tlv('26', tlv('00', 'A0000006150001') + tlv('01', '123456')) +
    tlv('53', '458') +
    tlv('58', 'MY') +
    tlv('59', 'SINI MART') +
    '6304'
  const qr = body + crc16(body)
  assert.ok(describeQr(qr).ok)
  const paid = withAmount(qr, 12.5)
  assert.ok(crcOk(paid))
  assert.ok(paid.includes('540512.50'))
  assert.equal(withAmount(qr, 0), qr)
  assert.ok(!crcOk(qr.slice(0, -1) + (qr.endsWith('0') ? '1' : '0')))
})

test('exported files cannot run formulas in Excel', () => {
  const csv = toCsv([['=HYPERLINK("x")', '@cmd', -5, '+60123', 'MILO, 1KG']])
  assert.equal(csv, '"\'=HYPERLINK(""x"")",\'@cmd,-5,+60123,"MILO, 1KG"')
})

test('item import skips unusable rows and says which', () => {
  const d = shop()
  const out = runItemImport(
    d,
    parseTable('Name\tPrice\tBarcode\nmilo\t3.50\t111\n\t2.00\t222\nroti\t-1\t333'),
    d.stores[0].id,
  )
  assert.ok(
    d.items.some((i) => i.name === 'MILO' && i.price === 3.5),
    'names are saved in capitals',
  )
  assert.ok(!d.items.some((i) => i.price < 0), 'no negative prices')
  assert.ok(out.problems.length >= 1)
  assert.match(runItemImport(shop(), parseTable('Colour\nred'), 'st_1').error, /Need a column called Name/)
})

test('only payment types of the cash kind are counted in the cash drawer', async () => {
  const { summarizeShift } = await import('../../src/money/shiftSummary.js')
  const { payKind, CREDIT, VOUCHER } = await import('../../src/money/payKinds.js')
  // a type without a kind is judged by its name, as before kinds existed
  assert.equal(payKind({}, 'Cash'), 'cash')
  assert.equal(payKind({}, 'Tunai'), 'cash')
  assert.equal(payKind({}, 'DuitNow QR'), 'qr')
  assert.equal(payKind({}, CREDIT), 'credit')
  assert.equal(payKind({}, VOUCHER), 'voucher')
  const sh = { id: 'sh1', startCash: 100, moves: [] }
  const sale = (amount, type) => ({
    shiftId: 'sh1',
    type: 'sale',
    total: amount,
    subtotal: amount,
    discountTotal: 0,
    taxAdded: 0,
    taxIncluded: 0,
    lines: [line(amount, 1, { gross: amount })],
    payments: [{ type, amount }],
  })
  const receipts = [sale(10, 'Cash'), sale(30, 'Cashless QR')]
  assert.equal(
    summarizeShift({ settings: {}, receipts }, sh).expected,
    140,
    'by name alone "Cashless QR" looks like cash',
  )
  assert.equal(
    summarizeShift({ settings: { paymentKinds: { 'Cashless QR': 'qr' } }, receipts }, sh).expected,
    110,
    'the owner said it is a QR payment',
  )
})
