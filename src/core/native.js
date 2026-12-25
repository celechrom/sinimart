// The Sini Mart Android app (window.SiniMartNative). Slow work — printing, searching for Bluetooth printers,
// checking a printer, saving a file — runs in the app's background and answers later, so the till never
// freezes while a printer is being reached. Quick things (open a link, the app's settings) are told at once.
const app = () => (typeof window !== 'undefined' ? window.SiniMartNative : null)
export const inApp = () => !!app()

const waiting = new Map()
let next = 0
if (typeof window !== 'undefined') {
  window.__smReply = (id, ok, value) => {
    const w = waiting.get(id)
    if (!w) return
    waiting.delete(id)
    clearTimeout(w.timer)
    if (ok) w.resolve(value)
    else w.reject(new Error(value || 'The app could not do that'))
  }
}
const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))

// ask the app to do something slow; the answer is a string ('true' / 'false', JSON, a message)
export async function ask(method, ...args) {
  const a = app()
  if (!a) throw new Error('This needs the Sini Mart Android app')
  if (a.call) {
    return new Promise((resolve, reject) => {
      const id = 'c' + ++next
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new Error('The app did not answer in time'))
      }, 60000)
      waiting.set(id, { resolve, reject, timer })
      a.call(id, method, JSON.stringify(args))
    })
  }
  // apps from before Dec 2026 answer directly and the page waits: let the screen show "Searching…" first
  if (typeof a[method] !== 'function') throw new Error('Update the Sini Mart Android app to use this')
  await frames()
  return String(a[method](...args))
}
// quick things answered at once; undefined when the app (or this part of it) is not there
export function tell(method, ...args) {
  try {
    const a = app()
    return typeof a?.[method] === 'function' ? a[method](...args) : undefined
  } catch {
    return undefined
  }
}
export const appHas = (method) => typeof app()?.[method] === 'function'
// Several photos in one go from the gallery: Android apps from before 25 Dec 2026 lose them all when more than one can
// be picked, so there the page asks for one at a time.
export const canPickMany = () => !inApp() || appHas('manyPhotos')
