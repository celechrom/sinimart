// Packs the OCR engine (Tesseract, Apache-2.0) + English model into one script
// file that both apps load on demand. Works offline and from file://.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const nm = (p) => new URL('../node_modules/' + p, import.meta.url)
const core = readFileSync(nm('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), 'utf8')
const worker = readFileSync(nm('tesseract.js/dist/worker.min.js'), 'utf8')
const lang = readFileSync(nm('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')).toString('base64')
const banner = '/* Sini Mart OCR engine. Includes Tesseract.js & tesseract.js-core (Apache License 2.0) and the Tesseract English model (Apache License 2.0). */\n'
const out = banner + 'window.__SM_OCR=' + JSON.stringify({ worker: core + '\n;\n' + worker, lang }).replace(/</g, '\\u003c') + ';'
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true })
writeFileSync(new URL('../dist/ocr-assets.js', import.meta.url), out)
console.log('ocr-assets.js', (out.length / 1e6).toFixed(1), 'MB')
