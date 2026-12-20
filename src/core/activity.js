// Activity log: what was changed on this device, by whom — items, prices, settings, staff and so on.
// It works from the difference between the data before and after a change, so a screen never has to
// remember to log anything. Sales, shifts, voids and stock history have their own records already.
import { uid } from './format'

// collection → what the screen calls it
export const WATCHED = {
  items: 'Item',
  categories: 'Category',
  discounts: 'Discount',
  taxes: 'Tax',
  promotions: 'Promotion',
  salePages: 'Shelf page',
  customers: 'Customer',
  suppliers: 'Supplier',
  employees: 'Employee',
  roles: 'Role',
  stores: 'Shop',
  devices: 'Device',
  purchaseOrders: 'Purchase order',
  transfers: 'Transfer',
  receivings: 'Stock received',
  expenses: 'Expense',
  documents: 'Document',
}
// fields the app changes by itself (sales, sync, heartbeats): never worth a line
const SKIP = {
  '*': ['id', 'updatedAt', 'createdAt'],
  items: ['stockBy', 'stock'],
  customers: ['points', 'visits', 'spent', 'lastVisit', 'balance'],
  devices: ['apps', 'lastSeen', 'kind', 'storeId'],
}
const SKIP_SETTINGS = /^(nextReceiptNo|permsV\d+|qrAmountV\d+|once\w+|minBuild\w*|liveSince|demo)$/
const HIDDEN = /pin|token|secret|password|apikey|api_key|chatid|phonekey/i
const BULK = 20 // more records than this changed at once → one summary line
const MERGE_MS = 120000 // typing in a box saves on every letter: keep one line for it

const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)
const isMap = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const short = (v) => {
  if (v === undefined || v === null || v === '') return ''
  if (typeof v === 'boolean') return v ? 'on' : 'off'
  if (typeof v === 'object')
    return Array.isArray(v) && v.every((x) => typeof x !== 'object') ? v.join(', ').slice(0, 80) : '…'
  const s = String(v)
  return s.startsWith('data:') ? '(picture)' : s.length > 80 ? s.slice(0, 79) + '…' : s
}

// [{ f: 'price', from: '2.50', to: '2.80' }] — maps (shop prices, permissions) are opened up one level
export function fieldChanges(a = {}, b = {}, skip = [], depth = 0, prefix = '') {
  const out = []
  for (const k of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    if (skip.includes(k)) continue
    const x = a?.[k],
      y = b?.[k]
    if (same(x, y) || (short(x) === '' && short(y) === '' && !x && !y)) continue
    const f = prefix + k
    // PINs and keys are never copied into the log, only the fact that they changed
    if (HIDDEN.test(k)) out.push({ f: /pin/i.test(k) ? 'PIN' : f, from: '', to: '(changed)' })
    else if (depth < 1 && (isMap(x) || isMap(y)) && (isMap(x) || x === undefined) && (isMap(y) || y === undefined))
      out.push(...fieldChanges(x || {}, y || {}, [], depth + 1, f + '.'))
    else if (short(x) === short(y)) out.push({ f, from: '', to: '(changed)' })
    else out.push({ f, from: short(x), to: short(y) })
  }
  return out
}

const nameOf = (r) =>
  r?.name || r?.no || r?.title || r?.vendor || r?.invoiceNo || r?.code || r?.category || r?.supplier || r?.id || ''
const fullName = (r) => [nameOf(r), r?.variantName].filter(Boolean).join(' · ')

// the lines to add for one change of the data (before → after)
export function activityOf(prev, next) {
  const out = []
  if (!prev || !next) return out
  for (const [coll, area] of Object.entries(WATCHED)) {
    const a = prev[coll] || [],
      b = next[coll] || []
    if (a === b) continue
    const am = new Map(a.map((x) => [x.id, x]))
    const found = []
    for (const x of b) {
      const old = am.get(x.id)
      am.delete(x.id)
      if (old === x) continue
      const storeId = x.storeId || x.to || null
      if (!old) {
        if (coll !== 'devices') found.push({ action: 'added', recordId: x.id, name: fullName(x), storeId, changes: [] })
        continue
      }
      // a staff PIN being scrambled by the app is not a change of PIN
      if (coll === 'employees' && old.pin && !x.pin && x.pinHash && !old.pinHash) continue
      const changes = fieldChanges(old, x, [...SKIP['*'], ...(SKIP[coll] || [])])
      if (changes.length) found.push({ action: 'changed', recordId: x.id, name: fullName(x), storeId, changes })
    }
    for (const x of am.values())
      found.push({ action: 'deleted', recordId: x.id, name: fullName(x), storeId: x.storeId || null, changes: [] })
    if (found.length > BULK) {
      for (const action of ['added', 'changed', 'deleted']) {
        const some = found.filter((e) => e.action === action)
        if (some.length)
          out.push({
            coll,
            area,
            action,
            n: some.length,
            name: some
              .slice(0, 5)
              .map((e) => e.name)
              .join(', '),
            storeId: null,
            changes: [],
          })
      }
    } else for (const e of found) out.push({ coll, area, ...e })
  }
  if (prev.settings !== next.settings) {
    const keys = Object.keys({ ...prev.settings, ...next.settings }).filter((k) => SKIP_SETTINGS.test(k))
    const changes = fieldChanges(prev.settings, next.settings, keys)
    if (changes.length)
      out.push({
        coll: 'settings',
        area: 'Settings',
        action: 'changed',
        recordId: 'main',
        name: 'Shop settings',
        storeId: null,
        changes,
      })
  }
  return out
}

// add the lines to a draft (inside immer produce)
export function addActivity(d, entries, who, now = Date.now()) {
  const log = d.activityLog || (d.activityLog = [])
  for (const e of entries) {
    const last = log[log.length - 1]
    if (
      last &&
      e.action === 'changed' &&
      last.action === 'changed' &&
      last.coll === e.coll &&
      last.recordId === e.recordId &&
      last.employeeId === who.employeeId &&
      now - last.at < MERGE_MS &&
      e.changes.every((c) => last.changes.some((o) => o.f === c.f))
    ) {
      log[log.length - 1] = {
        ...last,
        at: now,
        name: e.name,
        changes: last.changes.map((o) => {
          const c = e.changes.find((x) => x.f === o.f)
          return c ? { ...o, to: c.to } : o
        }),
      }
      continue
    }
    log.push({
      id: uid('ac_'),
      at: now,
      employeeId: who.employeeId,
      app: who.app,
      device: who.device || null,
      ...e,
      storeId: e.storeId || who.storeId || null,
    })
  }
}

// who is signed in on this app, set by the app itself; nothing is logged while nobody is
let actor = null
export const setActor = (a) => {
  actor = a
}
export const currentActor = () => actor
