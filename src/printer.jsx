// Direct receipt printing (ESC/POS) and cash drawer.
// Transports: Sini Mart Android app (built-in Sunmi/iMin printers), WebUSB, Web Serial
// (USB/Bluetooth COM printers on PC), or the normal browser print dialog.
import { money, fmtDT, r2 } from './lib'
import { printReceipt as browserPrint, toast, printNode } from './ui'
import { summarizeShift, DENOMS } from './extras'
import { tr, getLang } from './i18n'
import { clip } from './valid'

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
  // CODE128 barcode with the text printed under it
  barcode(code) { const d = [0x7b, 0x42, ...[...String(code)].map((c) => c.charCodeAt(0) & 127)]; return this.raw(GS, 0x68, 80, GS, 0x77, 2, GS, 0x48, 2, GS, 0x6b, 73, d.length, ...d).raw(0x0a) }
  // monochrome raster image (GS v 0)
  image(bits, wBytes, h) { this.raw(GS, 0x76, 0x30, 0x00, wBytes & 255, wBytes >> 8, h & 255, h >> 8); for (const v of bits) this.b.push(v); return this }
  bytes() { return new Uint8Array(this.b) }
}

export function receiptBytes(r, db, width = printerCfg().width) {
  const s = db.settings
  const t = (k) => tr(k, s.receiptLang || getLang())
  const shop = db.stores?.find((x) => x.id === r.storeId)
  const m = (n) => money(n, s)
  const e = new Esc(width)
  if (r.training) e.align('center').bold(true).line('*** TRAINING ***').line('NOT A RECEIPT').bold(false)
  e.align('center').bold(true).big(true).line(s.storeName).big(false)
  if (shop && shop.name !== s.storeName) e.line(shop.name)
  e.bold(false)
  for (const l of String(shop?.address || s.address || '').split('\n').filter(Boolean)) e.line(l)
  if (shop?.phone || s.phone) e.line('Tel: ' + (shop?.phone || s.phone))
  const back = r.type === 'refund' || r.total < 0
  if (s.receiptHeader && !back) e.line(s.receiptHeader)
  e.align('left').hr()
  if (r.type === 'refund') { e.align('center').bold(true).line('*** ' + t('REFUND') + ' ***').bold(false); if (r.refundOfNo) e.line(t('Refund of receipt') + ' #' + r.refundOfNo); e.align('left') }
  if (r.exchange) e.align('center').bold(true).line('*** ' + t('EXCHANGE') + ' ***').bold(false).align('left')
  e.lr(t('Receipt') + ' #' + r.no, fmtDT(r.date))
  const emp = db.employees.find((x) => x.id === r.employeeId)
  const room = Math.max(8, (width >= 80 ? 48 : 32) - 12)
  e.line(t('Cashier') + ': ' + clip(emp?.name || '-', room))
  if (r.ticketName) e.line(t('Ticket') + ': ' + clip(r.ticketName, room))
  const cust = db.customers.find((c) => c.id === r.customerId)
  if (cust && s.receiptShowCustomer !== false) e.line(t('Customer') + ': ' + clip(cust.name, room))
  if (r.priceLevel) e.line(t('Price level') + ': ' + r.priceLevel)
  e.hr()
  for (const l of r.lines) {
    e.line((l.qty < 0 ? t('RETURN') + ': ' : '') + l.name)
    e.lr(`  ${l.qty} x ${Number(l.price).toFixed(2)}`, Number(l.gross).toFixed(2))
    if (l.promo) e.lr('  ' + l.promo, '')
    if (Math.abs(l.discountTotal) > 0.004 && l.qty > 0) e.lr('  ' + t('Discount'), '-' + Number(l.discountTotal).toFixed(2))
  }
  e.hr().lr(t('Subtotal'), m(r.subtotal))
  if (r.discountTotal) e.lr(t('Discounts'), '-' + m(r.discountTotal))
  for (const x of r.taxBreak || []) e.lr(`${x.name} ${x.rate}%`, m(x.amount))
  if (r.rounding) e.lr(t('Rounding'), m(r.rounding))
  e.bold(true).big(true).lr(t('TOTAL'), m(r.total)).big(false).bold(false).hr()
  for (const p of r.payments) e.lr(p.type + (p.voucherCode ? ' ' + p.voucherCode : ''), m(p.tendered > p.amount && r.change > 0 ? p.tendered : p.amount))
  if (r.change) e.lr(t('Change'), m(r.change))
  if (r.promos?.length) { const saved = r.promos.reduce((a, x) => a + x.amount, 0); e.align('center').line(`${t('You saved')} ${m(saved)}!`).align('left') }
  if (r.creditBalance != null) e.lr(r.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed'), m(Math.abs(r.creditBalance)))
  if (cust && (r.pointsEarned > 0 || r.pointsRedeemed > 0 || r.pointsReversed > 0 || r.pointsRestored > 0)) {
    e.hr()
    if (r.pointsRedeemed > 0) e.lr(t('Points redeemed'), String(r.pointsRedeemed))
    if (r.pointsEarned > 0) e.lr(t('Points earned'), String(r.pointsEarned))
    if (r.pointsReversed > 0) e.lr(t('Points taken back'), '-' + r.pointsReversed)
    if (r.pointsRestored > 0) e.lr(t('Points returned'), '+' + r.pointsRestored)
    e.lr(t('Points balance'), String(cust.points))
  }
  if (s.receiptFooter && !back) e.hr().align('center').line(s.receiptFooter)
  e.feed(4).cut()
  return e.bytes()
}
// Bill for an open ticket (before payment) — not a receipt
export function billBytes(db, { ticket, calc, storeId, user }, width = printerCfg().width) {
  const s = db.settings, m = (n) => money(n, s), shop = db.stores?.find((x) => x.id === storeId)
  const cust = db.customers.find((c) => c.id === ticket.customerId)
  const e = new Esc(width)
  e.align('center').bold(true).big(true).line(s.storeName).big(false)
  if (shop && shop.name !== s.storeName) e.line(shop.name)
  e.line('BILL / BIL').bold(false).line('Not a receipt / Bukan resit').align('left').hr()
  if (ticket.name) e.line('Ticket: ' + ticket.name)
  if (ticket.comment) e.line(ticket.comment)
  if (cust) e.line('Customer: ' + cust.name)
  e.lr(fmtDT(Date.now()), user?.name || '').hr()
  for (const l of calc.lines) { e.line((l.qty < 0 ? 'RETURN: ' : '') + l.name); e.lr(`  ${l.qty} x ${Number(l.price).toFixed(2)}`, Number(l.gross).toFixed(2)) }
  e.hr().lr('Subtotal', m(calc.subtotal))
  if (calc.discountTotal) e.lr('Discounts', '-' + m(calc.discountTotal))
  e.bold(true).big(true).lr('TOTAL', m(calc.total)).big(false).bold(false).feed(4).cut()
  return e.bytes()
}
export async function printBill(db, data) {
  if (mode() !== 'browser') { try { await sendBytes(billBytes(db, data, printerCfg().width)); return } catch (e) { toast('Printer: ' + (e.message || e) + ' — using normal print') } }
  const s = db.settings, m = (n) => money(n, s), { ticket, calc } = data
  const cust = db.customers.find((c) => c.id === ticket.customerId)
  printNode(<div data-notr="">
    <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>{s.storeName}</div>
    <div className="c" style={{ fontWeight: 700 }}>BILL / BIL — not a receipt</div><hr />
    {ticket.name && <div>Ticket: {ticket.name}</div>}{ticket.comment && <div>{ticket.comment}</div>}{cust && <div>Customer: {cust.name}</div>}
    <div className="r"><span>{fmtDT(Date.now())}</span><span>{data.user?.name}</span></div><hr />
    {calc.lines.map((l, i) => <div key={i}><div>{l.qty < 0 ? 'RETURN: ' : ''}{l.name}</div><div className="r"><span>&nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}</span><span>{Number(l.gross).toFixed(2)}</span></div></div>)}
    <hr /><div className="r"><span>Subtotal</span><span>{m(calc.subtotal)}</span></div>
    {calc.discountTotal > 0 && <div className="r"><span>Discounts</span><span>-{m(calc.discountTotal)}</span></div>}
    <div className="r" style={{ fontWeight: 700, fontSize: 14 }}><span>TOTAL</span><span>{m(calc.total)}</span></div>
  </div>)
}
export function shiftBytes(db, sh, width = printerCfg().width) {
  const s = db.settings, m = (n) => money(n, s), x = summarizeShift(db, sh)
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  const e = new Esc(width)
  e.align('center').bold(true).line(s.storeName).bold(false).line(db.stores?.find((st) => st.id === sh.storeId)?.name || '')
  e.bold(true).line(sh.closedAt ? 'SHIFT CLOSED (Z)' : 'SHIFT REPORT (X)').bold(false).align('left').hr()
  e.line('Opened ' + fmtDT(sh.openedAt) + ' ' + emp(sh.openedBy))
  if (sh.closedAt) e.line('Closed ' + fmtDT(sh.closedAt) + ' ' + emp(sh.closedBy))
  e.hr().lr('Starting cash', m(sh.startCash)).lr('Cash payments', m(x.cashSales)).lr('Cash refunds', (x.cashRefunds ? '-' : '') + m(x.cashRefunds)).lr('Paid in', m(x.payIn)).lr('Paid out', (x.payOut ? '-' : '') + m(x.payOut))
  e.bold(true).lr('Expected cash', m(x.expected)).bold(false)
  if (sh.closedAt) { e.lr('Counted cash', m(sh.actualCash)); { const df = r2(sh.actualCash - x.expected); e.bold(true).lr('Difference', (df > 0.004 ? '+' : '') + m(df)).bold(false) } }
  if (sh.counts) { e.hr(); for (const d of DENOMS) if (sh.counts[d]) e.lr(`RM${d >= 1 ? d : d.toFixed(2)} x ${sh.counts[d]}`, m(d * sh.counts[d])) }
  e.hr().lr('Gross sales', m(x.gross)).lr('Returns', '-' + m(x.returns)).lr('Discounts', '-' + m(x.disc)).bold(true).lr('Net sales', m(x.net)).bold(false).lr('Receipts', String(x.count))
  e.hr(); for (const [k, v] of Object.entries(x.byPay)) e.lr(k, m(v))
  if (sh.moves.length) { e.hr(); for (const mv of sh.moves) e.lr(`${mv.kind === 'in' ? 'In' : 'Out'} ${mv.note || ''}`.slice(0, width - 12), (mv.kind === 'in' ? '' : '-') + m(mv.amount)) }
  e.hr().align('center').line('Printed ' + fmtDT(Date.now())).feed(4).cut()
  return e.bytes()
}
export function voucherBytes(db, v, width = printerCfg().width) {
  const s = db.settings, m = (n) => money(n, s)
  const e = new Esc(width)
  e.align('center').bold(true).big(true).line(s.storeName).big(false).line('GIFT VOUCHER').line('BAUCAR HADIAH').bold(false).hr()
  e.bold(true).big(true).line(m(v.value)).big(false).bold(false)
  e.line('').barcode(v.code)
  if (v.expiry) e.line('Valid until / Sah sehingga ' + v.expiry)
  if (v.note) e.line(v.note)
  e.line('Use at any ' + s.storeName + ' shop').line('Not exchangeable for cash').hr().line(fmtDT(v.issuedAt)).feed(4).cut()
  return e.bytes()
}
export function drawerBytes() { return new Esc(32).drawer().bytes() }
export function testBytes(width) { return new Esc(width).align('center').bold(true).big(true).line('SINI MART').big(false).bold(false).line('Printer test OK').line(new Date().toLocaleString('en-GB')).line('-'.repeat(width)).feed(4).cut().bytes() }
export function rasterBytes(bits, wBytes, h, width) { return new Esc(width).align('center').image(bits, wBytes, h).feed(3).cut().bytes() }

// ---- transports ----
let usbDev = null, serialPort = null
async function sendUsb(bytes) {
  if (!navigator.usb) throw new Error("This browser can't do USB printing — use the Sini Mart Android app for the built-in printer")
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
  if (kind === 'usb') { if (!navigator.usb) throw new Error("This browser can't do USB printing. The iMin / Sunmi built-in printer is not a USB printer — it works through the Sini Mart Android app (SiniMart.apk). Open the app and leave Print with on Built-in printer."); usbDev = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }) }
  if (kind === 'serial') { if (!navigator.serial) throw new Error('Serial printing needs Chrome or Edge on a PC'); serialPort = await navigator.serial.requestPort() }
}
