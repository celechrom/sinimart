import { skey } from '../core/channel'
import { readJson, writeJson } from '../core/device'
import { tell } from '../core/native'
import { getCdsCfg } from './cdsThemes'
// Customer-facing display: the POS publishes what the customer should see.
// Same device: BroadcastChannel (+ last message in localStorage for late joiners).
// Sini Mart Android app: forwarded to the second screen by the native bridge.
let chan = null
try {
  chan = new BroadcastChannel('sinimart-cds')
} catch {
  /* old browser */
}
export function cdsSend(msg) {
  // look = festive theme + promo line chosen on this till; dark = this till's Dark mode
  const dark = document.documentElement.classList.contains('dark')
  const m = { ...msg, at: Date.now(), look: getCdsCfg(), dark }
  writeJson('sinimart-cds-last', m)
  try {
    chan?.postMessage(m)
  } catch {
    /* */
  }
  tell('sendToDisplay', JSON.stringify(m))
}
export function cdsListen(cb) {
  const last = readJson('sinimart-cds-last')
  if (last) cb(last)
  const h = (e) => cb(e.data)
  chan?.addEventListener('message', h)
  window.__cds = (json) => {
    try {
      cb(typeof json === 'string' ? JSON.parse(json) : json)
    } catch {
      /* */
    }
  }
  const st = (e) => {
    if (e.key === skey('sinimart-cds-last') && e.newValue)
      try {
        cb(JSON.parse(e.newValue))
      } catch {
        /* */
      }
  }
  window.addEventListener('storage', st)
  return () => {
    chan?.removeEventListener('message', h)
    window.removeEventListener('storage', st)
  }
}
export const hasNativeDisplay = () => !!tell('hasSecondScreen')
// PC with two monitors (Chrome/Edge): open the display full-size on the other screen
export async function openCdsWindow() {
  let feat = 'width=1024,height=600'
  try {
    if (window.getScreenDetails) {
      const sd = await window.getScreenDetails()
      const other = sd.screens.find((x) => x !== sd.currentScreen) || sd.currentScreen
      feat = `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`
    }
  } catch {
    /* permission refused: open normally */
  }
  return window.open('./cds.html', 'sinimart-cds', feat)
}
