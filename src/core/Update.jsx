// Updates (round 3 M1, round 4 H1): an open app checks for a newer build when it starts, every
// few minutes and when it comes back to the screen. When there is one it shows "Update now".
// A till whose build is older than the newest one that has used this shop's data does not sell
// until it is updated (see Outdated below).
import { useEffect, useState } from 'react'
import { RefreshCw, ShieldAlert } from 'lucide-react'
import { BUILD, versionText } from './channel'
import { fetchT } from './net'

// past every cache: the service worker's saved page and the browser's own copy
export async function hardUpdate() {
  try {
    const r = await navigator.serviceWorker?.getRegistration()
    await r?.update()
  } catch {
    /* offline */
  }
  try {
    const scope = new URL('./', location.href).href
    for (const k of await caches.keys()) if (k.endsWith(' ' + scope)) await caches.delete(k)
  } catch {
    /* no caches */
  }
  location.replace(location.pathname + '?v=' + Date.now() + location.hash)
}

export function UpdateBanner() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!BUILD.commit || location.protocol !== 'https:') return
    let stop = false
    const check = async () => {
      try {
        navigator.serviceWorker
          ?.getRegistration()
          .then((r) => r?.update())
          .catch(() => {})
        const r = await fetchT('./version.json?t=' + Date.now(), { cache: 'no-store' }, 10000)
        const v = await r.json()
        if (!stop && v.commit && v.commit !== BUILD.commit) setReady(true)
      } catch {
        /* offline: try again later */
      }
    }
    const t = setTimeout(check, 3000),
      iv = setInterval(check, 5 * 60 * 1000)
    const vis = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', vis)
    navigator.serviceWorker?.addEventListener?.('controllerchange', check)
    return () => {
      stop = true
      clearTimeout(t)
      clearInterval(iv)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [])
  if (!ready) return null
  return (
    <div className="update-bar" role="alert">
      <RefreshCw size={18} />
      <span className="grow">A new version of Sini Mart is ready.</span>
      <button className="btn sm" onClick={hardUpdate}>
        UPDATE NOW
      </button>
    </div>
  )
}

// the till is on an older build than the data has seen: no selling until it updates
export function Outdated({ pos }) {
  return (
    <div className="outdated" role="alertdialog" aria-label="Update needed">
      <div className="card card-pad" style={{ maxWidth: 420, textAlign: 'center' }}>
        <ShieldAlert size={40} color="var(--danger)" />
        <h3>Update needed</h3>
        <p>
          This {pos ? 'till' : 'device'} is running an older version ({versionText()}) than the one the shop already
          uses. {pos ? 'Selling is paused until it updates — ' : ''}your ticket is kept.
        </p>
        <button className="btn primary block" onClick={hardUpdate}>
          <RefreshCw size={18} />
          UPDATE NOW
        </button>
        <div className="muted small" style={{ marginTop: 8 }}>
          No internet? Connect first, then tap Update now.
        </div>
      </div>
    </div>
  )
}
