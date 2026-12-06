import { skey } from './channel'
// Local storage of the whole shop database on this device.
// IndexedDB (hundreds of MB) with localStorage as a fallback; other tabs/apps on
// this device are told about saves through BroadcastChannel.
import { STORAGE_KEY } from './data'
import { readJson, writeJson, forget } from './device'

const DBN = 'sinimart-data', OS = 'kv', KEY = 'db', STAMP = 'stamp'
let idbp = null
function idb() {
  if (!idbp) idbp = new Promise((res, rej) => {
    try {
      const r = indexedDB.open(DBN, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(OS)
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    } catch (e) { rej(e) }
  })
  return idbp
}
const tx = async (mode, fn) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction(OS, mode); const q = fn(t.objectStore(OS)); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error) }) }

// made when first needed, so code that only reads the outbox (and the tests) does not hold one open
let chan
const channel = () => { if (chan === undefined) { try { chan = new BroadcastChannel('sinimart-db') } catch { chan = null } } return chan }
const tabId = Math.random().toString(36).slice(2)

export async function readRaw() {
  try { const v = await tx('readonly', (s) => s.get(KEY)); if (v) return v } catch { /* fall back */ }
  try { const raw = localStorage.getItem(STORAGE_KEY); if (raw) return JSON.parse(raw) } catch { /* none */ }
  return null
}
const announce = (db) => { try { channel()?.postMessage({ from: tabId, stamp: db._stamp }) } catch { /* */ } }
export async function writeRaw(db) {
  let ok = false
  try { await tx('readwrite', (s) => { s.put(db._stamp, STAMP); s.put(db, KEY) }); ok = true; try { localStorage.removeItem(STORAGE_KEY) } catch { /* */ } } catch { /* fall back */ }
  if (!ok) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); ok = true } catch { /* full */ } }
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
// The saved stamp is kept as its own small record, so when nobody else saved, the (large) database is not read at all.
// Returns true when saved. Without IndexedDB it falls back to reading and writing separately.
export async function updateRaw(ourStamp, plain, merge) {
  try {
    const d = await idb()
    const out = await new Promise((res, rej) => {
      let next = null, failed = null
      const t = d.transaction(OS, 'readwrite'), s = t.objectStore(OS)
      const write = (v) => { next = v; s.put(v._stamp, STAMP); s.put(v, KEY) }
      const guard = (fn) => { try { fn() } catch (e) { failed = e; try { t.abort() } catch { /* */ } } }
      const g = s.get(STAMP)
      g.onsuccess = () => guard(() => {
        if (g.result && g.result === ourStamp) return write(plain())
        const r = s.get(KEY)   // a stamp we do not know (another tab saved), or none stored yet: read the copy and merge
        r.onsuccess = () => guard(() => write(merge(r.result || null)))
      })
      t.oncomplete = () => res(next)
      t.onerror = () => rej(failed || t.error)
      t.onabort = () => rej(failed || t.error || new Error('aborted'))
    })
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* */ }
    announce(out)
    return true
  } catch {
    // no IndexedDB, or it refused: read and write separately (the old way)
    const raw = await readRaw()
    return writeRaw(raw && raw._stamp && raw._stamp !== ourStamp ? merge(raw) : plain())
  }
}
// Changes waiting to go to the cloud. Kept next to the data, where there is room for thousands
// (a big item import made offline). Older versions kept them in localStorage; those are taken over.
const OUTBOX = 'outbox', OLD_OUTBOX = 'sinimart-outbox'
export async function readOutbox() {
  let list = []
  try { list = (await tx('readonly', (s) => s.get(OUTBOX))) || [] } catch { /* no IndexedDB: localStorage only */ }
  const old = readJson(OLD_OUTBOX, [])
  return old.length ? [...old, ...list] : list
}
// true when saved; false when this device has no room left (the caller says so on screen)
export async function writeOutbox(list) {
  try { await tx('readwrite', (s) => s.put(list, OUTBOX)); forget(OLD_OUTBOX); return true } catch { /* fall back */ }
  return list.length ? writeJson(OLD_OUTBOX, list) : forget(OLD_OUTBOX)
}

export function onOtherTabChange(cb) {
  const chan = channel()
  if (!chan) {
    const h = (e) => { if (e.key === skey(STORAGE_KEY)) cb() }
    window.addEventListener('storage', h)
    return () => window.removeEventListener('storage', h)
  }
  const h = (e) => { if (e.data?.from !== tabId) cb(e.data?.stamp) }
  chan.addEventListener('message', h)
  return () => chan.removeEventListener('message', h)
}
