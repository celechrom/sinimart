// Cloud sync (Supabase)
// Local-first: every device keeps working offline on its own copy. Changes are
// queued in an outbox and pushed as documents; other devices receive them in real
// time. Stock is never synced as a number — it is the sum of the stock history
// (stockMoves), totalled by the database, so shops selling at the same time can't
// overwrite each other.
// (rows from other devices are laid on this device's data by the rules of what they are: stock follows its
// moves, and part payments on a saved ticket only ever add up)
import { unionPayments } from '../sales/ticketPayments'
import { createClient } from '@supabase/supabase-js'
import { isDraft, original } from 'immer'
import { migrate, seedDb } from './data'
import { r2, uid } from './format'
import { fetchT, cloudLimit } from './net'
import { readText, writeText, readJson, writeJson, forget } from './device'
import { readOutbox, writeOutbox } from './persist'
import { ALL } from './shops'
import { addStock } from '../stock/levels'

export const DEFAULT_URL = 'https://pspmhzseebgskmmxdvkh.supabase.co'
export const DEFAULT_KEY = 'sb_publishable_wDts5Dor3ya0Mv0s1aN38A_A9Rfnf_g'

export const ARRAY_COLLS = [
  'stores',
  'items',
  'categories',
  'discounts',
  'taxes',
  'customers',
  'employees',
  'roles',
  'suppliers',
  'promotions',
  'purchaseOrders',
  'transfers',
  'receivings',
  'openTickets',
  'shifts',
  'timecards',
  'receipts',
  'stockMoves',
  'creditTx',
  'batches',
  'auditLog',
  'priceHistory',
  'tagQueue',
  'priceAlerts',
  'vouchers',
  'voucherTx',
  'devices',
  'salePages',
  'expenses',
  'documents',
  'ticketHistory',
  'activityLog',
  'damaged',
]
export const META = ['settings', 'counters']
// history collections: only recent rows are kept on each device (all stay in the cloud)
const HEAVY = {
  receipts: 'date',
  stockMoves: 'date',
  timecards: 'in',
  shifts: 'openedAt',
  receivings: 'createdAt',
  transfers: 'createdAt',
  auditLog: 'at',
  priceHistory: 'at',
  batches: 'receivedAt',
  ticketHistory: 'at',
  activityLog: 'at',
}
const LOCAL_ONLY_SETTINGS = ['nextReceiptNo']

// Config (per device)
const CFG = 'sinimart-cloud'
// "stuck": changes waiting and none accepted for this long. SINCE / TOLD are kept so a restart doesn't hide it.
export const STALL_MS = 30 * 60000
const TELL_AGAIN_MS = 6 * 3600000
// rows from other devices are gathered this long before they are applied together
export const LIVE_WAIT_MS = 250
const SINCE = 'sinimart-outbox-since',
  TOLD = 'sinimart-outbox-told'
const readTime = (k) => Number(readText(k)) || 0
const writeTime = (k, v) => writeText(k, v || null)
// the database itself says a record is badly formed (data or constraint error): sending it again won't help
const refusedByDatabase = (error) => /^(22|23)/.test(String(error?.code || ''))
export const loadCfg = () => readJson(CFG)
export const saveCfg = (c) => writeJson(CFG, c || null)
// The Damaged list (returns kept apart from the shelf) was not sent to the cloud before Dec 2026, so each device
// held only its own. What a device already has goes up once; from then on the list syncs like every other.
// Returns how many records were queued.
export function sendOldLists(engine, db) {
  if (loadCfg()?.damagedSent) return 0
  const ch = (db?.damaged || []).filter((x) => x?.id).map((x) => ({ coll: 'damaged', id: x.id, data: x }))
  engine.enqueue(ch)
  saveCfg({ ...loadCfg(), damagedSent: true })
  return ch.length
}
// signing out of the cloud: nothing is left waiting for it
export async function forgetWaiting() {
  await writeOutbox([])
  forget(SINCE)
  forget(TOLD)
}
// Signing out ends THIS device's cloud sign-in only. Every till signs in with the owner's one account, and a sign-out
// that does not say so ends every sign-in of that account: on 13 Dec 2026 one "Disconnect this device" on an iPhone
// stopped every till in every shop from saving to the cloud.
export const signOutHere = (client) => client?.auth?.signOut({ scope: 'local' })
// what checkStall reports when the device has no cloud sign-in (the owner's alert then says to sign in again)
export const SIGNED_OUT_WHY = 'signed out of the cloud'
export function deviceCode() {
  const c = loadCfg() || {}
  if (c.device) return c.device
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  c.device = L[Math.floor(Math.random() * 24)] + L[Math.floor(Math.random() * 24)] + Math.floor(Math.random() * 10)
  saveCfg(c)
  return c.device
}
// receipt / document numbers that can't clash between devices
export function nextDeviceNo(kind) {
  const c = loadCfg() || {}
  c.seq = c.seq || {}
  c.seq[kind] = (c.seq[kind] || 0) + 1
  saveCfg(c)
  return `${deviceCode()}-${String(c.seq[kind]).padStart(5, '0')}`
}

// The settings that changed between two versions (null when nothing a shop shares changed). Only these go to the
// cloud, so a till that still holds older settings can never write them back over a change made somewhere else.
export function settingsPatch(a, b) {
  if (!b) return null
  const patch = {}
  for (const k of Object.keys(b))
    if (!LOCAL_ONLY_SETTINGS.includes(k) && JSON.stringify(a?.[k]) !== JSON.stringify(b[k])) patch[k] = b[k]
  return Object.keys(patch).length ? patch : null
}

// Diff between two immutable db versions (immer keeps unchanged docs identical)
export function diffDb(prev, next) {
  const ch = []
  if (!prev || !next) return ch
  for (const c of ARRAY_COLLS) {
    const a = prev[c] || [],
      b = next[c] || []
    if (a === b) continue
    // nearly every change adds records at the end or replaces one where it is, so the two lists are walked side
    // by side; ids are only looked up from the first place where the order itself differs (a record was removed)
    const n = Math.min(a.length, b.length)
    let k = 0
    for (; k < n; k++) {
      const x = b[k]
      if (a[k] === x) continue
      if (a[k].id !== x.id) break
      ch.push({ coll: c, id: x.id, data: x })
    }
    if (k === a.length) {
      for (; k < b.length; k++) ch.push({ coll: c, id: b[k].id, data: b[k] })
      continue
    }
    const am = new Map()
    for (let i = k; i < a.length; i++) am.set(a[i].id, a[i])
    for (let j = k; j < b.length; j++) {
      const x = b[j]
      if (am.get(x.id) !== x) ch.push({ coll: c, id: x.id, data: x })
      am.delete(x.id)
    }
    for (const id of am.keys()) ch.push({ coll: c, id, data: null })
  }
  for (const m of META) {
    if (prev[m] === next[m]) continue
    if (m === 'settings') {
      const patch = settingsPatch(prev.settings, next.settings)
      if (patch) ch.push({ coll: 'settings', id: 'main', data: patch, patch: true })
    } else ch.push({ coll: m, id: 'main', data: next[m] })
  }
  if (prev.ocrAliases !== next.ocrAliases) {
    const a = prev.ocrAliases || {},
      b = next.ocrAliases || {}
    for (const k of Object.keys(b)) if (a[k] !== b[k]) ch.push({ coll: 'ocrAliases', id: k, data: b[k] })
    for (const k of Object.keys(a)) if (!(k in b)) ch.push({ coll: 'ocrAliases', id: k, data: null })
  }
  return ch
}

function toRow(orgId, ch) {
  let data = ch.data
  if (data && ch.coll === 'items') {
    // eslint-disable-next-line no-unused-vars
    const { stockBy, ...rest } = data
    data = rest
  }
  if (data && ch.coll === 'settings') {
    data = { ...data }
    for (const k of LOCAL_ONLY_SETTINGS) delete data[k]
  }
  const tsField = HEAVY[ch.coll]
  return {
    org_id: orgId,
    coll: ch.coll,
    id: String(ch.id),
    data: data || {},
    deleted: !ch.data,
    store_id: data?.storeId || null,
    ts: tsField && data?.[tsField] ? Math.round(data[tsField]) : null,
    updated_by: deviceCode(),
  }
}

// Where each record sits in its list, for a batch of rows: made once, so a thousand rows do not each search a list
// of a hundred thousand records. Use: const at = indexer(); for (const r of rows) applyRow(d, r, at)
// (the lists of d must only be changed through applyRow while the index is in use).
// few = true for a handful of rows: looking through the plain list is then quicker than indexing all of it.
export function indexer(few = false) {
  const maps = new Map(),
    moved = new Set()
  const scan = (list) => {
    const added = new Map()
    return {
      get: (id) => {
        if (added.has(id)) return added.get(id)
        for (let i = list.length - 1; i >= 0; i--) if (list[i].id === id) return i
      },
      set: (id, i) => added.set(id, i),
    }
  }
  return {
    of(d, coll) {
      let m = maps.get(coll)
      if (m) return m
      // read from the plain data when we can (a draft makes a stand-in for every record it is asked about)
      const list = (!moved.has(coll) && isDraft(d) ? original(d)[coll] : d[coll]) || []
      if (few) m = scan(list)
      else {
        m = new Map()
        for (let i = 0; i < list.length; i++) m.set(list[i].id, i)
      }
      maps.set(coll, m)
      return m
    },
    // a record was taken out: the places after it changed
    forget(coll) {
      maps.delete(coll)
      moved.add(coll)
    },
  }
}
const plain = (x) => (isDraft(x) ? original(x) : x)
const sameDoc = (a, b) => {
  try {
    return JSON.stringify(a) === JSON.stringify(b)
  } catch {
    return false
  }
}

// Apply one cloud row to a draft db (inside immer produce). `at` (see indexer) is optional.
export function applyRow(d, row, at) {
  const { coll, id, deleted } = row
  let data = row.data
  if (META.includes(coll)) {
    if (deleted) return
    const have = plain(d[coll]) || {}
    if (
      Object.keys(data || {}).every((k) => (coll === 'settings' && k === 'nextReceiptNo') || sameDoc(have[k], data[k]))
    )
      return // nothing new in it
    d[coll] = {
      ...(d[coll] || {}),
      ...data,
      ...(coll === 'settings' ? { nextReceiptNo: d.settings?.nextReceiptNo } : {}),
    }
    return
  }
  if (coll === 'ocrAliases') {
    d.ocrAliases = d.ocrAliases || {}
    if (deleted) delete d.ocrAliases[id]
    else d.ocrAliases[id] = data
    return
  }
  if (!ARRAY_COLLS.includes(coll)) return
  const arr = d[coll] || (d[coll] = [])
  const where = at?.of(d, coll)
  const i = where ? (where.get(id) ?? -1) : arr.findIndex((x) => x.id === id)
  if (deleted) {
    if (i >= 0) {
      arr.splice(i, 1)
      at?.forget(coll)
    }
    return
  }
  if (coll === 'items') data = { ...data, stockBy: i >= 0 ? arr[i].stockBy || {} : {} }
  // the same record again (a row that came live and then once more with the next pull): nothing to do,
  // so nothing is saved or drawn again
  if (i >= 0 && sameDoc(plain(arr[i]), plain(data))) return
  if (coll === 'stockMoves' && i < 0) {
    const it = at ? d.items[at.of(d, 'items').get(data.itemId) ?? -1] : d.items.find((x) => x.id === data.itemId)
    if (it) addStock(it, data.storeId, data.qty)
  }
  // part payments on a saved ticket only ever add up: a copy from another till that has not seen one must not drop it
  if (coll === 'openTickets' && i >= 0 && (arr[i].payments?.length || data.payments?.length))
    data = { ...data, payments: unionPayments(arr[i].payments, data.payments) }
  if (i >= 0) arr[i] = data
  else {
    arr.push(data)
    where?.set(id, arr.length - 1)
  }
}

// Keep only recent history on this device
export function prune(d, days, storeId) {
  for (const [c, f] of Object.entries(HEAVY)) {
    // a till keeps the last 30 days of kept ticket copies, its own shop's only (the cloud keeps all of them)
    const cut = Date.now() - (c === 'ticketHistory' && storeId ? Math.min(days, 30) : days) * 86400000
    d[c] = (d[c] || []).filter((x) => {
      if (c === 'shifts' && !x.closedAt) return true
      if (c === 'receivings' && x.status === 'pending') return true
      if (c === 'transfers' && (x.status === 'in_transit' || x.status === 'requested')) return true
      if (c === 'timecards' && !x.out) return true
      if (
        storeId &&
        storeId !== ALL &&
        x.storeId &&
        x.storeId !== storeId &&
        (c === 'receipts' || c === 'stockMoves' || c === 'ticketHistory')
      )
        return false
      return (x[f] || 0) >= cut
    })
  }
}

// The shop whose history a till keeps (other shops' sales, stock moves and ticket copies are dropped at start; the
// cloud keeps everything). The POS and Back Office on one device share ONE copy of the data, so a till on a device
// where Back Office was used in the last 30 days keeps every shop: before Dec 2026 Back Office on such a phone missed
// other shops' sales. The till's shop is the one it is in now (it can move), else the one it was connected in.
export const BO_KEEPS_ALL_MS = 30 * 86400000
const HISTORY_BY_SHOP = ['receipts', 'stockMoves', 'ticketHistory']
export function tillShopToKeep(app, cfg, deviceShop, now = Date.now()) {
  if (app !== 'pos' || !cfg) return null
  if (cfg.boUsed && now - cfg.boUsed < BO_KEEPS_ALL_MS) return null
  return deviceShop || cfg.posStore || null
}
// Other shops' recent history, for a device whose copy held only its till's shop: fetched from the cloud and handed to
// onRows a page at a time. Returns how many records came.
export async function fillOtherShops(client, orgId, days, keptShop, onRows, now = Date.now()) {
  const cut = now - days * 86400000
  let n = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from('docs')
      .select('coll,id,data,deleted,ts')
      .eq('org_id', orgId)
      .eq('deleted', false)
      .in('coll', HISTORY_BY_SHOP)
      .neq('store_id', keptShop)
      .gte('ts', cut)
      .order('coll')
      .order('id')
      .range(from, from + 999)
    if (error) throw error
    if (data.length) onRows(data)
    n += data.length
    if (data.length < 1000) break
  }
  return n
}
// A record of past history from the cloud (filling in what this device dropped): added when the device lacks it, never
// replacing the copy it has, and never moving stock (the cloud's stock levels already count every stock move).
export function applyHistoryRow(d, row, at) {
  const { coll, id, data, deleted } = row
  if (deleted || !data || !HISTORY_BY_SHOP.includes(coll)) return
  const arr = d[coll] || (d[coll] = [])
  const where = at?.of(d, coll)
  const i = where ? (where.get(id) ?? -1) : arr.findIndex((x) => x.id === id)
  if (i >= 0) return
  arr.push(data)
  where?.set(id, arr.length - 1)
}

// The engine
export class Cloud {
  constructor(cfg, h) {
    this.cfg = cfg
    this.h = h // h: { getDb, applyRows(rows), setStock(levels), onStatus(s), onStalled(s), keep: { read, write } }
    this.client = h.client || makeClient(cfg.url, cfg.key)
    this.keep = h.keep || { read: readOutbox, write: writeOutbox }
    this.outbox = new Map()
    this.status = { state: 'starting', pending: 0, last: null, error: null }
    this.timer = null
    this.busy = false
    this.stopped = false
    this.refused = new WeakMap() // change -> why the database refused it (kept, and tried again after a restart or an edit)
  }
  setStatus(p) {
    this.status = { ...this.status, ...p, pending: this.outbox.size }
    this.h.onStatus?.(this.status)
  }
  // changes left waiting when the app last closed; anything changed since is newer and stays
  // (nothing is saved before they are read, or the saved list would be replaced by the new changes alone).
  // h.carry: the list held by the engine this one replaces (signing in again). It is newer than the saved list,
  // whose last save may not be on the device yet, so it comes first, and the whole list is saved straight away.
  async loadOutbox() {
    const carried = this.h.carry || []
    try {
      const add = (r) => {
        const k = r.coll + '/' + r.id
        if (!this.outbox.has(k)) this.outbox.set(k, r)
      }
      for (const r of carried) add(r)
      for (const r of await this.keep.read()) add(r)
    } finally {
      this.loaded = true
      this.setStatus({})
      if (this.saveAgain || carried.length) this.saveOutbox()
    }
  }
  // one save at a time, always of the newest list; a device that is full is shown, not hidden.
  // A retired engine was replaced (or the app closed): its list must never be written over the new engine's.
  saveOutbox() {
    if (this.retired) return this.saving
    if (!this.loaded || this.saving) {
      this.saveAgain = true
      return this.saving
    }
    this.saving = (async () => {
      do {
        this.saveAgain = false
        const ok = await this.keep.write([...this.outbox.values()])
        if (!ok)
          this.setStatus({
            state: 'error',
            error:
              'This device is full: changes waiting for the cloud may be lost if the app closes. Clear old data in Settings.',
          })
      } while (this.saveAgain)
      this.saving = null
    })()
    return this.saving
  }
  enqueue(changes) {
    if (!changes.length) return
    for (const c of changes) {
      const k = c.coll + '/' + c.id,
        old = this.outbox.get(k)
      // settings changes that are still waiting add up instead of replacing each other
      this.outbox.set(k, c.patch && old ? { ...c, patch: !!old.patch, data: { ...old.data, ...c.data } } : c)
    }
    if (!readTime(SINCE)) writeTime(SINCE, Date.now())
    this.saveOutbox()
    this.setStatus({})
    this.schedule(400)
  }
  // Rows from other devices arrive one at a time (a sale is a receipt, its stock moves, a log line…). They are
  // gathered for a moment and applied together: one change of the data, one save, one redraw — not one per row.
  gather(row) {
    ;(this.inbox ||= []).push(row)
    this.inboxTimer ||= setTimeout(() => this.takeIn(), LIVE_WAIT_MS)
  }
  takeIn() {
    clearTimeout(this.inboxTimer)
    this.inboxTimer = null
    const rows = this.inbox
    this.inbox = null
    if (rows?.length && !this.stopped) this.h.applyRows(rows)
  }
  schedule(ms = 1500) {
    clearTimeout(this.timer)
    if (!this.stopped) this.timer = setTimeout(() => this.flush(), ms)
  }
  // tell the owner when changes have been waiting too long (signed out, a server error, no internet)
  checkStall(now = Date.now()) {
    if (!this.outbox.size) return writeTime(SINCE, 0)
    const since = readTime(SINCE)
    if (!since) return writeTime(SINCE, now)
    if (now - since < STALL_MS || now - readTime(TOLD) < TELL_AGAIN_MS) return
    writeTime(TOLD, now)
    const why =
      this.status.state === 'signed-out'
        ? SIGNED_OUT_WHY
        : navigator.onLine === false
          ? 'no internet'
          : this.status.error || ''
    this.h.onStalled?.({ pending: this.outbox.size, minutes: Math.round((now - since) / 60000), why })
  }
  // This device has no cloud sign-in any more: it was ended somewhere else (a sign-out, a password change) or could
  // not be renewed. Nothing is sent or read until the owner signs in again; every waiting change stays on the device.
  // (Sending as nobody is refused all the same: "permission denied for table docs".)
  signedOut() {
    if (this.retired || this.status.state === 'signed-out') return
    this.setStatus({ state: 'signed-out', error: null, live: false })
    this.h.onSignedOut?.(this.outbox.size)
  }
  // true when a refusal means "nobody is signed in" (and the engine is now signed out), not a problem with the data
  async lostSignIn(e) {
    if (!/42501|PGRST30\d|JWT|not authenticated|permission denied/i.test(`${e?.code || ''} ${e?.message || ''}`))
      return false
    let session = null
    try {
      session = (await this.client.auth.getSession()).data?.session
    } catch {
      /* */
    }
    if (session) return false
    this.signedOut()
    return true
  }
  async start() {
    await this.loadOutbox()
    if (this.retired) return false
    this.watch = setInterval(() => this.checkStall(), 5 * 60000)
    // a sign-in that ends while the app runs (the client could not renew it) is noticed at once
    this.authSub = this.client.auth.onAuthStateChange?.((event) => {
      if (event === 'SIGNED_OUT') this.signedOut()
    })?.data?.subscription
    const { data } = await this.client.auth.getSession()
    if (this.retired) return false
    if (!data.session) {
      this.signedOut()
      return false
    }
    this.channel = this.client
      .channel('docs-' + this.cfg.orgId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'docs', filter: 'org_id=eq.' + this.cfg.orgId },
        (p) => {
          const r = p.new
          if (r && r.updated_by !== deviceCode()) this.gather(r)
        },
      )
      .subscribe((s) => {
        if (s === 'SUBSCRIBED') this.setStatus({ live: true })
        if (s === 'CLOSED' || s === 'CHANNEL_ERROR') this.setStatus({ live: false })
      })
    this.onlineH = () => {
      this.setStatus({ state: navigator.onLine ? 'online' : 'offline' })
      if (navigator.onLine) {
        this.flush()
        this.pull()
      }
    }
    window.addEventListener('online', this.onlineH)
    window.addEventListener('offline', this.onlineH)
    this.poll = setInterval(() => {
      this.pull()
      this.flush()
    }, 60000)
    this.stockPoll = setInterval(() => this.refreshStock(), 5 * 60000)
    await this.flush()
    await this.pull()
    await this.refreshStock()
    return true
  }
  // stopped: no more timers (tests set only this); retired: replaced or closed, so it never saves its waiting list,
  // starts or reports again
  stop() {
    this.stopped = true
    this.retired = true
    clearTimeout(this.timer)
    clearTimeout(this.inboxTimer)
    clearInterval(this.poll)
    clearInterval(this.stockPoll)
    clearInterval(this.watch)
    this.authSub?.unsubscribe?.()
    if (this.onlineH) {
      window.removeEventListener('online', this.onlineH)
      window.removeEventListener('offline', this.onlineH)
    }
    if (this.channel) this.client.removeChannel(this.channel)
  }
  toSend() {
    return [...this.outbox.values()].filter((c) => !this.refused.has(c))
  }
  // send a batch; if the database refuses it, halve it until the bad record is alone, so one bad
  // record can't hold back every sale behind it
  async push(batch) {
    // a settings change is laid on the settings the cloud holds now (read just before sending), not sent as the whole block
    let cur = null
    if (batch.some((c) => c.patch)) {
      const got = await this.client
        .from('docs')
        .select('coll,id,data')
        .eq('org_id', this.cfg.orgId)
        .eq('coll', 'settings')
        .eq('id', 'main')
      if (got.error) throw got.error
      cur = got.data?.[0]?.data || {}
    }
    const { error } = await this.client.from('docs').upsert(
      batch.map((c) => toRow(this.cfg.orgId, c.patch ? { ...c, data: { ...cur, ...c.data } } : c)),
      { onConflict: 'org_id,coll,id' },
    )
    if (!error) {
      for (const c of batch) {
        const k = c.coll + '/' + c.id
        if (this.outbox.get(k) === c) this.outbox.delete(k)
      }
      writeTime(SINCE, this.outbox.size ? Date.now() : 0)
      return
    }
    if (!refusedByDatabase(error)) throw error
    if (batch.length === 1) {
      this.refused.set(batch[0], error.message || 'refused')
      return
    }
    const half = Math.ceil(batch.length / 2)
    await this.push(batch.slice(0, half))
    await this.push(batch.slice(half))
  }
  // what the screen says after a send: all saved, more to go, or records the database won't take
  settle() {
    const bad = [...this.outbox.values()].filter((c) => this.refused.has(c))
    if (this.toSend().length) return this.setStatus({ state: 'syncing' })
    if (bad.length)
      return this.setStatus({
        state: 'error',
        error: `${bad.length} record${bad.length > 1 ? 's were' : ' was'} refused by the cloud and kept on this device (${bad[0].coll}: ${this.refused.get(bad[0])})`,
      })
    this.setStatus({ state: navigator.onLine === false ? 'offline' : 'synced', error: null })
  }
  async flush() {
    if (this.busy || this.status.state === 'signed-out') return
    const waiting = this.toSend()
    if (!waiting.length) return this.settle()
    if (navigator.onLine === false) {
      this.setStatus({ state: 'offline' })
      return
    }
    this.busy = true
    this.setStatus({ state: 'syncing' })
    try {
      await this.push(waiting.slice(0, 300))
      this.saveOutbox()
      this.status.last = Date.now()
      this.settle()
      if (this.toSend().length) this.schedule(50)
    } catch (e) {
      this.saveOutbox()
      if (!(await this.lostSignIn(e))) {
        this.setStatus({ state: 'error', error: e.message || String(e) })
        this.schedule(15000)
      }
    } finally {
      this.busy = false
    }
  }
  async pull() {
    if (navigator.onLine === false || this.status.state === 'signed-out') return
    try {
      let since = this.cfg.lastPull || new Date(Date.now() - 86400000).toISOString()
      for (let guard = 0; guard < 50; guard++) {
        const { data, error } = await this.client
          .from('docs')
          .select('coll,id,data,deleted,updated_at,updated_by')
          .eq('org_id', this.cfg.orgId)
          .gt('updated_at', since)
          .order('updated_at')
          .limit(1000)
        if (error) throw error
        const rows = (data || []).filter((r) => r.updated_by !== deviceCode() && !this.outbox.has(r.coll + '/' + r.id))
        if (rows.length) this.h.applyRows(rows)
        if (data?.length) {
          since = data[data.length - 1].updated_at
          this.cfg.lastPull = since
          saveCfg({ ...loadCfg(), lastPull: since })
        }
        if (!data || data.length < 1000) break
      }
      await this.pullSettings()
    } catch (e) {
      if (!(await this.lostSignIn(e))) this.setStatus({ state: 'error', error: e.message || String(e) })
    }
  }
  // The shop settings are one small record that every till must agree on. They are read on every sync, whatever the
  // "changed since" marker says, so a till that missed a live update (or lost its marker) can't keep old values.
  // Changes this till has not sent yet stay on top.
  async pullSettings() {
    const got = await this.client
      .from('docs')
      .select('coll,id,data,deleted')
      .eq('org_id', this.cfg.orgId)
      .eq('coll', 'settings')
      .eq('id', 'main')
    if (got.error) throw got.error
    const row = got.data?.[0]
    if (!row || row.deleted) return
    const mine = this.outbox.get('settings/main')
    const data = { ...row.data, ...(mine?.data || {}) }
    const have = this.h.getDb?.()?.settings
    if (have && !settingsPatch(have, { ...have, ...data })) return
    this.h.applyRows([{ ...row, data }])
  }
  async refreshStock() {
    if (this.status.state === 'signed-out') return
    try {
      const levels = await fetchStock(this.client, this.cfg.orgId)
      // moves not pushed yet are still ours: add them on top of the cloud totals
      for (const c of this.outbox.values())
        if (c.coll === 'stockMoves' && c.data) {
          const k = c.data.itemId + '|' + c.data.storeId
          levels[k] = r2((levels[k] || 0) + c.data.qty)
        }
      this.h.setStock(levels)
    } catch (e) {
      if (!(await this.lostSignIn(e))) this.setStatus({ state: 'error', error: e.message || String(e) })
    }
  }
}

async function fetchStock(client, orgId) {
  const out = {}
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from('stock_levels')
      .select('item_id,store_id,qty')
      .eq('org_id', orgId)
      // without a fixed order the pages overlap, and an item that is in none of them would show 0
      .order('item_id')
      .order('store_id')
      .range(from, from + 999)
    if (error) throw error
    for (const r of data) out[r.item_id + '|' + r.store_id] = Number(r.qty)
    if (data.length < 1000) break
  }
  return out
}
// Only items whose stock is different are touched: the check runs every 5 minutes and mostly finds nothing new,
// and an untouched item is not saved, sent or drawn again.
export function applyStockLevels(d, levels) {
  const base = plain(d)
  for (let k = 0; k < base.items.length; k++) {
    const it = base.items[k]
    if (it.hasVariants && !it.sharedVariants) continue // (variants that share one stock: the item holds it)
    const by = {}
    for (const s of base.stores) {
      const v = levels[it.id + '|' + s.id]
      if (v !== undefined) by[s.id] = v
    }
    const old = it.stockBy || null,
      keys = Object.keys(by)
    if (old && Object.keys(old).length === keys.length && keys.every((x) => old[x] === by[x])) continue
    d.items[k].stockBy = by
  }
}

// Account & first-time setup
export function makeClient(url, key) {
  if (window.__SM_TEST_CLIENT) return window.__SM_TEST_CLIENT()
  return createClient(url, key, {
    auth: { persistSession: true, storageKey: 'sinimart-auth', autoRefreshToken: true },
    global: { fetch: (u, o) => fetchT(u, o, cloudLimit(u)) },
  })
}
export async function signIn(client, email, password) {
  const { data, error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw error
  return data
}
export async function signUp(client, email, password) {
  const { data, error } = await client.auth.signUp({ email, password })
  if (error) throw error
  return data
}
export async function myOrg(client) {
  const { data, error } = await client.rpc('my_org')
  if (error) throw error
  return Array.isArray(data) ? data[0] || null : data || null
}
export async function createOrg(client, name) {
  const { data, error } = await client.rpc('create_org', { p_name: name })
  if (error) throw error
  return data
}

// First device: upload everything on this device. Stock is uploaded as
// "Opening stock" history so the cloud totals match what this device shows.
export async function uploadAll(client, orgId, db, onProgress) {
  const moves = db.stockMoves || []
  const sum = {}
  for (const m of moves) {
    const k = m.itemId + '|' + m.storeId
    sum[k] = r2((sum[k] || 0) + m.qty)
  }
  const opening = []
  for (const it of db.items)
    for (const s of db.stores) {
      const want = Number(it.stockBy?.[s.id]) || 0,
        have = sum[it.id + '|' + s.id] || 0
      if (want !== have)
        opening.push({
          id: uid('m_'),
          date: Date.now(),
          itemId: it.id,
          storeId: s.id,
          qty: r2(want - have),
          reason: 'Opening stock',
          note: 'Cloud setup',
        })
    }
  const all = []
  for (const c of ARRAY_COLLS)
    for (const x of c === 'stockMoves' ? [...moves, ...opening] : db[c] || []) all.push({ coll: c, id: x.id, data: x })
  for (const m of META) all.push({ coll: m, id: 'main', data: db[m] || {} })
  for (const [k, v] of Object.entries(db.ocrAliases || {})) all.push({ coll: 'ocrAliases', id: k, data: v })
  for (let i = 0; i < all.length; i += 500) {
    const { error } = await client.from('docs').upsert(
      all.slice(i, i + 500).map((c) => toRow(orgId, c)),
      { onConflict: 'org_id,coll,id' },
    )
    if (error) throw error
    onProgress?.(Math.min(1, (i + 500) / all.length))
  }
  return { docs: all.length, openingMoves: opening.length }
}

// Other devices: download the cloud data (recent history only)
export async function downloadAll(client, orgId, days, onProgress) {
  const d = seedDb()
  for (const c of ARRAY_COLLS) d[c] = []
  d.ocrAliases = {}
  const at = indexer()
  const cut = Date.now() - days * 86400000
  let n = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client
      .from('docs')
      .select('coll,id,data,deleted,ts,updated_at')
      .eq('org_id', orgId)
      .eq('deleted', false)
      .or(`ts.is.null,ts.gte.${cut}`)
      .order('coll')
      .order('id')
      .range(from, from + 999)
    if (error) throw error
    for (const r of data) applyRow(d, { ...r, data: r.data }, at)
    n += data.length
    onProgress?.(n)
    if (data.length < 1000) break
  }
  const levels = await fetchStock(client, orgId)
  applyStockLevels(d, levels)
  return migrate(d)
}

// Reports over the full cloud history
const tz = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kuala_Lumpur'
  } catch {
    return 'Asia/Kuala_Lumpur'
  }
}
const storeArg = (storeId) => (!storeId || storeId === ALL ? null : storeId)
export async function cloudReport(cloud, fn, a, b, storeId) {
  const client = cloud?.engine?.client,
    orgId = cloud?.cfg?.orgId
  if (!client || !orgId) throw new Error('Not connected to the cloud')
  const args = { p_org: orgId, p_from: Math.round(a), p_to: Math.round(b), p_store: storeArg(storeId) }
  if (fn !== 'sales_items') args.p_tz = tz()
  const { data, error } = await client.rpc(fn, args)
  if (error)
    throw new Error(
      /does not exist|schema cache/i.test(error.message)
        ? 'Run the updated setup script in Supabase (SQL Editor) to turn on cloud reports'
        : error.message,
    )
  return data || []
}
// first moment this device still has every sale for (older ones only in the cloud)
export function localSince(cloud) {
  const c = cloud?.cfg
  if (!c?.orgId) return 0
  return Date.now() - (c.retentionDays || 90) * 86400000
}
