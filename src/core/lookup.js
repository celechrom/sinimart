// What is worked out from a list (a Map by id, a grouping, an order, a view) is kept for as long as the list is in use.
// For screens and reports that look things up inside a loop: one pass over the list instead of one per look-up.
import { isDraft } from 'immer'

// A list in the shop data is never changed in place: a change makes a new list. So what was worked out from a list
// stays right for as long as that list is in use, and is dropped together with it. The count is kept beside it
// for the few places that do add to a plain list (the practice data, bringing saved data up to date).
// Inside a change (an immer draft) records are added, replaced and removed in place: nothing is kept there.
const kept = new WeakMap() // list → { n: its length when read, made: Map(name → what was worked out) }
const NONE = new Map()

// ofList(db.items, 'A–Z', sort): sort(db.items) the first time, the same result every time after.
// Read only: everyone who asks gets the same object.
export function ofList(list, name, make) {
  if (isDraft(list)) return make(list)
  let k = kept.get(list)
  if (!k || k.n !== list.length) kept.set(list, (k = { n: list.length, made: new Map() }))
  if (k.made.has(name)) return k.made.get(name)
  const made = make(list)
  // A list put together inside a change (d.x = d.x.filter(…)) is a plain list of stand-ins. When the change ends
  // that very list holds the real records and the stand-ins stop working: what was worked out from them must not
  // be handed to the next screen. So nothing is kept for a list while any of its records is a stand-in.
  if (!list.some(isDraft)) k.made.set(name, made)
  return made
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

// byId(db.items).get(id) is db.items.find((i) => i.id === id)
export const byId = (list) => (list ? ofList(list, 'id', mapById) : NONE)

// groupBy(db.items, 'parentId').get(id) is db.items.filter((i) => i.parentId === id), or undefined when there is none
export const groupBy = (list, field) => (list ? ofList(list, 'by ' + field, (l) => mapByField(l, field)) : NONE)
