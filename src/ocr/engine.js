// Offline OCR engine: bundled Tesseract running in a Web Worker.
import { createWorker } from 'tesseract.js'

let assetsPromise = null
function loadAssets() {
  if (window.__SM_OCR) return Promise.resolve(window.__SM_OCR)
  if (!assetsPromise) {
    assetsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = './ocr-assets.js'
      s.onload = () => (window.__SM_OCR ? resolve(window.__SM_OCR) : reject(new Error('OCR engine file is invalid')))
      s.onerror = () => { assetsPromise = null; reject(new Error('OCR engine file (ocr-assets.js) not found next to the app')) }
      document.head.appendChild(s)
    })
  }
  return assetsPromise
}

let workerPromise = null
let progressCb = null
export function getWorker(onProgress) {
  progressCb = onProgress
  if (!workerPromise) {
    workerPromise = (async () => {
      progressCb?.({ status: 'Loading OCR engine', progress: 0.05 })
      const a = await loadAssets()
      // The worker gets the English model from an in-memory fetch shim, so it never
      // touches the network (works offline / file:// / sandboxed pages).
      const shim = 'self.__SM_LANG=' + JSON.stringify(a.lang) + ';(function(){var f=self.fetch;self.fetch=function(u,o){if(String(u).indexOf("sm-local/eng.traineddata")>=0){var b=atob(self.__SM_LANG),d=new Uint8Array(b.length);for(var i=0;i<b.length;i++)d[i]=b.charCodeAt(i);return Promise.resolve(new Response(d,{status:200}))}return f.apply(self,arguments)}})();\n'
      const url = URL.createObjectURL(new Blob([shim, a.worker], { type: 'application/javascript' }))
      const w = await createWorker('eng', 1, {
        workerPath: url, workerBlobURL: false, corePath: 'bundled.js', langPath: 'https://sm-local', cacheMethod: 'none', gzip: true,
        logger: (m) => progressCb?.({ status: m.status, progress: m.progress }),
      })
      await w.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' })
      return w
    })().catch((e) => { workerPromise = null; throw e })
  }
  return workerPromise
}

// Load a photo, fix orientation, scale and boost contrast for OCR.
export async function preprocess(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const long = Math.max(bmp.width, bmp.height)
  let scale = Math.min(1, 2400 / long)
  if (bmp.width * scale < 1400) scale = 1400 / bmp.width
  const W = Math.round(bmp.width * scale), H = Math.round(bmp.height * scale)
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bmp, 0, 0, W, H)
  // preview for the review screen (colour, smaller)
  const pv = document.createElement('canvas'); const ps = Math.min(1, 1100 / W)
  pv.width = Math.round(W * ps); pv.height = Math.round(H * ps)
  pv.getContext('2d').drawImage(c, 0, 0, pv.width, pv.height)
  const preview = pv.toDataURL('image/jpeg', 0.72)
  // small copy kept with a pending receiving so a manager can review it later
  const th = document.createElement('canvas'); const ts = Math.min(1, 760 / W)
  th.width = Math.round(W * ts); th.height = Math.round(H * ts)
  th.getContext('2d').drawImage(c, 0, 0, th.width, th.height)
  const thumb = th.toDataURL('image/jpeg', 0.55)
  // greyscale + contrast stretch (2nd–98th percentile)
  const img = ctx.getImageData(0, 0, W, H); const d = img.data
  const hist = new Uint32Array(256)
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0; d[i] = g; hist[g]++ }
  const n = W * H; let acc = 0, lo = 0, hi = 255
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.02) { lo = v; break } }
  acc = 0
  for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.02) { hi = v; break } }
  const span = Math.max(1, hi - lo)
  for (let i = 0; i < d.length; i += 4) { const g = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span)); d[i] = d[i + 1] = d[i + 2] = g }
  ctx.putImageData(img, 0, 0)
  return { canvas: c, preview, thumb, width: W, height: H }
}

// OCR one page → lines with text, confidence and bounding box (0–1 relative).
export async function ocrPage(file, onProgress) {
  const page = await preprocess(file)
  const w = await getWorker(onProgress)
  const { data } = await w.recognize(page.canvas, {}, { blocks: true, text: true })
  let lines = []
  if (data.blocks?.length) {
    for (const b of data.blocks) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      const t = (l.text || '').replace(/\s+\n?$/, '').trim()
      if (t) lines.push({ text: t, conf: l.confidence, bbox: { x: l.bbox.x0 / page.width, y: l.bbox.y0 / page.height, w: (l.bbox.x1 - l.bbox.x0) / page.width, h: (l.bbox.y1 - l.bbox.y0) / page.height } })
    }
  } else lines = (data.text || '').split('\n').map((t) => t.trim()).filter(Boolean).map((text) => ({ text, conf: data.confidence, bbox: null }))
  return { lines, preview: page.preview, thumb: page.thumb, text: data.text || lines.map((l) => l.text).join('\n') }
}
