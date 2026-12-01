// Phone camera barcode scanner: uses the browser's own BarcodeDetector when it has one (Chrome / Android),
// otherwise the ZXing reader (iPhone Safari). Loaded only when the camera button is pressed.
import { useEffect, useRef, useState } from 'react'
import { ScanLine, Camera } from 'lucide-react'
import { Modal } from './ui'

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code']

async function zxingReader() {
  const [{ BrowserMultiFormatReader }, { DecodeHintType, BarcodeFormat }] = await Promise.all([import('@zxing/browser'), import('@zxing/library')])
  const hints = new Map()
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E, BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.ITF, BarcodeFormat.QR_CODE])
  hints.set(DecodeHintType.TRY_HARDER, true)
  return new BrowserMultiFormatReader(hints)
}

function ScanModal({ onCode, onClose }) {
  const vref = useRef(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let stop = false, stream = null, controls = null, timer = null
    const cleanup = () => { clearInterval(timer); try { controls?.stop() } catch { /* */ } try { stream?.getTracks().forEach((t) => t.stop()) } catch { /* */ } }
    const done = (code) => { if (stop || !code) return; stop = true; cleanup(); try { navigator.vibrate?.(60) } catch { /* */ } onCode(String(code).trim()) }
    ;(async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('nocam')
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
        if (stop) return cleanup()
        const v = vref.current
        if ('BarcodeDetector' in window) {
          v.srcObject = stream; await v.play()
          let det
          try { det = new window.BarcodeDetector({ formats: FORMATS }) } catch { det = new window.BarcodeDetector() }
          timer = setInterval(async () => { try { const r = await det.detect(v); if (r[0]?.rawValue) done(r[0].rawValue) } catch { /* next frame */ } }, 200)
        } else {
          const reader = await zxingReader()
          if (stop) return cleanup()
          controls = await reader.decodeFromStream(stream, v, (res) => { if (res) done(res.getText()) })
        }
      } catch (e) {
        setErr(/nocam/.test(String(e?.message)) ? 'This browser cannot open the camera here. Take a photo of the barcode instead.' : /denied|NotAllowed|Permission/i.test(String(e)) ? 'Camera is blocked. Allow the camera for this site in the browser settings, or take a photo of the barcode instead.' : 'The camera could not start. Take a photo of the barcode instead.')
      }
    })()
    return () => { stop = true; cleanup() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const fromPhoto = async (file) => {
    if (!file) return
    setBusy(true); setErr('')
    const url = URL.createObjectURL(file)
    try { const reader = await zxingReader(); const r = await reader.decodeFromImageUrl(url); onCode(String(r.getText()).trim()) }
    catch { setErr('No barcode found in that photo. Hold the phone closer, keep it flat and sharp, and try again.') }
    finally { URL.revokeObjectURL(url); setBusy(false) }
  }
  return (
    <Modal title="Scan barcode" onClose={onClose} footer={<label className="btn" style={{ cursor: 'pointer' }}><Camera size={16} />{busy ? 'Reading…' : 'Take a photo instead'}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { fromPhoto(e.target.files?.[0]); e.target.value = '' }} /></label>}>
      <div style={{ position: 'relative', background: '#000', borderRadius: 12, overflow: 'hidden', minHeight: 200 }}>
        <video ref={vref} playsInline muted style={{ width: '100%', display: 'block', maxHeight: '50vh', objectFit: 'cover' }} />
        {!err && <div style={{ position: 'absolute', left: '10%', right: '10%', top: '50%', height: 2, background: 'rgba(255,117,24,.9)' }} />}
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>Point the camera at the barcode and hold steady. It fills in by itself.</div>
      {err && <div className="why" style={{ marginTop: 6 }}>{err}</div>}
    </Modal>
  )
}

// a small camera button: onCode(text) gets the scanned code
export function ScanButton({ onCode, title = 'Scan with the camera', className = 'btn sm' }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" className={className} title={title} aria-label={title} onClick={() => setOpen(true)}><ScanLine size={16} /></button>
    {open && <ScanModal onClose={() => setOpen(false)} onCode={(c) => { setOpen(false); onCode(c) }} />}
  </>
}
