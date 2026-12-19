// A ticket's totals (discounts, promotions, taxes, rounding) and the receipt made from it.
import { r2, uid } from '../core/format'
import { applyPromos } from './promotions'

// A discount with no value in Back Office is typed at the POS each time it is given.
// The typed value is kept on the ticket (ticket.discountVals) or the line (line.discountVals), by discount id.
export const isVariableDisc = (d) => !!d && (d.value === null || d.value === undefined || d.value === '')
export const discValue = (d, vals) => (isVariableDisc(d) ? vals?.[d.id] : d?.value)
// what the cashier sees: "10%", "RM 5.00", or "Type value" before a value is given
export const discLabel = (d, vals, money) => {
  const v = discValue(d, vals)
  return v === undefined || v === null || v === ''
    ? 'Type value'
    : d.type === 'percent'
      ? Number(v) + '%'
      : money(Number(v))
}

// Ticket calculation
// line: { key, itemId, name, price, qty, discountIds:[], discountVals:{}, taxIds:[], cost }
// ctx: { storeId, now } — promotions for that shop are applied automatically
export function calcTicket(ticket, db, ctx = {}) {
  const discMap = Object.fromEntries(db.discounts.map((d) => [d.id, d]))
  const taxMap = Object.fromEntries(db.taxes.map((t) => [t.id, t]))
  const promo = applyPromos(ticket.lines, db, {
    storeId: ctx.storeId ?? ticket.storeId,
    member: !!ticket.customerId,
    now: ctx.now,
  })
  // Discounts never make a line or the ticket go below zero: percentages stop at 100%,
  // and returned items (negative lines, exchanges) are never discounted again.
  // a discount typed at the POS with no value yet gives nothing
  const pct = (d, vals) => Math.min(100, Math.max(0, Number(discValue(d, vals)) || 0))
  const amt = (d, vals) => Math.max(0, Number(discValue(d, vals)) || 0)
  const lines = ticket.lines.map((l, k) => {
    const gross = r2(l.price * l.qty)
    const pd = promo.perLine[k]
    let net = gross - pd.amount
    let ld = pd.amount
    if (l.qty > 0)
      for (const id of l.discountIds || []) {
        const d = discMap[id]
        if (!d || net <= 0) continue
        const v =
          d.type === 'percent' ? (net * pct(d, l.discountVals)) / 100 : Math.min(net, amt(d, l.discountVals) * l.qty)
        ld += v
        net -= v
      }
    return { ...l, gross, lineDiscount: r2(ld), promoDiscount: pd.amount, promo: pd.promo, net1: net }
  })
  const subtotal = r2(lines.reduce((s, l) => s + l.gross, 0))
  const saleBase = lines.reduce((s, l) => s + (l.qty > 0 ? Math.max(0, l.net1) : 0), 0)
  const returned = lines.reduce((s, l) => s + (l.qty > 0 ? 0 : l.net1), 0)
  let remaining = saleBase
  let ticketDisc = 0
  for (const id of ticket.discountIds || []) {
    const d = discMap[id]
    if (!d || remaining <= 0) continue
    const v =
      d.type === 'percent'
        ? (remaining * pct(d, ticket.discountVals)) / 100
        : Math.min(remaining, amt(d, ticket.discountVals))
    ticketDisc += v
    remaining -= v
  }
  const pts = Math.max(0, Math.min(remaining, ticket.pointsRedeemed || 0))
  ticketDisc += pts
  remaining -= pts
  // ticket discounts are shared over the items being bought; returned items keep their value
  const ratio = saleBase > 0 ? remaining / saleBase : 1
  let taxIncluded = 0,
    taxAdded = 0
  const taxBreak = {}
  const out = lines.map((l) => {
    const net = l.qty > 0 ? Math.max(0, l.net1) * ratio : l.net1
    // only valid taxes (0–100 %), and never more than 100 % on one item in total
    let room = 100
    const taxes = (l.taxIds || [])
      .map((id) => taxMap[id])
      .filter((t) => t && t.enabled !== false && Number(t.rate) >= 0 && Number(t.rate) <= 100)
      .filter((t) => {
        if (t.rate > room) return false
        room -= t.rate
        return true
      })
    const inclRate = taxes.filter((t) => t.inclusive).reduce((s, t) => s + t.rate, 0)
    const base = inclRate ? net / (1 + inclRate / 100) : net
    for (const t of taxes) {
      const v = (base * t.rate) / 100
      taxBreak[t.id] = (taxBreak[t.id] || 0) + v
      if (t.inclusive) taxIncluded += v
      else taxAdded += v
    }
    return { ...l, net: r2(net), discountTotal: r2(l.gross - r2(net)) }
  })
  remaining += returned
  // every figure is rounded once and adds up exactly: the lines' nets sum to the ticket,
  // and subtotal − discounts = ticket (any leftover sen goes on the biggest line being bought)
  const exact = r2(remaining)
  const diff = r2(exact - out.reduce((s, l) => s + l.net, 0))
  if (diff) {
    const big = out.filter((l) => l.qty > 0).sort((x, y) => y.net - x.net)[0] || out[0]
    if (big) {
      big.net = r2(big.net + diff)
      big.discountTotal = r2(big.gross - big.net)
    }
  }
  const discountTotal = r2(subtotal - exact)
  const total = r2(exact + taxAdded)
  return {
    lines: out,
    subtotal,
    discountTotal,
    taxIncluded: r2(taxIncluded),
    taxAdded: r2(taxAdded),
    taxBreak: Object.entries(taxBreak).map(([id, v]) => ({
      id,
      name: taxMap[id]?.name,
      rate: taxMap[id]?.rate,
      inclusive: taxMap[id]?.inclusive,
      amount: r2(v),
    })),
    total,
    qty: lines.reduce((s, l) => s + l.qty, 0),
    promos: promo.used,
    pointsUsed: r2(pts),
  }
}
// the next local receipt number, read from the freshest data and never one that is already used
export function takeReceiptNo(d) {
  const used = new Set((d.receipts || []).map((r) => String(r.no)))
  let n = Math.max(1, Math.floor(Number(d.settings.nextReceiptNo) || 1))
  while (used.has(String(n).padStart(5, '0')) || used.has(String(n))) n++
  d.settings.nextReceiptNo = n + 1
  return String(n).padStart(5, '0')
}
// What one unit of a line cost us. An item with "Cost as % of price" (a top-up that costs 97.5% of what we charge)
// takes its cost from the price typed at the sale; every other item keeps the cost it had when it was added.
export const costPctOf = (v) => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null
}
export const lineCost = (l) => {
  const pct = costPctOf(l.costPct)
  return pct ? Math.round(Number(l.price || 0) * pct * 100) / 10000 : l.cost || 0
}
export function buildReceipt({
  no,
  date,
  lines,
  calc,
  discountIds,
  discountVals,
  customerId,
  employeeId,
  payments,
  rounding,
  change,
  pointsEarned,
  pointsRedeemed,
  ticketName,
  shiftId,
  storeId,
  type = 'sale',
  refundOf = null,
  note = '',
  extra = {},
}) {
  const costTotal = r2(lines.reduce((s, l) => s + lineCost(l) * l.qty, 0))
  return {
    id: uid('r_'),
    no: String(no).padStart(5, '0'),
    date,
    type,
    refundOf,
    lines: lines.map((l) => ({
      itemId: l.itemId,
      name: l.name,
      price: l.price,
      qty: l.qty,
      cost: lineCost(l),
      ...(costPctOf(l.costPct) ? { costPct: costPctOf(l.costPct) } : {}),
      gross: l.gross,
      net: l.net,
      discountTotal: l.discountTotal || 0,
      ...(l.comment ? { comment: l.comment } : {}),
      ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}),
      ...(l.promo ? { promo: l.promo.name } : {}),
      ...(l.returnOf ? { returnOf: l.returnOf } : {}),
      ...(l.levelName ? { level: l.levelName } : {}),
      ...(l.addedBy ? { addedBy: l.addedBy, addedAt: l.addedAt } : {}),
      ...(l.key ? { key: l.key } : {}),
      ...(l.discountVals && Object.keys(l.discountVals).length ? { discountVals: l.discountVals } : {}),
    })),
    subtotal: calc.subtotal,
    discountTotal: calc.discountTotal,
    promos: calc.promos || [],
    taxIncluded: calc.taxIncluded,
    taxAdded: calc.taxAdded,
    taxBreak: calc.taxBreak,
    total: r2(calc.total + (rounding || 0)),
    rounding: rounding || 0,
    costTotal,
    discountIds: discountIds || [],
    ...(discountVals && Object.keys(discountVals).length ? { discountVals } : {}),
    customerId,
    employeeId,
    payments,
    change: change || 0,
    pointsEarned: pointsEarned || 0,
    pointsRedeemed: pointsRedeemed || 0,
    ticketName: ticketName || '',
    shiftId: shiftId || null,
    refunded: false,
    note,
    storeId: storeId || null,
    ...extra,
  }
}

export const MAX_QTY = 9999,
  BIG_QTY = 100
