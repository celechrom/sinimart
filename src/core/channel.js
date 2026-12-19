// Which copy of the app this is, set when it is built:
//   shops   — the version the shops use (every push to main; there is no beta any more)
//   beta    — no longer published; the code stays so an old beta copy on a device keeps working
//   preview — a local or test build
/* global __SM_BUILD__ */
export const BUILD =
  typeof __SM_BUILD__ !== 'undefined'
    ? __SM_BUILD__
    : { channel: 'preview', version: '', commit: '', release: '', time: 0 }
export const CHANNEL = BUILD.channel

// The shops and beta apps are two folders of the same website, so on one device they would
// share storage. The beta keeps everything under its own names (sinimart-beta-…): testing
// on the owner's phone never touches the shop's data on that phone.
const BETA = CHANNEL === 'beta'
const ns = (k) =>
  typeof k === 'string' && k.startsWith('sinimart-') && !k.startsWith('sinimart-beta-')
    ? 'sinimart-beta-' + k.slice(9)
    : k
export const skey = (k) => (BETA ? ns(k) : k)
// keys that belong to this copy of the app (used when wiping a removed device)
export const ownKey = (k) => (BETA ? k.startsWith('sinimart-beta-') : k.startsWith('sinimart'))

if (BETA && typeof window !== 'undefined') {
  const P = Storage.prototype
  for (const m of ['getItem', 'setItem', 'removeItem']) {
    const f = P[m]
    P[m] = function (k, ...a) {
      return f.call(this, ns(k), ...a)
    }
  }
  const F = IDBFactory.prototype
  for (const m of ['open', 'deleteDatabase']) {
    const f = F[m]
    F[m] = function (name, ...a) {
      return f.call(this, ns(name), ...a)
    }
  }
  const BC = window.BroadcastChannel
  if (BC)
    window.BroadcastChannel = class extends BC {
      constructor(name) {
        super(ns(name))
      }
    }
}

export function versionText() {
  const c = BUILD.commit ? BUILD.commit.slice(0, 7) : ''
  if (CHANNEL === 'shops') return `v${BUILD.version}${c ? ' · ' + c : ''}`
  if (CHANNEL === 'beta') return `Beta${c ? ' · ' + c : ''}`
  return 'Preview'
}

// the newest build that has used this data, per channel. A till on an older build must update.
export const BUILD_TIME = Number(BUILD.time) || 0
export const minBuildOf = (db) => Number(db?.settings?.minBuild?.[CHANNEL]) || 0
export const isOutdated = (db) => !!BUILD_TIME && minBuildOf(db) > BUILD_TIME
// record this build as the newest one (returns true when the data changed)
export function noteBuild(d) {
  if (!BUILD_TIME || minBuildOf(d) >= BUILD_TIME) return false
  d.settings.minBuild = { ...(d.settings.minBuild || {}), [CHANNEL]: BUILD_TIME }
  return true
}
