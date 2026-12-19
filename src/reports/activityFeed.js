// One timeline of everything that happened: the activity log (changes) together with the records the
// app already keeps (sales, shifts, voids, stock, tickets, clock in/out).
import { money } from '../core/format'
import { storeName } from '../core/shops'
import { byId } from '../core/lookup'

export const GROUPS = {
  sales: 'Sales',
  voids: 'Voids, refunds & overrides',
  cash: 'Cash & shifts',
  items: 'Items & prices',
  stock: 'Stock',
  tickets: 'Saved tickets',
  people: 'Staff, customers & sign-in',
  settings: 'Settings & shops',
}
const AREA_GROUP = {
  Item: 'items',
  Category: 'items',
  Discount: 'items',
  Tax: 'items',
  Promotion: 'items',
  'Shelf page': 'items',
  Customer: 'people',
  Supplier: 'stock',
  Employee: 'people',
  Role: 'people',
  'Sign-in': 'people',
  Shop: 'settings',
  Device: 'settings',
  Settings: 'settings',
  'Purchase order': 'stock',
  Transfer: 'stock',
  'Stock received': 'stock',
  Expense: 'cash',
  Document: 'sales',
}
const FIELD = {
  name: 'name',
  price: 'price',
  cost: 'cost',
  priceBy: 'price at',
  roleId: 'role',
  categoryId: 'category',
  supplierId: 'supplier',
  supplierIds: 'other suppliers',
  creditLimit: 'credit limit',
  barcode: 'barcode',
  storeId: 'shop',
  trackStock: 'track stock',
  posPerms: 'POS permission',
  boPerms: 'Back Office permission',
}
const TICKET = {
  save: 'Ticket saved',
  replaced: 'Earlier ticket copy',
  merged: 'Ticket merged',
  paid: 'Ticket paid',
  part_paid: 'Ticket part-paid',
}
// stock moves that are already told by a sale, a transfer or a received delivery
const TOLD = new Set(['Sale', 'Refund', 'Return', 'Exchange', 'Transfer in', 'Transfer out', 'Receive items'])
const COST_FIELD = /(^|\.)cost/i

function changeText(db, c) {
  const [head, ...rest] = c.f.split('.')
  let label = FIELD[head] || head
  if (rest.length) label += ' ' + (head === 'priceBy' ? storeName(db, rest.join('.')) : rest.join('.'))
  const show = (v) =>
    (head === 'categoryId'
      ? db.categories?.find((x) => x.id === v)?.name
      : head === 'supplierId'
        ? db.suppliers?.find((x) => x.id === v)?.name
        : head === 'roleId'
          ? db.roles?.find((x) => x.id === v)?.name
          : null) || v
  return c.to === '(changed)' && !c.from
    ? `${label} changed`
    : `${label}: ${show(c.from) || '—'} → ${show(c.to) || '—'}`
}

// [{ at, storeId, by, group, what, detail, amount }] newest first
export function activityFeed(db, { since = 0, canCost = true, auditNames = {} } = {}) {
  const out = []
  const m = (n) => money(n, db.settings)
  // A line is written only when its time falls in the period. After some months nearly every record is older than
  // that, and writing a line for each of them first (to throw it away) kept this screen waiting for seconds.
  const on = (at) => at >= since
  const add = (at, group, what, detail, storeId, by, amount) =>
    out.push({
      at,
      group,
      what,
      detail: detail || '',
      storeId: storeId || null,
      by: by || null,
      amount: amount ?? null,
    })
  const itemName = (id) => byId(db.items).get(id)?.name || 'Item no longer listed'
  let firstLogged = Infinity
  for (const e of db.activityLog || []) {
    if (e.at < firstLogged) firstLogged = e.at // of the whole log, not only the period
    if (!on(e.at)) continue
    const changes = (e.changes || []).filter((c) => canCost || !COST_FIELD.test(c.f))
    if (e.action === 'changed' && e.changes?.length && !changes.length) continue
    if (e.coll === 'session')
      add(
        e.at,
        'people',
        e.action === 'signed in' ? 'Signed in' : 'Signed out',
        `${e.name} · ${e.app === 'bo' ? 'Back Office' : 'POS'}${e.device ? ' ' + e.device : ''}`,
        e.storeId,
        e.employeeId,
      )
    else
      add(
        e.at,
        AREA_GROUP[e.area] || 'settings',
        `${e.area} ${e.action}`,
        e.n
          ? `${e.n} records: ${e.name}…`
          : [e.coll === 'settings' ? '' : e.name, changes.map((c) => changeText(db, c)).join('; ')]
              .filter(Boolean)
              .join(' — '),
        e.storeId,
        e.employeeId,
      )
  }
  for (const e of db.auditLog || []) {
    if (!on(e.at)) continue
    const group = [
      'payout',
      'float_differs',
      'shift_off',
      'no_sale',
      'no_shift_sale',
      'topup',
      'topup_reverse',
      'ticket_payment',
    ].includes(e.type)
      ? 'cash'
      : ['transfer_short', 'transfer_extra', 'below_zero'].includes(e.type)
        ? 'stock'
        : 'voids'
    add(
      e.at,
      group,
      auditNames[e.type] || e.type,
      [e.detail, e.ticket].filter(Boolean).join(' · '),
      e.storeId,
      e.employeeId,
      e.amount ? Math.abs(e.amount) : null,
    )
  }
  for (const r of db.receipts || [])
    if (on(r.date) && r.type !== 'refund' && r.type !== 'ticket_payment')
      add(
        r.date,
        'sales',
        r.total < 0 ? 'Exchange' : 'Sale',
        `#${r.no} · ${(r.lines || []).map((l) => `${l.qty} × ${l.name}`).join(', ')} · ${(r.payments || []).map((p) => p.type).join(', ')}`,
        r.storeId,
        r.employeeId,
        r.total,
      )
  for (const s of db.shifts || []) {
    if (on(s.openedAt))
      add(s.openedAt, 'cash', 'Shift opened', `Starting cash ${m(s.startCash || 0)}`, s.storeId, s.openedBy)
    if (s.closedAt && on(s.closedAt))
      add(s.closedAt, 'cash', 'Shift closed', `Counted ${m(s.actualCash || 0)}`, s.storeId, s.closedBy)
    for (const v of s.moves || [])
      if (v.kind === 'in' && on(v.at)) add(v.at, 'cash', 'Cash paid in', v.note, s.storeId, v.by, v.amount)
  }
  for (const x of db.stockMoves || [])
    if (on(x.date) && !TOLD.has(x.reason))
      add(
        x.date,
        'stock',
        'Stock: ' + x.reason,
        `${itemName(x.itemId)}${x.qty ? ` ${x.qty > 0 ? '+' : ''}${x.qty}` : ''}${x.note ? ' · ' + x.note : ''}`,
        x.storeId,
        x.by,
      )
  for (const t of db.ticketHistory || [])
    if (on(t.at) && TICKET[t.why])
      add(
        t.at,
        'tickets',
        TICKET[t.why],
        `${t.name || 'Ticket'} · ${t.n} item${t.n === 1 ? '' : 's'}`,
        t.storeId,
        t.by,
        t.why === 'part_paid' ? ((t.payments || []).slice(-1)[0]?.amount ?? t.total) : t.total,
      )
  for (const t of db.timecards || []) {
    if (on(t.in)) add(t.in, 'people', 'Clocked in', '', t.storeId, t.employeeId)
    if (t.out && on(t.out)) add(t.out, 'people', 'Clocked out', '', t.storeId, t.employeeId)
  }
  // price and cost changes made before the activity log existed
  for (const h of db.priceHistory || []) {
    if (!on(h.at) || h.field === 'buy' || h.at >= firstLogged || (h.field === 'cost' && !canCost)) continue
    add(
      h.at,
      'items',
      h.field === 'price' ? 'Price changed' : 'Cost changed',
      `${itemName(h.itemId)}: ${h.old == null ? '—' : m(h.old)} → ${h.value == null ? '—' : m(h.value)}${h.source ? ' · ' + h.source : ''}`,
      h.storeId,
      h.by,
    )
  }
  return out.sort((a, b) => b.at - a.at)
}
