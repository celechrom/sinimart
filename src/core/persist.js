import { skey } from './channel'
// Local storage of the whole shop database on this device.
// IndexedDB (hundreds of MB) with localStorage as a fallback; other tabs/apps on
// this device are told about saves through BroadcastChannel.
import { STORAGE_KEY } from './data'
import { readJson, writeJson, forget } from './device'

const DBN = 'sinimart-data',
  OS = 'kv',
  KEY = 'db',
  STAMP = 'stamp'
let idbp = null
function idb() {
  if (!idbp)
    idbp = new Promise((res, rej) => {
      try {
        const r = indexedDB.open(DBN, 1)
        r.onupgradeneeded = () => r.result.createObjectStore(OS)
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      } catch (e) {
        rej(e)
      }
    })
  // refused once (phones do this while the app is waking up): the next read tries again
  idbp.catch(() => {
    idbp = null
  })
  return idbp
}
const tx = async (mode, fn) => {
  const d = await idb()
  return new Promise((res, rej) => {
    const t = d.transaction(OS, mode)
    const q = fn(t.objectStore(OS))
    t.oncomplete = () => res(q?.result)
    t.onerror = () => rej(t.error)
  })
}

// made when first needed, so code that only reads the outbox (and the tests) does not hold one open
let chan
const channel = () => {
  if (chan === undefined) {
    try {
      chan = new BroadcastChannel('sinimart-db')
    } catch {
      chan = null
    }
  }
  return chan
}
const tabId = Math.random().toString(36).slice(2)

// ── The change log ──
// Writing the whole shop data takes longer the more history a device holds (all of it is copied each time, and the
// screen cannot react meanwhile). So between two whole copies a save can write only WHAT CHANGED, as a small record:
//   'db'             the whole shop data, as before
//   ['log', stamp]   { from, to, ch } — the changes that take the data from stamp `from` to stamp `to`
//   'stamp'          the stamp of the newest state, as before
// Reading = the whole copy, then every change record that follows on from it. Writing a whole copy clears the records.
// Records that do not follow on from the whole copy (an older version of the app wrote a whole copy and left them)
// are never used.
//
// LOG_SAVES: change records are written (step 2, 15 Dec 2026). Every version since 13 Dec 2026 (step 1) can read
// them. A version from before step 1 must never be put back on the shops: it would read only the whole copy and miss
// the newest changes on a device. The roll-back workflow refuses such a version (usable() in pages.yml).
// Tests can force it either way with window.__SM_LOG_SAVES (true / false).
const LOG_SAVES = true
export const logSaves = () => {
  const t = typeof window !== 'undefined' ? window.__SM_LOG_SAVES : undefined
  return t === true || t === false ? t : LOG_SAVES
}
// a whole copy is written again after this many change records
export const LOG_MAX = 1000
const LOG = 'log'
const logRange = () => IDBKeyRange.bound([LOG], [LOG, []])

// What differs between two versions of the shop data that share their unchanged parts (immer keeps them shared):
// one entry per top-level part.
//   { k, all }                 the part as a whole (settings, counters…)
//   { k, gone: true }          the part is no longer there
//   { k, n, at, del, add }     a list that had n records: at = [[place, record]…] replaced where they are,
//                              del = places taken out, add = records put at the end
export function changesBetween(a, b) {
  const out = []
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === '_stamp' || a[k] === b[k]) continue
    if (b[k] === undefined) out.push({ k, gone: true })
    else if (Array.isArray(a[k]) && Array.isArray(b[k])) {
      // (another list object with the same records in the same places is no change)
      const e = listChanges(a[k], b[k])
      if (e.at.length || e.del.length || e.add.length) out.push({ k, ...e })
    } else out.push({ k, all: b[k] })
  }
  return out
}
// The two lists are walked side by side. A record at the same place with the same id was replaced; with another id,
// the old one was taken out. Whatever is left of the new list was put at the end. Laid on the old list in that order
// (replace, take out, add) this always gives the new list, whatever the ids are; ids only keep the entry small.
function listChanges(a, b) {
  const at = [],
    del = []
  let i = 0,
    j = 0
  while (i < a.length && j < b.length) {
    const x = a[i],
      y = b[j]
    if (x === y) {
      i++
      j++
    } else if (x?.id === y?.id) {
      at.push([i, y])
      i++
      j++
    } else {
      del.push(i)
      i++
    }
  }
  for (; i < a.length; i++) del.push(i)
  return { n: a.length, at, del, add: b.slice(j) }
}
// how many records an entry list replaces, takes out and adds (a very big change is better written as a whole copy)
export const changeSize = (ch) => ch.reduce((n, e) => n + (e.at ? e.at.length + e.del.length + e.add.length : 1), 0)
// Lay changes on the data they were made from (the data is changed in place). False, and nothing done, when the data
// is not what the changes were made from.
export function applyChanges(db, ch) {
  for (const e of ch) if (e.at && !(Array.isArray(db[e.k]) && db[e.k].length === e.n)) return false
  for (const e of ch) {
    if (e.gone) {
      delete db[e.k]
      continue
    }
    if (!e.at) {
      db[e.k] = e.all
      continue
    }
    let list = db[e.k]
    for (const [i, v] of e.at) list[i] = v
    if (e.del.length) {
      const dead = new Set(e.del)
      list = list.filter((_, i) => !dead.has(i))
    }
    for (const v of e.add) list.push(v)
    db[e.k] = list
  }
  return true
}
// the whole copy with the change records that follow on from it
export function replay(db, recs) {
  if (!db || !recs?.length) return db
  const byFrom = new Map(recs.map((r) => [r.from, r]))
  let st = db._stamp
  for (let left = recs.length, r; left > 0 && (r = byFrom.get(st)); left--) {
    if (!applyChanges(db, r.ch)) break
    st = r.to
  }
  db._stamp = st
  return db
}
// the whole copy and its change records, read together; n = how many change records the device holds, and
// stamp = the stamp stored beside them
const readAll = async () => {
  const d = await idb()
  return new Promise((res, rej) => {
    const t = d.transaction(OS, 'readonly'),
      s = t.objectStore(OS)
    const a = s.get(KEY),
      b = s.getAll(logRange()),
      c = s.get(STAMP)
    t.oncomplete = () => res({ db: replay(a.result, b.result), n: b.result.length, stamp: c.result })
    t.onerror = () => rej(t.error)
  })
}

// What this device holds. exact: the data is, record for record, what the device storage holds now (the whole copy
// with every change record laid on it, up to the stored stamp), so the next save can be a change record against it.
export async function readStored() {
  try {
    const v = await readAll()
    if (v.db) return { db: v.db, n: v.n, exact: !!v.stamp && v.db._stamp === v.stamp }
  } catch {
    /* fall back */
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return { db: JSON.parse(raw), n: 0, exact: false }
  } catch {
    /* none */
  }
  return { db: null, n: 0, exact: false }
}
export const readRaw = async () => (await readStored()).db

// ── The first save after the app starts ──
// The data just read is brought up to date in place before it is used (missing parts added, old history dropped).
// To write the first save as a change record too, the app keeps the data AS IT WAS READ: shapeOf, taken before
// anything touches it. changesBetween(that shape, the data now) is then what the device lacks.
// Every list is copied (the records in it are the same ones), so a list that is added to in place still differs.
export function shapeOf(db) {
  const shape = { ...db }
  for (const k of Object.keys(shape)) if (Array.isArray(shape[k])) shape[k] = [...shape[k]]
  return shape
}
// A record that was only tidied in place (a missing field filled in) is the same object in the shape and in the
// data, so no change record carries it: it is tidied again at the next start, to the same result, until the next
// whole copy. That is only safe for tidying that depends on the record alone; a step that depends on anything else
// puts a new record in the list, which a change record does carry (the rules are above migrate in data.js).
// A step that changes a part that is not a list (the settings, the counters) is seen by smallParts, which reads
// differently before and after, and the app then writes the whole copy as it always did.
// One text of every part that is not a list (settings, counters, …), the same whatever order the keys are in.
export function smallParts(db) {
  const inOrder = (v) =>
    Array.isArray(v)
      ? v.map(inOrder)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, inOrder(v[k])]),
          )
        : v
  const parts = {}
  for (const k of Object.keys(db).sort()) if (k !== '_stamp' && !Array.isArray(db[k])) parts[k] = inOrder(db[k])
  return JSON.stringify(parts)
}
const announce = (db) => {
  try {
    channel()?.postMessage({ from: tabId, stamp: db._stamp })
  } catch {
    /* */
  }
}
export async function writeRaw(db) {
  let ok = false
  try {
    await tx('readwrite', (s) => {
      s.put(db._stamp, STAMP)
      s.put(db, KEY)
      s.delete(logRange())
    })
    ok = true
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* */
    }
  } catch {
    /* fall back */
  }
  if (!ok) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
      ok = true
    } catch {
      /* full */
    }
  }
  announce(db)
  if (!ok) window.dispatchEvent(new CustomEvent('sinimart-storage-full'))
  return ok
}

// Save our changes on top of whatever is stored, as ONE IndexedDB transaction: read what is saved, work out what to
// write, write it. IndexedDB lets one read-write transaction at a time through, so another tab (or the Back Office
// app) saving at the same moment cannot slip in between our read and our write and have its sale overwritten.
//   ourStamp   the stamp of the copy we last read or wrote
//   merge(raw) called with the saved copy (only when somebody else saved since ourStamp) and returns what to write
//   plain()    returns what to write when nobody else saved (our own copy as it is now)
//   part()     optional; called instead of plain() when nobody else saved. It may return { stamp, ch }: only these
//              changes are written (a change record, see above), { skip: true }: nothing differs, nothing is written,
//              or null: write the whole copy (plain() is called)
// The saved stamp is kept as its own small record, so when nobody else saved, the (large) database is not read at all.
// Returns true when saved. Without IndexedDB it falls back to reading and writing separately.
export async function updateRaw(ourStamp, plain, merge, part) {
  try {
    const d = await idb()
    const out = await new Promise((res, rej) => {
      let next = null,
        failed = null
      const t = d.transaction(OS, 'readwrite'),
        s = t.objectStore(OS)
      const write = (v) => {
        next = v
        s.put(v._stamp, STAMP)
        s.put(v, KEY)
        s.delete(logRange())
      }
      const guard = (fn) => {
        try {
          fn()
        } catch (e) {
          failed = e
          try {
            t.abort()
          } catch {
            /* */
          }
        }
      }
      const g = s.get(STAMP)
      g.onsuccess = () =>
        guard(() => {
          if (g.result && g.result === ourStamp) {
            const p = part?.()
            if (p?.skip) return
            if (p) {
              next = { _stamp: p.stamp }
              s.put({ from: ourStamp, to: p.stamp, ch: p.ch }, [LOG, p.stamp])
              s.put(p.stamp, STAMP)
              return
            }
            return write(plain())
          }
          // a stamp we do not know (another tab saved), or none stored yet: read the copy (with its change records) and merge
          const r = s.get(KEY),
            l = s.getAll(logRange())
          l.onsuccess = () => guard(() => write(merge(replay(r.result || null, l.result))))
        })
      t.oncomplete = () => res(next)
      t.onerror = () => rej(failed || t.error)
      t.onabort = () => rej(failed || t.error || new Error('aborted'))
    })
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      /* */
    }
    if (out) announce(out)
    return true
  } catch {
    // no IndexedDB, or it refused: read and write separately (the old way)
    const raw = await readRaw()
    return writeRaw(raw && raw._stamp && raw._stamp !== ourStamp ? merge(raw) : plain())
  }
}
// Changes waiting to go to the cloud. Kept next to the data, where there is room for thousands
// (a big item import made offline). Older versions kept them in localStorage; those are taken over.
const OUTBOX = 'outbox',
  OLD_OUTBOX = 'sinimart-outbox'
export async function readOutbox() {
  let list = []
  try {
    list = (await tx('readonly', (s) => s.get(OUTBOX))) || []
  } catch {
    /* no IndexedDB: localStorage only */
  }
  const old = readJson(OLD_OUTBOX, [])
  return old.length ? [...old, ...list] : list
}
// true when saved; false when this device has no room left (the caller says so on screen)
export async function writeOutbox(list) {
  try {
    await tx('readwrite', (s) => s.put(list, OUTBOX))
    forget(OLD_OUTBOX)
    return true
  } catch {
    /* fall back */
  }
  return list.length ? writeJson(OLD_OUTBOX, list) : forget(OLD_OUTBOX)
}

export function onOtherTabChange(cb) {
  const chan = channel()
  if (!chan) {
    const h = (e) => {
      if (e.key === skey(STORAGE_KEY)) cb()
    }
    window.addEventListener('storage', h)
    return () => window.removeEventListener('storage', h)
  }
  const h = (e) => {
    if (e.data?.from !== tabId) cb(e.data?.stamp)
  }
  chan.addEventListener('message', h)
  return () => chan.removeEventListener('message', h)
}
