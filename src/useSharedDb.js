import { useCallback, useEffect, useRef, useState } from 'react'
import { produce, setAutoFreeze } from 'immer'
import { migrate, seedDb, uid, autoSkus } from './lib'
import { demoDb } from './demo'
import { plainPins, applyPinHashes } from './pins'
import { readRaw, writeRaw, onOtherTabChange } from './persist'
import { Cloud, loadCfg, saveCfg, diffDb, applyRow, applyStockLevels, prune, deviceCode } from './cloud'
import { notify } from './extras'
import { toast } from './ui'
import { sortedView } from './sorted'

setAutoFreeze(false)
// money records made on this device are written to it at once, so closing the app straight after can't lose them
const URGENT = new Set(['receipts', 'shifts', 'creditTx', 'voucherTx', 'vouchers', 'expenses', 'openTickets', 'timecards', 'receivings'])
const asRow = (c) => ({ coll: c.coll, id: c.id, data: c.data, deleted: !c.data })

// One data store shared by the POS app and the Back Office app (and, with cloud
// sync on, by every device in every shop). Changes are immutable (immer), so we
// always know exactly which documents changed. If another app on this device saved
// in the meantime, our changes are laid on top of its copy instead of replacing it.
export function useSharedDb(app) {
  const [db, setDbRaw] = useState(null)
  const cur = useRef(null)
  const cloud = useRef(null)
  const pending = useRef([])   // changes not yet written to this device's storage
  const hurry = useRef(false)  // one of them is a money record made here
  const stamp = useRef(null)   // stamp of the copy we last read or wrote
  const timer = useRef(null)
  const flushing = useRef(false)
  const [cloudStatus, setCloudStatus] = useState(null)

  const show = (next) => { cur.current = next; setDbRaw(next) }
  // latest copy for code outside React (owner alerts)
  if (typeof window !== 'undefined') window.__smDb = () => cur.current
  const flush = useCallback(async () => {
    if (flushing.current || !pending.current.length) return
    flushing.current = true
    try {
      const mine = pending.current; pending.current = []; hurry.current = false
      let out = cur.current
      const raw = await readRaw()
      if (raw && raw._stamp && stamp.current && raw._stamp !== stamp.current) {
        out = produce(migrate(raw), (d) => { for (const c of mine) applyRow(d, asRow(c)) })
      }
      // changes made while we were reading go on top as well
      if (pending.current.length && out !== cur.current) out = produce(out, (d) => { for (const c of pending.current) applyRow(d, asRow(c)) })
      const st = uid('s')
      out = { ...out, _stamp: st }
      stamp.current = st
      show(out)
      await writeRaw(out)
    } finally {
      flushing.current = false
      if (pending.current.length) timer.current = setTimeout(flush, 50)
    }
  }, [])
  const schedule = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(flush, hurry.current ? 0 : 400) }, [flush])

  // toCloud: false for changes that came from the cloud (they are saved locally only)
  const commit = useCallback((next, { toCloud = true } = {}) => {
    const prev = cur.current
    if (next === prev || !next) return
    const ch = diffDb(prev, next)
    show(next)
    if (!ch.length) return
    pending.current.push(...ch)
    if (toCloud && ch.some((c) => URGENT.has(c.coll))) hurry.current = true
    if (toCloud && cloud.current) cloud.current.enqueue(ch)
    schedule()
  }, [schedule])

  const setDb = useCallback((fn) => {
    const base = cur.current
    if (!base) return
    const next = typeof fn === 'function' ? produce(base, (draft) => { const r = fn(draft); autoSkus(r === undefined ? draft : r); return r === draft ? undefined : r }) : fn
    commit(next)
  }, [commit])

  const startCloud = useCallback(async (cfg) => {
    cloud.current?.stop()
    cloud.current = null
    if (!cfg?.orgId) { setCloudStatus(null); return }
    const c = new Cloud(cfg, {
      getDb: () => cur.current,
      applyRows: (rows) => commit(produce(cur.current, (d) => { for (const r of rows) applyRow(d, r) }), { toCloud: false }),
      setStock: (levels) => commit(produce(cur.current, (d) => applyStockLevels(d, levels)), { toCloud: false }),
      onStatus: setCloudStatus,
      onStalled: ({ pending, minutes, why }) => {
        const d = cur.current
        const shop = app === 'pos' ? d?.stores?.find((s) => s.id === cfg.posStore)?.name : null
        notify(d, 'sync', `☁️ ${app === 'pos' ? 'Till' : 'Back Office'} ${deviceCode()}${shop ? ' at ' + shop : ''}: ${pending} change${pending > 1 ? 's' : ''} not saved to the cloud for ${minutes} minutes${why ? ` (${why})` : ''}. They are safe on the device. Open it and check the internet, then Settings → Cloud sync.`)
      },
    })
    cloud.current = c
    const ok = await c.start()
    if (!ok) toast('Cloud sync: please sign in again')
  }, [app, commit])

  useEffect(() => {
    let alive = true
    ;(async () => {
      const raw = await readRaw()
      // eslint-disable-next-line no-undef
      let d = raw ? migrate(raw) : (__SM_DEMO__ ? demoDb() : seedDb())
      const cfg = loadCfg()
      if (cfg?.orgId) d = produce(d, (x) => prune(x, cfg.retentionDays || 90, app === 'pos' ? cfg.posStore : null))
      if (!alive) return
      if (!d._stamp) d = { ...d, _stamp: uid('s') }
      stamp.current = d._stamp
      show(d)
      if (!raw || raw._stamp !== d._stamp) await writeRaw(d)
      if (cfg?.orgId) startCloud(cfg)
      if (d.items?.some((i) => !i.sku)) setDb(() => {}) // items without a SKU get one now
    })()
    // another app on this device saved: take its copy (our own unsaved changes are merged on flush)
    const off = onOtherTabChange(async (st) => {
      if (st && st === stamp.current) return
      if (pending.current.length || flushing.current) return
      const raw = await readRaw()
      if (raw && raw._stamp !== stamp.current && !pending.current.length) { stamp.current = raw._stamp; show(migrate(raw)) }
    })
    const full = () => toast('Storage on this device is full — back up and clear old data in Settings')
    window.addEventListener('sinimart-storage-full', full)
    const hide = () => { clearTimeout(timer.current); flush() }
    window.addEventListener('pagehide', hide)
    // switching apps: a phone may close the app later without any other warning
    const away = () => { if (document.visibilityState === 'hidden') hide() }
    document.addEventListener('visibilitychange', away)
    return () => { alive = false; off(); window.removeEventListener('sinimart-storage-full', full); window.removeEventListener('pagehide', hide); document.removeEventListener('visibilitychange', away); cloud.current?.stop() }
  }, [app, startCloud, flush])

  useEffect(() => { if (db) document.documentElement.classList.toggle('dark', !!db.settings.darkMode) }, [db?.settings?.darkMode]) // eslint-disable-line

  // Staff PINs are kept scrambled: replace any readable PIN (older data, an older device) with its hash
  const emps = db?.employees
  useEffect(() => {
    if (!emps?.some((e) => e.pin)) return
    let alive = true
    plainPins(emps).then((map) => { if (alive && Object.keys(map).length) setDb((d) => applyPinHashes(d, map)) }).catch(() => {})
    return () => { alive = false }
  }, [emps, setDb])

  const cloudApi = {
    status: cloudStatus,
    cfg: loadCfg(),
    engine: cloud.current,
    connect: async (cfg, replaceDb) => { saveCfg({ ...loadCfg(), ...cfg }); if (replaceDb) { const d = { ...replaceDb, _stamp: uid('s') }; stamp.current = d._stamp; show(d); await writeRaw(d) } await startCloud(loadCfg()) },
    disconnect: async () => { const c0 = cloud.current; c0?.stop(); cloud.current = null; try { await c0?.client?.auth.signOut() } catch { /* */ } const c = loadCfg() || {}; saveCfg({ device: c.device, seq: c.seq }); try { for (const k of ['sinimart-outbox', 'sinimart-outbox-since', 'sinimart-outbox-told']) localStorage.removeItem(k) } catch { /* */ } setCloudStatus(null) },
    syncNow: () => { cloud.current?.flush(); cloud.current?.pull(); cloud.current?.refreshStock() },
  }
  // screens see every list A–Z (sorted.js); writes still go to the data as it is
  return [sortedView(db), setDb, cloudApi]
}
