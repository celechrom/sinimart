// Finding records by id (or by another field) without reading the whole list every time.
// For screens and reports that look things up inside a loop: one pass over the list instead of one per look-up.
import { isDraft } from 'immer'

// A list in the shop data is never changed in place: a change makes a new list. So what is worked out from a list
// stays right for as long as that list is in use, and is dropped together with it. The count is kept beside it
// for the few places that do add to a plain list (the practice data, bringing saved data up to date).
// Inside a change (an immer draft) records are added, replaced and removed in place: nothing is kept there.
const kept = new WeakMap() // list → { n: its length when read, id: Map, by: { field: Map } }
const NONE = new Map()
const keptOf = (list) => {
  let k = kept.get(list)
  if (!k || k.n !== list.length) kept.set(list, (k = { n: list.length, id: null, by: {} }))
  return k
}
function mapById(list) {
  const m = new Map()
  // the first record with an id wins, as with list.find((x) => x.id === id)
  for (const x of list) if (!m.has(x.id)) m.set(x.id, x)
  return m
}
function mapByField(list, field) {
  const m = new Map()
  for (const x of list) {
    const l = m.get(x[field])
    if (l) l.push(x)
    else m.set(x[field], [x])
  }
  return m
}

// byId(db.items).get(id) is db.items.find((i) => i.id === id). Read only: do not add to the Map.
export function byId(list) {
  if (!list) return NONE
  if (isDraft(list)) return mapById(list)
  const k = keptOf(list)
  return (k.id ??= mapById(list))
}

// groupBy(db.items, 'parentId').get(id) is db.items.filter((i) => i.parentId === id), or undefined when there is
// none. Read only: the lists it gives are shared by everyone who asks.
export function groupBy(list, field) {
  if (!list) return NONE
  if (isDraft(list)) return mapByField(list, field)
  const k = keptOf(list)
  return (k.by[field] ??= mapByField(list, field))
}
