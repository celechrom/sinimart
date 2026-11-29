// Direct receipt printing (ESC/POS) and cash drawer.
// Transports: Sini Mart Android app (built-in Sunmi/iMin printers), WebUSB, Web Serial
// (USB/Bluetooth COM printers on PC), or the normal browser print dialog.
import { money, fmtDT } from './lib'
import { printReceipt as browserPrint, toast } from './ui'

const KEY = 'sinimart-printer'
export function printerCfg() { try { return { mode: 'auto', width: 48, autoPrint: false, drawerOnCash: true, copies: 1, ...JSON.parse(localStorage.getItem(KEY) || '{}') } } catch { return { mode: 'auto', width: 48, autoPrint: false, drawerOnCash: true, copies: 1 } } }
export function savePrinterCfg(c) { try { localStorage.setItem(KEY, JSON.stringify(c)) } catch { /* */ } }
const native = () => window.SiniMartNative
export const isNativeApp = () => !!native()
function mode() { const c = printerCfg(); if (c.mode !== 'auto') return c.mode; return native() ? 'native' : 'browser' }
export const printerReady = () => mode() !== 'browser'

// ---- ESC/POS builder ----
const ESC = 0x1b, GS = 0x1d
class Esc {
  constructor(width) { this.b = [ESC, 0x40]; this.w = width }
  raw(...a) { this.b.push(...a); return this }
  text(t) { for (const ch of String(t).normalize('NFKD')) { const c = ch.charCodeAt(0); this.b.push(c < 128 ? c : 0x3f) } return this }
  line(t = '') { return this.text(t).raw(0x0a) }
  align(a) { return this.raw(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0) }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0) }
  big(on) { return this.raw(GS, 0x21, on ? 0x11 : 0x00) }
  lr(l, r) { l = String(l); r = String(r); const sp = Math.max(1, this.w - l.length - r.length); if (l.length + r.length >= this.w) return this.line(l).line(r.padStart(this.w)); return this.line(l + ' '.repeat(sp) + r) }
  hr() { return this.line('-'.repeat(this.w)) }
  feed(n = 3) { return this.raw(ESC, 0x64, n) }
  cut() { return this.raw(GS, 0x56, 0x42, 0x00) }
  drawer() { return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa) }
  // monochrome raster image (GS v 0)
  image(bits, wBytes, h) { this.raw(GS, 0x76, 0x30, 0x00, wBytes & 255, wBytes >> 8, h & 255, h >> 8); for (const v of bits) this.b.push(v); return this }
  bytes() { return new Uint8Array(this.b) }
}

export function receiptBytes(r, db, width = printerCfg().width) {
  const s = db.settings
  const shop = db.stores?.find((x) => x.id === r.storeId)
  const m = (n) => money(n, s)
  const e = new Esc(width)
  e.align('center').bold(true).big(true).line(s.storeName).big(false)
  if (shop && shop.name !== s.storeName) e.line(shop.name)
  e.bold(false)
  for (const l of String(shop?.address || s.address || '').split('\n').filter(Boolean)) e.line(l)
  if (shop?.phone || s.phone) e.line('Tel: ' + (shop?.phone || s.phone))
  if (s.receiptHeader) e.line(s.receiptHeader)
  e.align('left').hr()
  if (r.type === 'refund') e.align('center').bold(true).line('*** REFUND ***').bold(false).align('left')
  e.lr('Receipt #' + r.no, fmtDT(r.date))
  const emp = db.employees.find((x) => x.id === r.employeeId)
  e.line('Cashier: ' + (emp?.name || '-'))
  const cust = db.customers.find((c) => c.id === r.customerId)
  if (cust && s.receiptShowCustomer !== false) e.line('Customer: ' + cust.name)
  e.hr()
  for (const l of r.lines) {
    e.line(l.name)
    e.lr(`  ${l.qty} x ${Number(l.price).toFixed(2)}`, Number(l.gross).toFixed(2))
    if (l.promo) e.lr('  ' + l.promo, '')
    if (l.discountTotal > 0.004) e.lr('  Discount', '-' + Number(l.discountTotal).toFixed(2))
  }
  e.hr().lr('Subtotal', m(r.subtotal))
  if (r.discountTotal) e.lr('Discounts', '-' + m(r.discountTotal))
  for (const t of r.taxBreak || []) e.lr(`${t.name} ${t.rate}%`, m(t.amount))
  if (r.rounding) e.lr('Rounding', m(r.rounding))
  e.bold(true).big(true).lr('TOTAL', m(r.total)).big(false).bold(false).hr()
  for (const p of r.payments) e.lr(p.type, m(p.amount))
  if (r.change) e.lr('Change', m(r.change))
  if (r.promos?.length) { const saved = r.promos.reduce((a, x) => a + x.amount, 0); e.align('center').line(`You saved ${m(saved)} with promotions!`).align('left') }
  if (r.creditBalance != null) e.lr('Credit balance owed', m(r.creditBalance))
  if (s.receiptFooter) e.hr().align('center').line(s.receiptFooter)
  e.feed(4).cut()
  return e.bytes()
}
export function drawerBytes() { return new Esc(32).drawer().bytes() }
export function testBytes(width) { return new Esc(width).align('center').bold(true).big(true).line('SINI MART').big(false).bold(false).line('Printer test OK').line(new Date().toLocaleString('en-GB')).line('-'.repeat(width)).feed(4).cut().bytes() }
export function rasterBytes(bits, wBytes, h, width) { return new Esc(width).align('center').image(bits, wBytes, h).feed(3).cut().bytes() }

// ---- transports ----
let usbDev = null, serialPort = null
async function sendUsb(bytes) {
  if (!navigator.usb) throw new Error('This browser has no USB printing — use Chrome or Edge')
  if (!usbDev) { const devs = await navigator.usb.getDevices(); usbDev = devs[0] || await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }) }
  if (!usbDev.opened) await usbDev.open()
  if (usbDev.configuration === null) await usbDev.selectConfiguration(1)
  const intf = usbDev.configuration.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === 'out')) || usbDev.configuration.interfaces[0]
  try { await usbDev.claimInterface(intf.interfaceNumber) } catch { /* already */ }
  const ep = intf.alternate.endpoints.find((e) => e.direction === 'out')
  for (let i = 0; i < bytes.length; i += 4096) await usbDev.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096))
}
async function sendSerial(bytes) {
  if (!navigator.serial) throw new Error('This browser has no serial printing — use Chrome or Edge on a PC')
  if (!serialPort) { const ports = await navigator.serial.getPorts(); serialPort = ports[0] || await navigator.serial.requestPort() }
  if (!serialPort.writable) await serialPort.open({ baudRate: printerCfg().baud || 9600 })
  const w = serialPort.writable.getWriter(); await w.write(bytes); w.releaseLock()
}
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(s) }
export async function sendBytes(bytes) {
  const md = mode()
  if (md === 'native') { const ok = native()?.print(b64(bytes)); if (ok === false) throw new Error('Printer not ready'); return }
  if (md === 'usb') return sendUsb(bytes)
  if (md === 'serial') return sendSerial(bytes)
  throw new Error('No direct printer set up')
}
export async function printReceiptDirect(receipt, db) {
  if (mode() === 'browser') return browserPrint(receipt, db)
  try { const c = printerCfg(); for (let i = 0; i < (c.copies || 1); i++) await sendBytes(receiptBytes(receipt, db, c.width)) }
  catch (e) { toast('Printer: ' + (e.message || e) + ' — using normal print'); browserPrint(receipt, db) }
}
export async function openDrawer() {
  const md = mode()
  try {
    if (md === 'native') { native()?.openDrawer(); return true }
    if (md === 'usb' || md === 'serial') { await sendBytes(drawerBytes()); return true }
  } catch (e) { toast('Drawer: ' + (e.message || e)) }
  return false
}
export async function connectPrinter(kind) {
  if (kind === 'usb') { if (!navigator.usb) throw new Error('USB printing needs Chrome or Edge'); usbDev = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }) }
  if (kind === 'serial') { if (!navigator.serial) throw new Error('Serial printing needs Chrome or Edge on a PC'); serialPort = await navigator.serial.requestPort() }
}
