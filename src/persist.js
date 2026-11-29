import { skey } from './channel'
// Local storage of the whole shop database on this device.
// IndexedDB (hundreds of MB) with localStorage as a fallback; other tabs/apps on
// this device are told about saves through BroadcastChannel.
import { STORAGE_KEY } from './lib'

const DBN = 'sinimart-data', OS = 'kv', KEY = 'db'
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

let chan = null
try { chan = new BroadcastChannel('sinimart-db') } catch { /* old browser */ }
const tabId = Math.random().toString(36).slice(2)

export async function readRaw() {
  try { const v = await tx('readonly', (s) => s.get(KEY)); if (v) return v } catch { /* fall back */ }
  try { const raw = localStorage.getItem(STORAGE_KEY); if (raw) return JSON.parse(raw) } catch { /* none */ }
  return null
}
export async function writeRaw(db) {
  let ok = false
  try { await tx('readwrite', (s) => s.put(db, KEY)); ok = true; try { localStorage.removeItem(STORAGE_KEY) } catch { /* */ } } catch { /* fall back */ }
  if (!ok) { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); ok = true } catch { /* full */ } }
  try { chan?.postMessage({ from: tabId, stamp: db._stamp }) } catch { /* */ }
  if (!ok) window.dispatchEvent(new CustomEvent('sinimart-storage-full'))
  return ok
}
export function onOtherTabChange(cb) {
  if (!chan) {
    const h = (e) => { if (e.key === skey(STORAGE_KEY)) cb() }
    window.addEventListener('storage', h)
    return () => window.removeEventListener('storage', h)
  }
  const h = (e) => { if (e.data?.from !== tabId) cb(e.data?.stamp) }
  chan.addEventListener('message', h)
  return () => chan.removeEventListener('message', h)
}
