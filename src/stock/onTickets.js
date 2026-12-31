// What unpaid tickets hold. An item is taken off the stock people see as soon as it is on a ticket; the stock itself
// (stockBy and the stock history) is written once, when the ticket is paid. Nothing is stored for this: it is worked
// out from the tickets, so an item taken off a ticket, or a ticket that is deleted or merged, gives it back by itself,
// and paying a ticket does not change the number shown. The rules here follow stockForLine (stockRules.js).
import { isDraft } from 'immer'
import { ALL } from '../core/shops'
import { r2 } from '../core/format'
import { byId } from '../core/lookup'
import { stockOf, holderOf } from './levels'

const add = (map, id, storeId, qty) => {
  const by = map.get(id) || {}
  by[storeId] = r2((by[storeId] || 0) + qty)
  map.set(id, by)
}
const sumFor = (by, storeId, everyShop) =>
  !by
    ? 0
    : everyShop || !storeId || storeId === ALL
      ? r2(Object.values(by).reduce((a, q) => a + q, 0))
      : by[storeId] || 0

function workOut(items, tickets) {
  const find = byId(items)
  const held = new Map() // item that keeps the number → { shop: qty }
  const typed = new Map() // item as it is on the lines → { shop: qty }, whether its stock is tracked or not
  for (const t of tickets)
    for (const l of t.lines || []) {
      const it = find.get(l.itemId)
      if (!it || (l.qty < 0 && l.damaged)) continue
      const qty = r2(l.qty * (l.unitQty || 1))
      if (it.bundle?.length) {
        for (const c of it.bundle) {
          const n = r2(qty * (Number(c.qty) || 1))
          add(typed, c.itemId, t.storeId, n)
          if (find.get(c.itemId)?.trackStock) add(held, c.itemId, t.storeId, n)
        }
        continue
      }
      add(typed, it.id, t.storeId, qty)
      if (it.trackStock) add(held, (it.stockFrom && find.get(it.stockFrom)?.id) || it.id, t.storeId, qty)
    }
  return {
    // item: the one that keeps the number (holderOf)
    of: (item, storeId) => sumFor(held.get(item?.id), storeId, item?.sharedStock),
    // ids: an item and its variants, whatever they are set to now (for a change of those settings)
    onLines: (ids, storeId) => r2(ids.reduce((a, id) => a + sumFor(typed.get(id), storeId), 0)),
  }
}

const kept = new WeakMap() // items → { tickets, n, m, made }
// screen: the ticket on the selling screen { storeId, openId, lines }. It counts as it is on the screen, in place of
// its saved copy.
export function onTickets(db, screen = null) {
  const tickets = db.openTickets || []
  if (screen)
    return workOut(db.items, [
      ...tickets.filter((t) => t.id !== screen.openId),
      { storeId: screen.storeId, lines: screen.lines },
    ])
  if (isDraft(db.items) || isDraft(tickets) || tickets.some(isDraft)) return workOut(db.items, tickets)
  const k = kept.get(db.items)
  if (k && k.tickets === tickets && k.n === tickets.length && k.m === db.items.length) return k.made
  const made = workOut(db.items, tickets)
  kept.set(db.items, { tickets, n: tickets.length, m: db.items.length, made })
  return made
}

// The stock people see: what is there, less what unpaid tickets hold. leftOf: for the item that keeps the number.
export const leftOf = (item, storeId, held) => (item ? r2(stockOf(item, storeId) - held.of(item, storeId)) : 0)
export const availOf = (db, item, storeId, held = onTickets(db)) => leftOf(holderOf(db.items, item), storeId, held)

// An item as a shop sees it (viewItems) with what tickets hold taken off. The same object for the same number, so a
// tile is drawn again only when its own number changes.
const cut = new WeakMap() // view → { qty, made }
export function lessHeld(view, qty) {
  if (!qty) return view
  const k = cut.get(view)
  if (k?.qty === qty) return k.made
  const made = Object.freeze({ ...view, stock: r2(view.stock - qty) })
  cut.set(view, { qty, made })
  return made
}
