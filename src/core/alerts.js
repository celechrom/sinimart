// Owner alerts by Telegram and WhatsApp: low stock, big discounts, refunds, app errors, sync problems.
import { readJson, writeJson, savedNames, forget } from './device'
import { isoDay, money, startOfDay, addDays, fmtDate, r2 } from './format'
import { latestDb } from './live'
import { fetchT } from './net'
// (the low-stock alert is worded here, so it needs to know when an item is low)
import { lowLevel } from '../stock/stockRules'
import { storeName } from './shops'
import { availOf } from '../stock/onTickets'

// Owner alerts by Telegram and/or WhatsApp (CallMeBot)
// settings.telegram = { token, chatId, shift, lowStock, refunds, noSale, crash }  (the on/off switches live here)
// settings.whatsapp = { phone, apikey }
const TGQ = 'sinimart-tg-queue'
const tgOn = (s) => !!(s?.telegram?.token && s?.telegram?.chatId)
const waOn = (s) => !!(s?.whatsapp?.phone && s?.whatsapp?.apikey)
export function alertsOn(db, kind) {
  const s = db?.settings
  return !!((tgOn(s) || waOn(s)) && (kind === 'test' || s.telegram?.[kind] !== false))
}
export async function sendTelegram(token, chatId, text) {
  const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`
  const body = new URLSearchParams({
    chat_id: String(chatId),
    text: String(text).slice(0, 4000),
    disable_web_page_preview: 'true',
  })
  try {
    const r = await fetchT(url, { method: 'POST', body })
    const j = await r.json().catch(() => null)
    if (j && j.ok === false) throw new Error(j.description || 'Telegram refused the message')
    return true
  } catch (e) {
    if (
      e.name === 'TimedOut' ||
      /refused|chat not found|unauthorized|bot was blocked|Bad Request/i.test(e.message || '')
    )
      throw e
    // the browser may hide the answer; send anyway (fire and forget)
    await fetchT(url, { method: 'POST', body, mode: 'no-cors' })
    return true
  }
}
// CallMeBot (free, to your own number). The browser can't read its answer, so this is fire-and-forget.
export async function sendWhatsApp(phone, apikey, text) {
  const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(String(phone).replace(/[^+\d]/g, ''))}&apikey=${encodeURIComponent(apikey)}&text=${encodeURIComponent(String(text).slice(0, 1500))}`
  await fetchT(url, { mode: 'no-cors' })
  return true
}
async function sendOne(s, item) {
  const ch = typeof item === 'string' ? 'tg' : item.ch,
    msg = typeof item === 'string' ? item : item.msg
  if (ch === 'wa') {
    if (waOn(s)) await sendWhatsApp(s.whatsapp.phone, s.whatsapp.apikey, msg)
  } else if (tgOn(s)) await sendTelegram(s.telegram.token, s.telegram.chatId, msg)
}
const queue = () => readJson(TGQ, [])
const saveQueue = (q) => writeJson(TGQ, q.slice(-50))
let flushingAlerts = false
export async function flushAlerts(db) {
  const s = db?.settings
  if (flushingAlerts || (!tgOn(s) && !waOn(s))) return
  const q = queue()
  if (!q.length || navigator.onLine === false) return
  flushingAlerts = true
  try {
    for (const it of q) {
      try {
        await sendOne(s, it)
      } catch {
        continue
      } // stays queued for the next try
      // take out only what was sent: new alerts may have joined the queue meanwhile
      const now = queue(),
        sent = JSON.stringify(it),
        i = now.findIndex((x) => JSON.stringify(x) === sent)
      if (i >= 0) {
        now.splice(i, 1)
        saveQueue(now)
      }
    }
  } finally {
    flushingAlerts = false
  }
}
// the data store could not reach the cloud for a while: what happened, and what to do about it
export function stalledText(app, { pending, minutes, why, device, shop }) {
  const head = `☁️ ${app === 'pos' ? 'Till' : 'Back Office'} ${device}${shop ? ' at ' + shop : ''}: ${pending} change${pending > 1 ? 's' : ''} not saved to the cloud for ${minutes} minutes${why ? ` (${why})` : ''}. They are safe on the device.`
  // the device lost its cloud sign-in: only signing in again helps (Disconnect would throw the waiting changes away)
  if (/signed out/.test(why || ''))
    return `${head} Sign in again on that device with the owner's cloud password (the till shows SIGN IN AGAIN). Don't press Disconnect: it throws the waiting changes away.`
  return `${head} Open it and check the internet, then Settings → Cloud sync.`
}
export function tellSyncStalled(app, { db, pending, minutes, why, device, shopId }) {
  const shop = app === 'pos' ? db?.stores?.find((s) => s.id === shopId)?.name : null
  notify(db, 'sync', stalledText(app, { pending, minutes, why, device, shop }))
}
export function notify(db, kind, text) {
  if (!alertsOn(db, kind)) return
  const s = db.settings
  const msg = `🟠 ${s.storeName || 'Sini Mart'}\n${text}`
  const items = [...(tgOn(s) ? [{ ch: 'tg', msg }] : []), ...(waOn(s) ? [{ ch: 'wa', msg }] : [])]
  if (navigator.onLine === false) {
    saveQueue([...queue(), ...items])
    return
  }
  for (const it of items) sendOne(s, it).catch(() => saveQueue([...queue(), it]))
}
// retry waiting alerts when the internet returns, and every few minutes (a send can fail while "online")
if (typeof window !== 'undefined') {
  const retry = () => {
    try {
      const db = latestDb()
      if (db) flushAlerts(db)
    } catch {
      /* */
    }
  }
  window.addEventListener('online', retry)
  setInterval(retry, 5 * 60000)
}
// low stock: each item once a day per shop
export function lowStockAlert(db, itemIds, storeId) {
  if (!alertsOn(db, 'lowStock') || !itemIds.length) return
  const key = 'sinimart-low-sent-' + isoDay(Date.now())
  const sent = readJson(key, {})
  const rows = []
  for (const id of new Set(itemIds)) {
    const it = db.items.find((i) => i.id === id)
    if (!it?.trackStock) continue
    const q = availOf(db, it, storeId)
    if (q > lowLevel(it, storeId) || sent[id + storeId]) continue
    sent[id + storeId] = 1
    rows.push(`• ${it.name}: ${q <= 0 ? 'OUT OF STOCK' : q + ' left'}`)
  }
  if (!rows.length) return
  writeJson(key, sent)
  for (const k of savedNames()) if (/low-sent-/.test(k) && !k.endsWith(isoDay(Date.now()))) forget(k) // earlier days
  notify(db, 'lowStock', `📦 Low stock at ${storeName(db, storeId)}\n${rows.join('\n')}`)
}
export function daySummaryText(db, storeIds, day = Date.now()) {
  const s = db.settings,
    m = (n) => money(n, s)
  const a = startOfDay(day).getTime(),
    b = addDays(a, 1).getTime()
  const L = [`📊 Sales ${fmtDate(a)}`]
  let tot = 0,
    totN = 0
  for (const id of storeIds) {
    const rec = db.receipts.filter((r) => r.storeId === id && r.date >= a && r.date < b)
    const net = r2(rec.reduce((x, r) => x + r.subtotal - r.discountTotal, 0))
    const n = rec.filter((r) => r.type === 'sale').length
    tot += net
    totN += n
    L.push(`${storeName(db, id)}: ${m(net)} · ${n} receipts`)
  }
  if (storeIds.length > 1) L.push(`TOTAL: ${m(tot)} · ${totN} receipts`)
  return L.join('\n')
}
