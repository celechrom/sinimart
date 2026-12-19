// App errors: the owner hears about them on Telegram (when owner alerts are set up), once an hour per error.
import { notify } from './alerts'
import { CHANNEL, BUILD } from './channel'
import { loadDeviceStore } from './store'
import { latestDb } from './live'
import { readJson, writeJson } from './device'

const SEEN = 'sinimart-errors-sent'
const app = () => (location.pathname.match(/(pos|backoffice|cds)\.html/) || [])[1] || 'app'
const ignore = (msg) =>
  !msg || /ResizeObserver loop|^Script error\.?$|Load failed|NetworkError|Failed to fetch/i.test(msg)

export function reportError(err, where = '') {
  try {
    const msg = String(err?.message || err || '').slice(0, 300)
    if (ignore(msg)) return
    const seen = readJson(SEEN, {})
    const now = Date.now()
    if (seen[msg] && now - seen[msg] < 3600e3) return
    seen[msg] = now
    writeJson(SEEN, Object.fromEntries(Object.entries(seen).filter(([, t]) => now - t < 86400e3)))
    const db = latestDb()
    if (!db) return
    const shop = (() => {
      try {
        const id = loadDeviceStore(app() === 'backoffice' ? 'bo' : 'pos')
        return db.stores?.find((s) => s.id === id)?.name
      } catch {
        return null
      }
    })()
    const stack = String(err?.stack || where || '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 3)
      .join('\n')
    notify(
      db,
      'crash',
      `⚠️ App error on the ${app() === 'pos' ? 'POS' : app() === 'backoffice' ? 'Back Office' : app()}${shop ? ' at ' + shop : ''} (${CHANNEL}${BUILD?.commit ? ' ' + BUILD.commit : ''}, ${navigator.userAgent.match(/\(([^)]+)\)/)?.[1] || ''}):\n${msg}${stack ? '\n' + stack : ''}`,
    )
  } catch {
    /* reporting must never break the app */
  }
}

export function watchErrors() {
  window.addEventListener('error', (e) => reportError(e.error || e.message))
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason))
}
