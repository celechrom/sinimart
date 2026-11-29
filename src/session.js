// Keep the logged-in staff member for this browser tab while it is in use (bug report M14):
// going to the Back Office and pressing Back no longer asks for the PIN again.
// Only this tab (sessionStorage), and only within the auto-lock time (10 minutes if auto-lock is off).
import { useCallback, useEffect, useRef, useState } from 'react'

export function useSessionUser(db, key) {
  const K = 'sinimart-session-' + key
  const [user, setRaw] = useState(null)
  const tried = useRef(false)
  const maxIdle = () => (Number(db?.settings?.autoLockMin) || 10) * 60000
  const setUser = useCallback((u) => {
    setRaw(u)
    try { if (u) sessionStorage.setItem(K, JSON.stringify({ id: u.id, at: Date.now() })); else sessionStorage.removeItem(K) } catch { /* private mode */ }
  }, [K])
  // restore once the data is loaded
  useEffect(() => {
    if (!db || tried.current) return
    tried.current = true
    try {
      const x = JSON.parse(sessionStorage.getItem(K) || 'null')
      const u = x && Date.now() - x.at < maxIdle() && db.employees.find((e) => e.id === x.id && (e.pinHash || e.pin))
      if (u) setRaw(u) // eslint-disable-line react-hooks/set-state-in-effect
      else sessionStorage.removeItem(K)
    } catch { /* */ }
  }, [db]) // eslint-disable-line react-hooks/exhaustive-deps
  // remember that the tab is still in use
  useEffect(() => {
    if (!user) return
    let last = 0
    const bump = () => { const now = Date.now(); if (now - last < 20000) return; last = now; try { sessionStorage.setItem(K, JSON.stringify({ id: user.id, at: now })) } catch { /* */ } }
    const evs = ['pointerdown', 'keydown']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    return () => evs.forEach((e) => window.removeEventListener(e, bump, true))
  }, [user, K])
  return [user, setUser]
}
