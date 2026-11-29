import { skey } from './channel'
// Customer-facing display: the POS publishes what the customer should see.
// Same device: BroadcastChannel (+ last message in localStorage for late joiners).
// Sini Mart Android app: forwarded to the second screen by the native bridge.
let chan = null
try { chan = new BroadcastChannel('sinimart-cds') } catch { /* old browser */ }
export function cdsSend(msg) {
  const m = { ...msg, at: Date.now() }
  try { localStorage.setItem('sinimart-cds-last', JSON.stringify(m)) } catch { /* */ }
  try { chan?.postMessage(m) } catch { /* */ }
  try { window.SiniMartNative?.sendToDisplay?.(JSON.stringify(m)) } catch { /* */ }
}
export function cdsListen(cb) {
  try { const last = JSON.parse(localStorage.getItem('sinimart-cds-last') || 'null'); if (last) cb(last) } catch { /* */ }
  const h = (e) => cb(e.data)
  chan?.addEventListener('message', h)
  window.__cds = (json) => { try { cb(typeof json === 'string' ? JSON.parse(json) : json) } catch { /* */ } }
  const st = (e) => { if (e.key === skey('sinimart-cds-last') && e.newValue) try { cb(JSON.parse(e.newValue)) } catch { /* */ } }
  window.addEventListener('storage', st)
  return () => { chan?.removeEventListener('message', h); window.removeEventListener('storage', st) }
}
export const hasNativeDisplay = () => !!window.SiniMartNative?.hasSecondScreen?.()
// PC with two monitors (Chrome/Edge): open the display full-size on the other screen
export async function openCdsWindow() {
  let feat = 'width=1024,height=600'
  try {
    if (window.getScreenDetails) {
      const sd = await window.getScreenDetails()
      const other = sd.screens.find((x) => x !== sd.currentScreen) || sd.currentScreen
      feat = `left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`
    }
  } catch { /* permission refused: open normally */ }
  return window.open('./cds.html', 'sinimart-cds', feat)
}
