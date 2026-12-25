// What happened to a ticket, in words: who added or changed what and when (the rules; TicketLog.jsx shows them).
import { fmtTime, fmtDate } from '../core/format'

export const withLog = (t, user, e) => ({
  ...t,
  log: [...(t.log || []), { at: Date.now(), by: user?.id || null, ...e }],
})

export const withLogs = (t, user, list) => list.reduce((x, e) => withLog(x, user, e), t)

export function describeEvent(e, m) {
  switch (e.type) {
    case 'create':
      return 'Started the ticket'
    case 'add':
      return `Added ${e.name} × ${e.qty}${e.price != null ? ` @ ${m(e.price)}` : ''}`
    case 'return':
      return `Took back ${e.name} × ${Math.abs(e.qty)}${e.fromNo ? ` (from receipt #${e.fromNo})` : ''}`
    case 'qty':
      return `Changed quantity of ${e.name}: ${Math.abs(e.from)} → ${Math.abs(e.to)}`
    case 'price':
      return `Changed price of ${e.name}: ${m(e.from)} → ${m(e.to)}`
    case 'line_discount':
      return `${e.on ? 'Gave' : 'Removed'} discount ${e.discount} on ${e.name}`
    case 'comment':
      return `Note on ${e.name}: ${e.text || '(removed)'}`
    case 'remove':
      return `Removed ${e.name} × ${Math.abs(e.qty)}`
    case 'back':
      return `Put back ${e.name} × ${Math.abs(e.qty)}`
    case 'discount':
      return `${e.on ? 'Gave' : 'Removed'} ticket discount ${e.name}`
    case 'customer':
      return `Customer: ${e.name}`
    case 'customer_removed':
      return `Removed customer ${e.name}`
    case 'level':
      return e.name ? `Price level: ${e.name}` : 'Back to normal prices'
    case 'points':
      return `Redeemed ${e.pts} points`
    case 'save':
      return `Saved the ticket as "${e.name}"`
    case 'open':
      return `Opened the saved ticket "${e.name}"`
    case 'age':
      return `Checked age (18+) for ${e.name}`
    case 'edit':
      return `Changed the ticket name to "${e.name}"${e.comment ? ` · comment: ${e.comment}` : ''}`
    case 'restore':
      return `Brought back from the past tickets ("${e.name}")`
    case 'assign':
      return `Gave the ticket to ${e.name}`
    case 'merge':
      return `Merged tickets: ${e.name}`
    case 'pay':
      return `Took payment ${m(e.total)} — ${(e.payments || []).map((p) => `${p.type} ${m(p.amount)}`).join(', ')}`
    default:
      return e.type
  }
}

// "today 21:44", "yesterday 21:44", "03 Dec 21:44" (year added when it is not this year)
export function when(at) {
  if (!at) return ''
  const d = new Date(at),
    now = new Date()
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(now) - day(d)) / 86400000)
  if (diff === 0) return 'today ' + fmtTime(at)
  if (diff === 1) return 'yesterday ' + fmtTime(at)
  const ds = fmtDate(at)
  return (d.getFullYear() === now.getFullYear() ? ds.replace(/ \d{4}$/, '') : ds) + ' ' + fmtTime(at)
}

export const staffName = (db, id) => db.employees.find((x) => x.id === id)?.name || (id ? 'Former staff' : '—')

// who put this line on the ticket and when (for the small grey note under a ticket line)
export const addedNote = (db, l) => (l.addedBy ? `${staffName(db, l.addedBy).split(' ')[0]} · ${when(l.addedAt)}` : '')

const ITEM_EVENTS = new Set(['add', 'return', 'qty', 'price', 'line_discount', 'comment', 'remove', 'back'])

// one group per item on the ticket (in ticket order), then items that were taken off
export function itemGroups(list, lines) {
  const groups = [],
    byKey = new Map()
  for (const l of lines || []) {
    const g = {
      key: l.key,
      name: l.name,
      qty: l.qty,
      current: true,
      addedBy: l.addedBy,
      addedAt: l.addedAt,
      events: [],
    }
    groups.push(g)
    if (l.key) byKey.set(l.key, g)
  }
  for (const e of list || []) {
    if (!ITEM_EVENTS.has(e.type)) continue
    let g = e.key ? byKey.get(e.key) : null
    if (!g) g = groups.find((x) => x.name === e.name && !x.gone && (!e.key || !x.key)) // older history without links: match by name
    if (!g) {
      g = { key: e.key || 'n:' + e.name + groups.length, name: e.name, qty: 0, current: false, events: [] }
      groups.push(g)
      if (e.key) byKey.set(e.key, g)
    }
    g.events.push(e)
    if (e.type === 'remove' && !g.current) g.gone = true
  }
  return groups
    .filter((g) => g.current || g.events.length)
    .sort((a, b) => (a.current === b.current ? 0 : a.current ? -1 : 1))
}

export function itemStep(e, m) {
  switch (e.type) {
    case 'add':
      return `Added ${Math.abs(e.qty)} more`
    case 'return':
      return `Took back ${Math.abs(e.qty)} more`
    case 'qty':
      return `Quantity ${Math.abs(e.from)} → ${Math.abs(e.to)}`
    case 'price':
      return `Price ${m(e.from)} → ${m(e.to)}`
    case 'line_discount':
      return `${e.on ? 'Gave' : 'Removed'} discount ${e.discount}`
    case 'comment':
      return `Note: ${e.text || '(removed)'}`
    case 'remove':
      return 'Removed from the ticket'
    case 'back':
      return 'Put back on the ticket'
    default:
      return e.type
  }
}
