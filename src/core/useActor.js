// Tell the activity log who is using this app, and write down sign-ins and sign-outs.
import { useEffect, useRef } from 'react'
import { setActor, addActivity } from './activity'
import { readText, writeText } from './device'
import { deviceCode } from './cloud'

export function useActor(user, app, storeId, setDb) {
  const last = useRef(null) // who was signed in since this screen opened
  useEffect(() => {
    const K = 'sinimart-actor-' + app
    const who = { employeeId: user?.id, app, storeId: storeId || null, device: deviceCode() }
    setActor(user ? who : null)
    const line = (u, action) =>
      setDb((d) => {
        addActivity(d, [{ coll: 'session', area: 'Sign-in', action, name: u.name, changes: [] }], {
          ...who,
          employeeId: u.id,
        })
      })
    const was = last.current
    last.current = user || null
    if (user && was?.id !== user.id) {
      // the stored id means a reload (or going to the other app and back) is not a new sign-in
      const [id, at] = (readText(K) || '').split('|')
      writeText(K, user.id + '|' + Date.now())
      if (id !== user.id || Date.now() - Number(at) > 15 * 60000) line(user, 'signed in')
    } else if (!user && was) {
      writeText(K, null)
      line(was, 'signed out')
    }
  }, [user?.id, app, storeId]) // eslint-disable-line react-hooks/exhaustive-deps
}
