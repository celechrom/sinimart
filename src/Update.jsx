// M1: when a newer build is on the server, an open app says "Update ready — tap to reload".
// Deployed builds only (a local or test build has no commit to compare).
import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { BUILD } from './channel'

export function UpdateBanner({ busy }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!BUILD.commit || location.protocol !== 'https:') return
    let stop = false
    const check = async () => {
      try {
        const r = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' })
        const v = await r.json()
        if (!stop && v.commit && v.commit !== BUILD.commit) setReady(true)
      } catch { /* offline: try again later */ }
    }
    const t = setTimeout(check, 4000), iv = setInterval(check, 15 * 60 * 1000)
    const vis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', vis)
    navigator.serviceWorker?.addEventListener?.('controllerchange', check)
    return () => { stop = true; clearTimeout(t); clearInterval(iv); document.removeEventListener('visibilitychange', vis) }
  }, [])
  if (!ready) return null
  return (
    <button className="update-banner" onClick={() => { if (busy?.() && !window.confirm('A sale is still on the ticket. Reload now? (The ticket is kept.)')) return; location.reload() }}>
      <RefreshCw size={16} />Update ready — tap to reload
    </button>
  )
}
