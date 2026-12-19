// Direct receipt printing (ESC/POS) and cash drawer.
// Transports: Sini Mart Android app (built-in Sunmi/iMin printers), WebUSB, Web Serial
// (USB/Bluetooth COM printers on PC), or the normal browser print dialog.
import { paymentNotes } from '../sales/paymentNotes'
import mascotUrl from '../assets/mascot.png'
import { money, fmtDT, r2 } from '../core/format'
import { toast, printNode } from '../core/ui'
import { summarizeShift, DENOMS } from '../money/shiftSummary'
import { tr, getLang } from '../core/i18n'
import { clip } from '../core/valid'
import { tillName } from '../core/shifts'
import { readJson, writeJson } from '../core/device'
import { inApp, ask, tell } from '../core/native'
import { printReceipt as browserPrint } from '../sales/ReceiptPaper'
import { legalName, legalSsm } from '../core/shops'

const KEY = 'sinimart-printer'
export const printerCfg = () => ({
  mode: 'auto',
  width: 48,
  autoPrint: false,
  drawerOnCash: true,
  copies: 1,
  ...readJson(KEY, {}),
})
export const savePrinterCfg = (c) => writeJson(KEY, c)
export const isNativeApp = inApp
function mode() {
  const c = printerCfg()
  if (c.mode !== 'auto') return c.mode
  return inApp() ? 'native' : 'browser'
}
export const printerReady = () => mode() !== 'browser'

// ESC/POS builder
const ESC = 0x1b,
  GS = 0x1d
class Esc {
  constructor(width) {
    this.b = [ESC, 0x40]
    this.w = width
  }
  raw(...a) {
    this.b.push(...a)
    return this
  }
  text(t) {
    for (const ch of String(t).normalize('NFKD')) {
      const c = ch.charCodeAt(0)
      this.b.push(c < 128 ? c : 0x3f)
    }
    return this
  }
  line(t = '') {
    return this.text(t).raw(0x0a)
  }
  align(a) {
    return this.raw(ESC, 0x61, a === 'center' ? 1 : a === 'right' ? 2 : 0)
  }
  bold(on) {
    return this.raw(ESC, 0x45, on ? 1 : 0)
  }
  big(on) {
    return this.raw(GS, 0x21, on ? 0x11 : 0x00)
  }
  lr(l, r) {
    l = String(l)
    r = String(r)
    const sp = Math.max(1, this.w - l.length - r.length)
    if (l.length + r.length >= this.w) return this.line(l).line(r.padStart(this.w))
    return this.line(l + ' '.repeat(sp) + r)
  }
  hr() {
    return this.line('-'.repeat(this.w))
  }
  feed(n = 3) {
    return this.raw(ESC, 0x64, n)
  }
  cut() {
    return this.raw(GS, 0x56, 0x42, 0x00)
  }
  drawer() {
    return this.raw(ESC, 0x70, 0x00, 0x19, 0xfa)
  }
  // CODE128 barcode with the text printed under it
  barcode(code) {
    const d = [0x7b, 0x42, ...[...String(code)].map((c) => c.charCodeAt(0) & 127)]
    return this.raw(GS, 0x68, 80, GS, 0x77, 2, GS, 0x48, 2, GS, 0x6b, 73, d.length, ...d).raw(0x0a)
  }
  // monochrome raster image (GS v 0)
  image(bits, wBytes, h) {
    this.raw(GS, 0x76, 0x30, 0x00, wBytes & 255, wBytes >> 8, h & 255, h >> 8)
    for (const v of bits) this.b.push(v)
    return this
  }
  bytes() {
    return new Uint8Array(this.b)
  }
}

// The mascot at the top of the printed receipt, like on the screen: the picture turned into black dots once, when the app starts
let MASCOT = null
const mascotLoaded = (async () => {
  try {
    if (typeof Image === 'undefined' || typeof document === 'undefined') return
    const img = new Image()
    img.src = mascotUrl
    await new Promise((ok, no) => {
      img.onload = ok
      img.onerror = no
    })
    const W = 128,
      H = Math.round((W * img.naturalHeight) / img.naturalWidth),
      c = document.createElement('canvas')
    c.width = W
    c.height = H
    const g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, W, H)
    g.drawImage(img, 0, 0, W, H)
    const d = g.getImageData(0, 0, W, H).data,
      wBytes = W / 8,
      bits = new Uint8Array(wBytes * H)
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 2] < 235) bits[y * wBytes + (x >> 3)] |= 0x80 >> (x & 7)
    MASCOT = { bits, wBytes, h: H }
  } catch {
    /* no picture: the receipt prints without it */
  }
})()

export function receiptBytes(r, db, width = printerCfg().width) {
  const s = db.settings
  const t = (k) => tr(k, s.receiptLang || getLang())
  const shop = db.stores?.find((x) => x.id === r.storeId)
  const m = (n) => money(n, s)
  const e = new Esc(width)
  if (r.training) e.align('center').bold(true).line('*** TRAINING ***').line('NOT A RECEIPT').bold(false)
  e.align('center')
  if (MASCOT) e.image(MASCOT.bits, MASCOT.wBytes, MASCOT.h)
  e.bold(true).big(true).line(legalName(s)).big(false)
  e.bold(false)
    .line('SSM: ' + legalSsm(s))
    .bold(true)
    .line(s.storeName)
  if (shop && shop.name !== s.storeName) e.line(shop.name)
  e.bold(false)
  for (const l of String(shop?.address || s.address || '')
    .split('\n')
    .filter(Boolean))
    e.line(l)
  if (shop?.phone || s.phone) e.line('Tel: ' + (shop?.phone || s.phone))
  const back = r.type === 'refund' || r.total < 0
  if (s.receiptHeader && !back) e.line(s.receiptHeader)
  e.align('left').hr()
  if (r.type === 'refund') {
    e.align('center')
      .bold(true)
      .line('*** ' + t('REFUND') + ' ***')
      .bold(false)
    if (r.refundOfNo) e.line(t('Refund of receipt') + ' #' + r.refundOfNo)
    e.align('left')
  }
  if (r.type === 'ticket_payment')
    e.align('center')
      .bold(true)
      .line('*** ' + t('PAYMENT ON TICKET') + ' ***')
      .bold(false)
      .align('left')
  if (r.exchange)
    e.align('center')
      .bold(true)
      .line('*** ' + t('EXCHANGE') + ' ***')
      .bold(false)
      .align('left')
  e.lr(t('Receipt') + ' #' + r.no, fmtDT(r.date))
  const emp = db.employees.find((x) => x.id === r.employeeId)
  const room = Math.max(8, (width >= 80 ? 48 : 32) - 12)
  e.line(t('Cashier') + ': ' + clip(emp?.name || '-', room))
  if (r.ticketName) e.line(t('Ticket') + ': ' + clip(r.ticketName, room))
  const cust = db.customers.find((c) => c.id === r.customerId)
  if (cust && s.receiptShowCustomer !== false)
    e.line(t('Customer') + ': ' + clip(cust.name, room) + (cust.phone ? ` (${cust.phone})` : ''))
  if (r.priceLevel) e.line(t('Price level') + ': ' + r.priceLevel)
  e.hr()
  const partPay = r.type === 'ticket_payment'
  for (const l of partPay ? [] : r.lines) {
    e.line((l.qty < 0 ? t('RETURN') + ': ' : '') + l.name)
    e.lr(`  ${l.qty} x ${Number(l.price).toFixed(2)}`, Number(l.gross).toFixed(2))
    if (l.comment && s.receiptShowComments !== false) e.line('  * ' + l.comment)
    if (l.promo) e.lr('  ' + l.promo, '')
    if (Math.abs(l.discountTotal) > 0.004 && l.qty > 0)
      e.lr('  ' + t('Discount'), '-' + Number(l.discountTotal).toFixed(2))
  }
  if (partPay) e.hr().bold(true).big(true).lr(t('Paid'), m(r.paid)).big(false).bold(false).hr()
  else {
    e.hr().lr(t('Subtotal'), m(r.subtotal))
    if (r.discountTotal) e.lr(t('Discounts'), '-' + m(r.discountTotal))
    for (const x of r.taxBreak || []) e.lr(`${x.name} ${x.rate}%${x.inclusive ? ' (incl.)' : ''}`, m(x.amount))
    if (r.rounding) e.lr(t('Rounding'), m(r.rounding))
    e.bold(true).big(true).lr(t('TOTAL'), m(r.total)).big(false).bold(false).hr()
  }
  for (const p of r.payments)
    e.lr(
      p.type + (p.voucherCode ? ' ' + p.voucherCode : ''),
      m(p.tendered > p.amount && r.change > 0 ? p.tendered : p.amount),
    )
  for (const [k, v] of paymentNotes(r, t, m)) e.lr(k, v)
  if (r.change) e.lr(t('Change'), m(r.change))
  if (r.promos?.length) {
    const saved = r.promos.reduce((a, x) => a + x.amount, 0)
    e.align('center')
      .line(`${t('You saved')} ${m(saved)}!`)
      .align('left')
  }
  if (r.creditBalance != null)
    e.lr(r.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed'), m(Math.abs(r.creditBalance)))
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
  const s = db.settings,
    m = (n) => money(n, s),
    shop = db.stores?.find((x) => x.id === storeId)
  const cust = db.customers.find((c) => c.id === ticket.customerId)
  const e = new Esc(width)
  e.align('center').bold(true).big(true).line(s.storeName).big(false)
  if (shop && shop.name !== s.storeName) e.line(shop.name)
  e.line('BILL / BIL').bold(false).line('Not a receipt / Bukan resit').align('left').hr()
  if (ticket.name) e.line('Ticket: ' + ticket.name)
  if (ticket.comment) e.line(ticket.comment)
  if (cust) e.line('Customer: ' + cust.name)
  e.lr(fmtDT(Date.now()), user?.name || '').hr()
  for (const l of calc.lines) {
    e.line((l.qty < 0 ? 'RETURN: ' : '') + l.name)
    e.lr(`  ${l.qty} x ${Number(l.price).toFixed(2)}`, Number(l.gross).toFixed(2))
  }
  e.hr().lr('Subtotal', m(calc.subtotal))
  if (calc.discountTotal) e.lr('Discounts', '-' + m(calc.discountTotal))
  e.bold(true).big(true).lr('TOTAL', m(calc.total)).big(false).bold(false).feed(4).cut()
  return e.bytes()
}
export async function printBill(db, data) {
  if (mode() !== 'browser') {
    try {
      await sendBytes(billBytes(db, data, printerCfg().width))
      return
    } catch (e) {
      toast('Printer: ' + (e.message || e) + ' — using normal print')
    }
  }
  const s = db.settings,
    m = (n) => money(n, s),
    { ticket, calc } = data
  const cust = db.customers.find((c) => c.id === ticket.customerId)
  printNode(
    <div data-notr="">
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>
        {s.storeName}
      </div>
      <div className="c" style={{ fontWeight: 700 }}>
        BILL / BIL — not a receipt
      </div>
      <hr />
      {ticket.name && <div>Ticket: {ticket.name}</div>}
      {ticket.comment && <div>{ticket.comment}</div>}
      {cust && <div>Customer: {cust.name}</div>}
      <div className="r">
        <span>{fmtDT(Date.now())}</span>
        <span>{data.user?.name}</span>
      </div>
      <hr />
      {calc.lines.map((l, i) => (
        <div key={i}>
          <div>
            {l.qty < 0 ? 'RETURN: ' : ''}
            {l.name}
          </div>
          <div className="r">
            <span>
              &nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}
            </span>
            <span>{Number(l.gross).toFixed(2)}</span>
          </div>
        </div>
      ))}
      <hr />
      <div className="r">
        <span>Subtotal</span>
        <span>{m(calc.subtotal)}</span>
      </div>
      {calc.discountTotal > 0 && (
        <div className="r">
          <span>Discounts</span>
          <span>-{m(calc.discountTotal)}</span>
        </div>
      )}
      <div className="r" style={{ fontWeight: 700, fontSize: 14 }}>
        <span>TOTAL</span>
        <span>{m(calc.total)}</span>
      </div>
    </div>,
  )
}
export function shiftBytes(db, sh, width = printerCfg().width) {
  const s = db.settings,
    m = (n) => money(n, s),
    x = summarizeShift(db, sh)
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  const e = new Esc(width)
  e.align('center')
    .bold(true)
    .line(s.storeName)
    .bold(false)
    .line(db.stores?.find((st) => st.id === sh.storeId)?.name || '')
  if (sh.deviceId) e.line(tillName(db, sh.deviceId))
  e.bold(true)
    .line(sh.closedAt ? 'SHIFT CLOSED (Z)' : 'SHIFT REPORT (X)')
    .bold(false)
    .align('left')
    .hr()
  e.line('Opened ' + fmtDT(sh.openedAt) + ' ' + emp(sh.openedBy))
  if (sh.closedAt) e.line('Closed ' + fmtDT(sh.closedAt) + ' ' + emp(sh.closedBy))
  e.hr()
    .lr('Starting cash', m(sh.startCash))
    .lr('Cash payments', m(x.cashSales))
    .lr('Cash refunds', (x.cashRefunds ? '-' : '') + m(x.cashRefunds))
    .lr('Paid in', m(x.payIn))
    .lr('Paid out', (x.payOut ? '-' : '') + m(x.payOut))
  e.bold(true).lr('Expected cash', m(x.expected)).bold(false)
  if (sh.closedAt) {
    e.lr('Counted cash', m(sh.actualCash))
    {
      const df = r2(sh.actualCash - x.expected)
      e.bold(true)
        .lr('Difference', (df > 0.004 ? '+' : '') + m(df))
        .bold(false)
    }
  }
  if (sh.counts) {
    e.hr()
    for (const d of DENOMS)
      if (sh.counts[d]) e.lr(`RM${d >= 1 ? d : d.toFixed(2)} x ${sh.counts[d]}`, m(d * sh.counts[d]))
  }
  e.hr()
    .lr('Gross sales', m(x.gross))
    .lr('Returns', '-' + m(x.returns))
    .lr('Discounts', '-' + m(x.disc))
    .bold(true)
    .lr('Net sales', m(x.net))
    .bold(false)
    .lr('Receipts', String(x.count))
  e.hr()
  for (const [k, v] of Object.entries(x.byPay)) e.lr(k, m(v))
  if (sh.moves.length) {
    e.hr()
    for (const mv of sh.moves)
      e.lr(
        `${mv.kind === 'in' ? 'In' : 'Out'} ${mv.note || ''}`.slice(0, width - 12),
        (mv.kind === 'in' ? '' : '-') + m(mv.amount),
      )
  }
  e.hr()
    .align('center')
    .line('Printed ' + fmtDT(Date.now()))
    .feed(4)
    .cut()
  return e.bytes()
}
export function voucherBytes(db, v, width = printerCfg().width) {
  const s = db.settings,
    m = (n) => money(n, s)
  const e = new Esc(width)
  e.align('center')
    .bold(true)
    .big(true)
    .line(s.storeName)
    .big(false)
    .line('GIFT VOUCHER')
    .line('BAUCAR HADIAH')
    .bold(false)
    .hr()
  e.bold(true).big(true).line(m(v.value)).big(false).bold(false)
  e.line('').barcode(v.code)
  if (v.expiry) e.line('Valid until / Sah sehingga ' + v.expiry)
  if (v.note) e.line(v.note)
  e.line('Use at any ' + s.storeName + ' shop')
    .line('Not exchangeable for cash')
    .hr()
    .line(fmtDT(v.issuedAt))
    .feed(4)
    .cut()
  return e.bytes()
}
export function drawerBytes() {
  return new Esc(32).drawer().bytes()
}
export function testBytes(width) {
  return new Esc(width)
    .align('center')
    .bold(true)
    .big(true)
    .line('SINI MART')
    .big(false)
    .bold(false)
    .line('Printer test OK')
    .line(new Date().toLocaleString('en-GB'))
    .line('-'.repeat(width))
    .feed(4)
    .cut()
    .bytes()
}
export function rasterBytes(bits, wBytes, h, width) {
  return new Esc(width).align('center').image(bits, wBytes, h).feed(3).cut().bytes()
}

// Transports
let usbDev = null,
  serialPort = null
async function sendUsb(bytes) {
  if (!navigator.usb)
    throw new Error("This browser can't do USB printing — use the Sini Mart Android app for the USB printer")
  if (!usbDev) {
    const devs = await navigator.usb.getDevices()
    usbDev = devs[0] || (await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }))
  }
  if (!usbDev.opened) await usbDev.open()
  if (usbDev.configuration === null) await usbDev.selectConfiguration(1)
  const intf =
    usbDev.configuration.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === 'out')) ||
    usbDev.configuration.interfaces[0]
  try {
    await usbDev.claimInterface(intf.interfaceNumber)
  } catch {
    /* already */
  }
  const ep = intf.alternate.endpoints.find((e) => e.direction === 'out')
  for (let i = 0; i < bytes.length; i += 4096) await usbDev.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096))
}
async function sendSerial(bytes) {
  if (!navigator.serial) throw new Error('This browser has no serial printing — use Chrome or Edge on a PC')
  if (!serialPort) {
    const ports = await navigator.serial.getPorts()
    serialPort = ports[0] || (await navigator.serial.requestPort())
  }
  if (!serialPort.writable) await serialPort.open({ baudRate: printerCfg().baud || 9600 })
  const w = serialPort.writable.getWriter()
  await w.write(bytes)
  w.releaseLock()
}
const b64 = (bytes) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(s)
}
export async function sendBytes(bytes) {
  const md = mode()
  if (md === 'native') {
    if ((await ask('print', b64(bytes))) === 'false') throw new Error('Printer not ready')
    return
  }
  if (md === 'usb') return sendUsb(bytes)
  if (md === 'serial') return sendSerial(bytes)
  throw new Error('No direct printer set up')
}
export async function printReceiptDirect(receipt, db) {
  if (mode() === 'browser') return browserPrint(receipt, db)
  await mascotLoaded
  try {
    const c = printerCfg()
    for (let i = 0; i < (c.copies || 1); i++) await sendBytes(receiptBytes(receipt, db, c.width))
  } catch (e) {
    toast('Printer: ' + (e.message || e) + ' — using normal print')
    browserPrint(receipt, db)
  }
}
export async function openDrawer() {
  const md = mode()
  try {
    if (md === 'native') {
      await ask('openDrawer')
      return true
    }
    if (md === 'usb' || md === 'serial') {
      await sendBytes(drawerBytes())
      return true
    }
  } catch (e) {
    toast('Drawer: ' + (e.message || e))
  }
  return false
}
export async function connectPrinter(kind) {
  if (kind === 'usb') {
    if (!navigator.usb)
      throw new Error(
        "This browser can't do USB printing. On the iMin, use the Sini Mart Android app (SiniMart.apk): it prints to the USB printer by itself — allow USB access when Android asks.",
      )
    usbDev = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] })
  }
  if (kind === 'serial') {
    if (!navigator.serial) throw new Error('Serial printing needs Chrome or Edge on a PC')
    serialPort = await navigator.serial.requestPort()
  }
}

// Label printer (price tags): its own printer, separate from the receipt printer
// modes: browser (print dialog) · app (Bluetooth printer paired with the Android phone/till) · serial (PC, USB or Bluetooth COM) · usb (PC)
// languages: tspl (Xprinter, TSC, Gprinter …) or escpos (Phomemo, many 58 mm thermal printers)
const LKEY = 'sinimart-label-printer'
export const labelCfg = () => ({
  mode: 'browser',
  lang: 'tspl',
  dpi: 203,
  gap: 2,
  density: 8,
  address: '',
  name: '',
  baud: 9600,
  formFeed: true,
  ...readJson(LKEY, {}),
})
export const saveLabelCfg = (c) => writeJson(LKEY, c)
export const labelPrinterOn = () => {
  const c = labelCfg()
  return c.mode !== 'browser' && (c.mode !== 'app' || !!c.address) && (c.mode !== 'receipt' || printerReady())
}
// paired Bluetooth printers on this Android device (Sini Mart app only)
export async function scanBle() {
  try {
    return JSON.parse((await ask('bleScan')) || '[]')
  } catch {
    return []
  }
}
// what the app wrote while reaching the label printer (shown under Details)
export async function labelLog() {
  try {
    return await ask('labelLog')
  } catch {
    return ''
  }
}
export async function probeLabelPrinter(address) {
  try {
    return await ask('labelProbe', address)
  } catch (e) {
    return String(e.message || e)
  }
}
// printers already paired with this device: a quick list, answered at once
export function pairedPrinters() {
  try {
    return JSON.parse(tell('btDevices') || '[]')
  } catch {
    return []
  }
}
let lUsb = null,
  lSerial = null
export async function connectLabelPrinter() {
  const c = labelCfg()
  if (c.mode === 'usb') {
    if (!navigator.usb) throw new Error("This browser can't do USB printing")
    lUsb = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] })
  } else if (c.mode === 'serial') {
    if (!navigator.serial) throw new Error('Serial printing needs Chrome or Edge on a PC')
    lSerial = await navigator.serial.requestPort()
  }
}
async function labelSend(bytes) {
  const c = labelCfg()
  if (c.mode === 'receipt') return sendBytes(bytes)
  if (c.mode === 'app') {
    if ((await ask('printTo', c.address, b64(bytes))) === 'false')
      throw new Error(
        'Label printer not reachable. Check it is on and paired, and close the Clabel app first (the printer takes only one Bluetooth connection at a time).',
      )
    return
  }
  if (c.mode === 'usb') {
    if (!navigator.usb) throw new Error("This browser can't do USB printing")
    if (!lUsb) {
      const devs = await navigator.usb.getDevices()
      lUsb = devs[0] || (await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] }))
    }
    if (!lUsb.opened) await lUsb.open()
    if (lUsb.configuration === null) await lUsb.selectConfiguration(1)
    const intf =
      lUsb.configuration.interfaces.find((i) => i.alternate.endpoints.some((e) => e.direction === 'out')) ||
      lUsb.configuration.interfaces[0]
    try {
      await lUsb.claimInterface(intf.interfaceNumber)
    } catch {
      /* already */
    }
    const ep = intf.alternate.endpoints.find((e) => e.direction === 'out')
    for (let i = 0; i < bytes.length; i += 4096) await lUsb.transferOut(ep.endpointNumber, bytes.slice(i, i + 4096))
    return
  }
  if (c.mode === 'serial') {
    if (!navigator.serial) throw new Error('Serial printing needs Chrome or Edge on a PC')
    if (!lSerial) {
      const ports = await navigator.serial.getPorts()
      lSerial = ports[0] || (await navigator.serial.requestPort())
    }
    if (!lSerial.writable) await lSerial.open({ baudRate: c.baud || 9600 })
    const w = lSerial.writable.getWriter()
    await w.write(bytes)
    w.releaseLock()
    return
  }
  throw new Error('No label printer set up')
}
// one label (1-bit image from Labels.jsx: bits, wBytes, h; size in mm) as printer commands
export function labelBytes(bits, wBytes, h, wMm, hMm, c = labelCfg()) {
  if (c.lang === 'escpos') {
    const e = new Esc(wBytes * 8).image(bits, wBytes, h)
    return new Uint8Array([...new Esc(wBytes * 8).bytes(), ...e.b.slice(2), ...(c.formFeed ? [0x0c] : [0x1b, 0x64, 2])])
  }
  const head = new TextEncoder().encode(
    `SIZE ${wMm} mm,${hMm} mm\r\nGAP ${c.gap} mm,0 mm\r\nDIRECTION 1\r\nDENSITY ${c.density}\r\nCLS\r\nBITMAP 0,0,${wBytes},${h},0,`,
  )
  const tail = new TextEncoder().encode('\r\nPRINT 1,1\r\n')
  const body = new Uint8Array(bits.length)
  for (let i = 0; i < bits.length; i++) body[i] = ~bits[i] & 255 // TSPL: 0 = black dot
  const out = new Uint8Array(head.length + body.length + tail.length)
  out.set(head, 0)
  out.set(body, head.length)
  out.set(tail, head.length + body.length)
  return out
}
export async function sendLabel(bits, wBytes, h, wMm, hMm) {
  await labelSend(labelBytes(bits, wBytes, h, wMm, hMm))
}
export async function testLabel() {
  const k = labelCfg().dpi / 203,
    W = Math.ceil((400 * k) / 8) * 8,
    H = Math.round(240 * k),
    c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, W, H)
  g.scale(k, k)
  g.fillStyle = '#000'
  g.font = '900 56px Arial'
  g.fillText('SINI MART', 14, 80)
  g.font = '700 28px Arial'
  g.fillText('Label printer test OK', 14, 130)
  g.fillRect(0, 0, 400, 6)
  g.fillRect(0, 240 - 6, 400, 6)
  for (let i = 0; i < 400; i += 8) g.fillRect(i, 150, 1, 30)
  const d = g.getImageData(0, 0, W, H).data,
    wBytes = W / 8,
    bits = new Uint8Array(wBytes * H)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (d[(y * W + x) * 4] < 128) bits[y * wBytes + (x >> 3)] |= 0x80 >> (x & 7)
  await sendLabel(bits, wBytes, H, 50, 30)
}
