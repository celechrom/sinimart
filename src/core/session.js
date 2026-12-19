// Keep the logged-in staff member for this browser tab while it is in use:
// going to the Back Office and pressing Back no longer asks for the PIN again.
// Only this tab (sessionStorage), and only within the auto-lock time (10 minutes if auto-lock is off).
// Round 4: the saved entry is signed with a key kept on this device, so editing the id in the
// browser's tools does not sign someone else in; while the screen is locked nothing is saved.
import { useCallback, useEffect, useRef, useState } from 'react'
import { readText, writeText } from './device'

const DK = 'sinimart-device-key'
function deviceKey() {
  let k = readText(DK)
  if (!k) {
    k = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    if (!writeText(DK, k)) return 'no-storage'
  }
  return k
}
// small keyed hash (FNV-1a, two lanes) — enough to stop a hand-edited id
function sign(text) {
  let a = 0x811c9dc5,
    b = 0x01000193 ^ 0x5bd1e995
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0
    b ^= b >>> 13
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0')
}
const sigFor = (id, at) => sign(`${id}|${at}|${deviceKey()}`)
const entry = (id) => {
  const at = Date.now()
  return JSON.stringify({ id, at, sig: sigFor(id, at) })
}

export function useSessionUser(db, key) {
  const K = 'sinimart-session-' + key
  const [user, setRaw] = useState(null)
  const tried = useRef(false)
  const paused = useRef(false)
  const maxIdle = () => (Number(db?.settings?.autoLockMin) || 10) * 60000
  const setUser = useCallback(
    (u) => {
      setRaw(u)
      try {
        if (u && !paused.current) sessionStorage.setItem(K, entry(u.id))
        else sessionStorage.removeItem(K)
      } catch {
        /* private mode */
      }
    },
    [K],
  )
  // locked screen: the tab forgets who was signed in until the PIN is typed again
  const setPaused = useCallback(
    (on, u) => {
      paused.current = on
      try {
        if (on || !u) sessionStorage.removeItem(K)
        else sessionStorage.setItem(K, entry(u.id))
      } catch {
        /* */
      }
    },
    [K],
  )
  // restore once the data is loaded
  useEffect(() => {
    if (!db || tried.current) return
    tried.current = true
    try {
      const x = JSON.parse(sessionStorage.getItem(K) || 'null')
      const ok = x && x.sig && x.sig === sigFor(x.id, x.at) && Date.now() - x.at < maxIdle()
      const u = ok && db.employees.find((e) => e.id === x.id && (e.pinHash || e.pin))
      if (u)
        setRaw(u) // eslint-disable-line react-hooks/set-state-in-effect
      else sessionStorage.removeItem(K)
    } catch {
      /* */
    }
  }, [db]) // eslint-disable-line react-hooks/exhaustive-deps
  // remember that the tab is still in use
  useEffect(() => {
    if (!user) return
    let last = 0
    const bump = () => {
      const now = Date.now()
      if (paused.current || now - last < 20000) return
      last = now
      try {
        sessionStorage.setItem(K, entry(user.id))
      } catch {
        /* */
      }
    }
    const evs = ['pointerdown', 'keydown']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    return () => evs.forEach((e) => window.removeEventListener(e, bump, true))
  }, [user, K])
  return [user, setUser, setPaused]
}
