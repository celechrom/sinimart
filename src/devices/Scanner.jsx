// Phone camera barcode scanner: uses the browser's own BarcodeDetector when it has one (Chrome / Android),
// otherwise the ZXing reader (iPhone Safari). Loaded only when the camera button is pressed.
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ScanLine, Camera } from 'lucide-react'
import { Modal } from '../core/ui'

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']

async function zxingReader() {
  const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ])
  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
    BarcodeFormat.CODE_39,
    BarcodeFormat.ITF,
    BarcodeFormat.QR_CODE,
  ])
  hints.set(DecodeHintType.TRY_HARDER, true)
  return new BrowserMultiFormatReader(hints)
}

function ScanModal({ onCode, onClose }) {
  const vref = useRef(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stop = false,
      stream = null,
      controls = null,
      timer = null
    const cleanup = () => {
      clearInterval(timer)
      try {
        controls?.stop()
      } catch {
        /* */
      }
      try {
        stream?.getTracks().forEach((t) => t.stop())
      } catch {
        /* */
      }
    }
    const done = (code) => {
      if (stop || !code) return
      stop = true
      cleanup()
      try {
        navigator.vibrate?.(60)
      } catch {
        /* */
      }
      onCode(String(code).trim())
    }
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam')
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        })
        if (stop) return cleanup()
        const v = vref.current
        if ('BarcodeDetector' in window) {
          v.srcObject = stream
          await v.play()
          let det
          try {
            det = new window.BarcodeDetector({ formats: FORMATS })
          } catch {
            det = new window.BarcodeDetector()
          }
          timer = setInterval(async () => {
            try {
              const r = await det.detect(v)
              if (r[0]?.rawValue) done(r[0].rawValue)
            } catch {
              /* next frame */
            }
          }, 200)
        } else {
          const reader = await zxingReader()
          if (stop) return cleanup()
          controls = await reader.decodeFromStream(stream, v, (res) => {
            if (res) done(res.getText())
          })
        }
      } catch (e) {
        setErr(
          /nocam/.test(String(e?.message))
            ? 'This browser cannot open the camera here. Take a photo of the barcode instead.'
            : /denied|NotAllowed|Permission/i.test(String(e))
              ? 'Camera is blocked. Allow the camera for this site in the browser settings, or take a photo of the barcode instead.'
              : 'The camera could not start. Take a photo of the barcode instead.',
        )
      }
    })()
    return () => {
      stop = true
      cleanup()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const fromPhoto = async (file) => {
    if (!file) return
    setBusy(true)
    setErr('')
    const url = URL.createObjectURL(file)
    try {
      const reader = await zxingReader()
      const r = await reader.decodeFromImageUrl(url)
      onCode(String(r.getText()).trim())
    } catch {
      setErr('No barcode found in that photo. Hold the phone closer, keep it flat and sharp, and try again.')
    } finally {
      URL.revokeObjectURL(url)
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Scan barcode"
      onClose={onClose}
      footer={
        <label className="btn" style={{ cursor: 'pointer' }}>
          <Camera size={16} />
          {busy ? 'Reading…' : 'Take a photo instead'}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(e) => {
              fromPhoto(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      }
    >
      <div style={{ position: 'relative', background: '#000', borderRadius: 12, overflow: 'hidden', minHeight: 200 }}>
        <video
          ref={vref}
          playsInline
          muted
          style={{ width: '100%', display: 'block', maxHeight: '50vh', objectFit: 'cover' }}
        />
        {!err && (
          <div
            style={{
              position: 'absolute',
              left: '10%',
              right: '10%',
              top: '50%',
              height: 2,
              background: 'rgba(255,117,24,.9)',
            }}
          />
        )}
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>
        Point the camera at the barcode and hold steady. It fills in by itself.
      </div>
      {err && (
        <div className="why" style={{ marginTop: 6 }}>
          {err}
        </div>
      )}
    </Modal>
  )
}

// opens the scanner anywhere; resolves with the code, or null when closed
export function askScan() {
  return new Promise((resolve) => {
    const div = document.createElement('div')
    document.body.appendChild(div)
    const root = createRoot(div)
    let over = false
    const close = (v) => {
      if (over) return
      over = true
      setTimeout(() => {
        root.unmount()
        div.remove()
      }, 0)
      resolve(v)
    }
    root.render(<ScanModal onCode={(c) => close(c)} onClose={() => close(null)} />)
  })
}

// Settings → Camera scanning: on by default. Off hides every camera button.
const cam = { on: true }

// a small camera button: onCode(text) gets the scanned code
export function ScanButton({ onCode, title = 'Scan with the camera', className = 'btn sm' }) {
  if (!cam.on) return null
  return (
    <button
      type="button"
      data-scan="1"
      className={className}
      title={title}
      aria-label={title}
      onClick={async () => {
        const c = await askScan()
        if (c) onCode(c)
      }}
    >
      <ScanLine size={16} />
    </button>
  )
}

// Every box that says "scan" in its hint (price check, add item to a transfer, labels…) gets a camera button next to it.
// The hint may already be in Malay when it is read here.
const SCAN_HINT = /scan|imbas/i
const ICON =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/></svg>'
function setNative(inp, v) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(inp, v)
  inp.dispatchEvent(new Event('input', { bubbles: true }))
}
let installed = false
function enhance() {
  if (!cam.on) {
    document.querySelectorAll('[data-scan-auto]').forEach((b) => b.remove())
    document.querySelectorAll('input[data-scan-done]').forEach((i) => delete i.dataset.scanDone)
    return
  }
  document.querySelectorAll('input').forEach((inp) => {
    if (inp.dataset.scanDone || ['password', 'hidden', 'file', 'checkbox', 'radio', 'number'].includes(inp.type)) return
    if (!SCAN_HINT.test((inp.placeholder || '') + ' ' + (inp.getAttribute('aria-label') || ''))) return
    inp.dataset.scanDone = '1'
    if (inp.parentElement?.querySelector('[data-scan]')) return
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'btn sm'
    b.dataset.scan = '1'
    b.dataset.scanAuto = '1'
    b.title = 'Scan with the camera'
    b.setAttribute('aria-label', 'Scan with the camera')
    b.innerHTML = ICON
    b.style.marginLeft = '6px'
    b.onclick = async () => {
      const c = await askScan()
      if (!c) return
      setNative(inp, c)
      inp.focus()
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
    }
    inp.insertAdjacentElement('afterend', b)
  })
}
export function setCameraScanning(on) {
  cam.on = on !== false
  if (installed) enhance()
}
export function installCameraEverywhere() {
  if (installed) return
  installed = true
  new MutationObserver(() => enhance()).observe(document.body, { childList: true, subtree: true })
  enhance()
}
// call once from each app with its data: follows Settings → Camera scanning
export function useCameraScanning(db) {
  const on = db ? db.settings.cameraScan !== false : true
  useEffect(() => {
    setCameraScanning(on)
    installCameraEverywhere()
  }, [on])
}
