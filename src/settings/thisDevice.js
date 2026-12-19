// This device as the shop sees it: its "I'm here" to the Devices list, the shop the owner set for it,
// and being removed by the owner.
import { deviceCode } from '../core/cloud'
import { useEffect } from 'react'
import { savedNames, forget, writeText, readText } from '../core/device'
import { ownKey } from '../core/channel'

// Devices
const ua = () => {
  const u = navigator.userAgent
  return /SiniMartApp/.test(u)
    ? 'Sini Mart Android app'
    : /Android/.test(u)
      ? 'Android browser'
      : /iPhone|iPad/.test(u)
        ? 'iPhone / iPad'
        : /Windows/.test(u)
          ? 'Windows PC'
          : /Mac/.test(u)
            ? 'Mac'
            : 'Browser'
}

export const REMOVED = 'sinimart-removed'

// Each device says "I'm here" every 10 minutes (only with cloud sync)
export function useDeviceHeartbeat(db, setDb, cloud, app, storeId) {
  const on = !!cloud?.cfg?.orgId && !!db
  const me = on ? (db.devices || []).find((x) => x.id === deviceCode()) : null
  useEffect(() => {
    if (!on) return
    const beat = () =>
      setDb((d) => {
        const id = deviceCode(),
          now = Date.now()
        d.devices = d.devices || []
        let x = d.devices.find((v) => v.id === id)
        if (x?.revoked) return d
        if (x && now - (x.apps?.[app] || 0) < 9 * 60000 && (app !== 'pos' || x.storeId === storeId)) return d
        if (!x) {
          x = { id, name: (app === 'pos' ? 'POS ' : 'Back Office ') + id, createdAt: now, apps: {} }
          d.devices.push(x)
        }
        x.apps = { ...(x.apps || {}), [app]: now }
        x.lastSeen = now
        x.kind = ua()
        if (app === 'pos' && storeId) x.storeId = storeId
        return d
      })
    const t0 = setTimeout(beat, 3000)
    const t = setInterval(beat, 10 * 60000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [on, app, storeId]) // eslint-disable-line
  // removed by the owner: sign out and delete the data on this device
  useEffect(() => {
    if (!me?.revoked) return
    ;(async () => {
      try {
        await cloud.disconnect()
      } catch {
        /* */
      }
      try {
        indexedDB.deleteDatabase('sinimart-data')
      } catch {
        /* */
      }
      for (const k of savedNames()) if (ownKey(k)) forget(k)
      writeText(REMOVED, Date.now())
      location.reload()
    })()
  }, [me?.revoked]) // eslint-disable-line
}

// the shop the owner set for this device in Back Office → Devices (none when not set or no longer a shop)
export const deviceShop = (db) => {
  const x = db?.devices?.find((v) => v.id === deviceCode())
  return x?.assignedStoreId && db.stores?.some((s) => s.id === x.assignedStoreId) ? x.assignedStoreId : null
}

export const wasRemoved = () => !!readText(REMOVED)
