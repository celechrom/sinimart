// iPhone / iPad: the POS and Back Office run as Home Screen web apps.
// Safari can't print to Bluetooth/USB receipt printers, so receipts go through AirPrint (the print dialog).
import { useState } from 'react'
import { Share, X } from 'lucide-react'
import { readText, writeText } from './device'

export const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
export const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches)
const KEY = 'sinimart-ios-hint'

export function IosHint() {
  const [show, setShow] = useState(() => isIOS() && !isStandalone() && !readText(KEY))
  if (!show) return null
  const close = () => {
    writeText(KEY, '1')
    setShow(false)
  }
  return (
    <div className="ios-hint" role="note">
      <Share size={22} />
      <div>
        <b>Add to Home Screen</b>
        <div className="small">
          Tap <b>Share</b> → <b>Add to Home Screen</b>. It then opens full screen, keeps working offline and keeps this
          device's data safe.
        </div>
      </div>
      <button className="iconbtn" aria-label="Close" onClick={close}>
        <X size={18} />
      </button>
    </div>
  )
}

// Ask the browser not to clear this device's data (sales waiting to sync, open tickets) when space runs low.
export function keepData() {
  try {
    navigator.storage?.persist?.().catch(() => {})
  } catch {
    /* not supported */
  }
}
