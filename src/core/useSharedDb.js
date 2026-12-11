import { useCallback, useEffect, useRef, useState } from 'react'
import { produce, setAutoFreeze } from 'immer'
import { migrate, seedDb, autoSkus } from './data'
import { uid } from './format'
import { demoDb } from './demo'
import { plainPins, applyPinHashes } from './pins'
import { readRaw, writeRaw, updateRaw, onOtherTabChange } from './persist'
import { Cloud, loadCfg, saveCfg, forgetWaiting, diffDb, applyRow, applyStockLevels, prune, deviceCode } from './cloud'
import { setLatestDb } from './live'
import { activityOf, addActivity, currentActor } from './activity'
import { sortedView } from './sorted'

setAutoFreeze(false)
const asRow = (c) => ({ coll: c.coll, id: c.id, data: c.data, deleted: !c.data })

// One data store shared by the POS app and the Back Office app (and, with cloud
// sync on, by every device in every shop). Changes are immutable (immer), so we
// always know exactly which documents changed. If another app on this device saved
// in the meantime, our changes are laid on top of its copy instead of replacing it.
// say(text) shows a short message; onStalled({ pending, minutes, why, db }) when changes have not reached the cloud for a while
export function useSharedDb(app, { say = () => {}, onStalled = () => {} } = {}) {
  const [db, setDbRaw] = useState(null)
  const cur = useRef(null)
  const cloud = useRef(null)
  const pending = useRef([])   // changes not yet written to this device's storage
  const stamp = useRef(null)   // stamp of the copy we last read or wrote
  const timer = useRef(null)
  const flushing = useRef(false)
  const saves = useRef(0)      // how many saves we have made (a change of this number while reading means our copy moved on)
  const [cloudStatus, setCloudStatus] = useState(null)

  const show = (next) => { cur.current = next; setLatestDb(next); setDbRaw(next) }
  const hooks = useRef({ say, onStalled })
  useEffect(() => { hooks.current = { say, onStalled } })
  const flush = useCallback(async () => {
    if (flushing.current || !pending.current.length) return
    flushing.current = true
    try {
      const mine = pending.current; pending.current = []
      const ours = stamp.current   // the copy we last read or wrote, when this save began
      const done = (out) => { const st = uid('s'); const next = { ...out, _stamp: st }; stamp.current = st; saves.current++; show(next); return next }
      // nobody else saved: what we have now
      const plain = () => done(cur.current)
      // another tab or app saved since we last looked: their copy, with our changes laid on top
      const merge = (raw) => {
        if (!raw || !raw._stamp || !ours || raw._stamp === ours) return plain()
        let out = produce(migrate(raw), (d) => { for (const c of mine) applyRow(d, asRow(c)) })
        // changes made while we were reading go on top as well
        if (pending.current.length) out = produce(out, (d) => { for (const c of pending.current) applyRow(d, asRow(c)) })
        return done(out)
      }
      // read and write in one go, so a save by another tab at the same moment cannot be overwritten
      if (!(await updateRaw(ours, plain, merge))) return
    } finally {
      flushing.current = false
      if (pending.current.length) timer.current = setTimeout(flush, 50)
    }
  }, [])
  // every change is written to the device straight away (changes made in the same moment go together),
  // so closing or leaving the app just after saving can't lose it
  const schedule = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(flush, 0) }, [flush])

  // toCloud: false for changes that came from the cloud (they are saved locally only)
  const commit = useCallback((next, { toCloud = true } = {}) => {
    const prev = cur.current
    if (next === prev || !next) return
    const ch = diffDb(prev, next)
    show(next)
    if (!ch.length) return
    pending.current.push(...ch)
    if (toCloud && cloud.current) cloud.current.enqueue(ch)
    schedule()
  }, [schedule])

  const setDb = useCallback((fn) => {
    const base = cur.current
    if (!base) return
    const next = typeof fn === 'function' ? produce(base, (draft) => { const r = fn(draft); return r === draft ? undefined : r }) : fn
    // what was changed, by whom, goes in the activity log (changes from the cloud do not come through here)
    const who = currentActor()
    const lines = who && next !== base ? activityOf(base, next) : []
    commit(lines.length ? produce(next, (d) => addActivity(d, lines, who)) : next)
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
      onStalled: (s) => hooks.current.onStalled({ ...s, db: cur.current, device: deviceCode(), shopId: cfg.posStore }),
    })
    cloud.current = c
    const ok = await c.start()
    if (!ok) hooks.current.say('Cloud sync: please sign in again')
  }, [commit])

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
      if (d.items?.some((i) => !i.sku)) setDb((x) => { autoSkus(x) }) // items without a SKU get one now
    })()
    // another app on this device saved: take its copy (our own unsaved changes are merged on flush)
    const off = onOtherTabChange(async (st) => {
      if (st && st === stamp.current) return
      if (pending.current.length || flushing.current) return
      const saves0 = saves.current
      const raw = await readRaw()
      // not if we started saving or saved while reading: their copy is older than ours, and our save lays our changes on top of theirs
      if (raw && raw._stamp !== stamp.current && !pending.current.length && !flushing.current && saves.current === saves0) { stamp.current = raw._stamp; show(migrate(raw)) }
    })
    const full = () => hooks.current.say('Storage on this device is full — back up and clear old data in Settings')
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
    disconnect: async () => { const c0 = cloud.current; c0?.stop(); cloud.current = null; try { await c0?.client?.auth.signOut() } catch { /* */ } const c = loadCfg() || {}; saveCfg({ device: c.device, seq: c.seq }); await forgetWaiting(); setCloudStatus(null) },
    syncNow: () => { cloud.current?.flush(); cloud.current?.pull(); cloud.current?.refreshStock() },
  }
  // screens see every list A–Z (sorted.js); writes still go to the data as it is
  return [sortedView(db), setDb, cloudApi]
}
