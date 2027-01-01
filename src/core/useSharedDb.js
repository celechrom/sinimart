import { useCallback, useEffect, useRef, useState } from 'react'
import { produce, setAutoFreeze } from 'immer'
import { migrate, seedDb, autoSkus } from './data'
import { uid } from './format'
import { demoDb } from './demo'
import { plainPins, applyPinHashes } from './pins'
import {
  readRaw,
  readStored,
  shapeOf,
  smallParts,
  writeRaw,
  updateRaw,
  onOtherTabChange,
  logSaves,
  LOG_MAX,
  changesBetween,
  changeSize,
} from './persist'
import {
  Cloud,
  loadCfg,
  saveCfg,
  forgetWaiting,
  diffDb,
  applyRow,
  applyStockLevels,
  prune,
  deviceCode,
  indexer,
  sendOldLists,
  signOutHere,
  makeClient,
  signIn,
  myOrg,
  tillShopToKeep,
  fillOtherShops,
  applyHistoryRow,
} from './cloud'
import { loadDeviceStore } from './store'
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
  const pending = useRef([]) // changes not yet written to this device's storage
  const stamp = useRef(null) // stamp of the copy we last read or wrote
  const timer = useRef(null)
  const flushing = useRef(false)
  const saves = useRef(0) // how many saves we have made (a change of this number while reading means our copy moved on)
  // what this device's storage holds, when we know it exactly: the data as we last wrote it (or as it was read when
  // the app started), and how many change records follow the whole copy. db: null = not known exactly (another app's
  // copy was just taken over, a once-only step changed the data at start) → the next save is a whole copy
  const kept = useRef({ db: null, n: 0 })
  const [cloudStatus, setCloudStatus] = useState(null)
  // This device is connected to the cloud but its copy of the shop is gone or cannot be read. It is not a new device:
  // nothing is saved or sent, and the sign-in screen only offers to get the data back (LostData in Login.jsx).
  const [lost, setLost] = useState(false)
  const lostNow = useRef(false)

  const show = (next) => {
    cur.current = next
    setLatestDb(next)
    setDbRaw(next)
  }
  const hooks = useRef({ say, onStalled })
  useEffect(() => {
    hooks.current = { say, onStalled }
  })
  const flush = useCallback(async () => {
    if (flushing.current || !pending.current.length) return
    flushing.current = true
    try {
      const mine = pending.current
      pending.current = []
      const ours = stamp.current // the copy we last read or wrote, when this save began
      const done = (out) => {
        const st = uid('s')
        const next = { ...out, _stamp: st }
        stamp.current = st
        saves.current++
        kept.current = { db: next, n: 0 }
        show(next)
        return next
      }
      // nobody else saved: what we have now
      const plain = () => done(cur.current)
      // another tab or app saved since we last looked: their copy, with our changes laid on top
      const merge = (raw) => {
        if (!raw || !raw._stamp || !ours || raw._stamp === ours) return plain()
        let out = produce(migrate(raw), (d) => {
          for (const c of mine) applyRow(d, asRow(c))
        })
        // changes made while we were reading go on top as well
        if (pending.current.length)
          out = produce(out, (d) => {
            for (const c of pending.current) applyRow(d, asRow(c))
          })
        return done(out)
      }
      // nobody else saved and storage holds exactly what we last wrote: only what changed since then is written
      // (a few records, not the whole shop data again). The whole copy every LOG_MAX saves, and for a very big change.
      const part = () => {
        const k = kept.current,
          now = cur.current
        if (!logSaves() || !k.db || k.n >= LOG_MAX) return null
        const ch = changesBetween(k.db, now)
        if (!ch.length) return { skip: true }
        if (changeSize(ch) > 5000) return null
        const st = uid('s')
        stamp.current = st
        saves.current++
        kept.current = { db: now, n: k.n + 1 }
        return { stamp: st, ch }
      }
      // read and write in one go, so a save by another tab at the same moment cannot be overwritten
      if (!(await updateRaw(ours, plain, merge, part))) return
    } finally {
      flushing.current = false
      // eslint-disable-next-line react-hooks/immutability -- changes made while this save ran: save again (flush exists by the time this runs)
      if (pending.current.length) timer.current = setTimeout(flush, 50)
    }
  }, [])
  // every change is written to the device straight away (changes made in the same moment go together),
  // so closing or leaving the app just after saving can't lose it
  const schedule = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 0)
  }, [flush])

  // toCloud: false for changes that came from the cloud (they are saved locally only)
  const commit = useCallback(
    (next, { toCloud = true } = {}) => {
      const prev = cur.current
      if (next === prev || !next) return
      const ch = diffDb(prev, next)
      show(next)
      if (!ch.length) return
      pending.current.push(...ch)
      if (toCloud && cloud.current) cloud.current.enqueue(ch)
      schedule()
    },
    [schedule],
  )

  const setDb = useCallback(
    (fn) => {
      const base = cur.current
      if (!base || lostNow.current) return
      const next =
        typeof fn === 'function'
          ? produce(base, (draft) => {
              const r = fn(draft)
              return r === draft ? undefined : r
            })
          : fn
      // what was changed, by whom, goes in the activity log (changes from the cloud do not come through here)
      const who = currentActor()
      const lines = who && next !== base ? activityOf(base, next) : []
      commit(lines.length ? produce(next, (d) => addActivity(d, lines, who)) : next)
    },
    [commit],
  )

  // Back Office on a device whose till kept only its own shop's history (they share one copy): the other shops'
  // recent history comes back from the cloud, once. If it fails it is tried again the next time Back Office opens.
  const fillIn = async (c) => {
    const cfg = loadCfg(),
      kept = cfg?.shopOnly
    if (!kept) return
    try {
      const n = await fillOtherShops(c.client, cfg.orgId, cfg.retentionDays || 90, kept, (rows) =>
        commit(
          produce(cur.current, (d) => {
            const at = indexer()
            for (const r of rows) applyHistoryRow(d, r, at)
          }),
          { toCloud: false },
        ),
      )
      if (cloud.current !== c) return
      const now = loadCfg() || {}
      delete now.shopOnly
      saveCfg(now)
      if (n) hooks.current.say(`Other shops' sales brought back to this device from the cloud`)
    } catch {
      /* next time */
    }
  }

  // client: one already signed in (signing in again); otherwise the engine makes its own
  const startCloud = useCallback(
    async (cfg, client) => {
      // the engine being replaced hands over every change it still holds (its last save may not be on the device yet)
      const old = cloud.current
      const carry = old ? [...old.outbox.values()] : []
      old?.stop()
      cloud.current = null
      if (!cfg?.orgId) {
        setCloudStatus(null)
        return
      }
      const c = new Cloud(cfg, {
        client,
        carry,
        getDb: () => cur.current,
        applyRows: (rows) =>
          commit(
            produce(cur.current, (d) => {
              const at = indexer(rows.length <= 16)
              for (const r of rows) applyRow(d, r, at)
            }),
            { toCloud: false },
          ),
        setStock: (levels) =>
          commit(
            produce(cur.current, (d) => applyStockLevels(d, levels)),
            { toCloud: false },
          ),
        onStatus: setCloudStatus,
        onStalled: (s) =>
          hooks.current.onStalled({
            ...s,
            db: cur.current,
            device: deviceCode(),
            shopId: loadDeviceStore('pos') || cfg.posStore,
          }),
        onSignedOut: (n) =>
          hooks.current.say(
            `Not saving to the cloud: this device is signed out.${n ? ` ${n} change${n > 1 ? 's are' : ' is'} kept on it.` : ''} Sign in again with the owner's cloud password.`,
          ),
      })
      cloud.current = c
      const ok = await c.start()
      if (ok && cloud.current === c) {
        sendOldLists(c, cur.current)
        if (app === 'bo') fillIn(c)
      }
    },
    [commit, app], // eslint-disable-line react-hooks/exhaustive-deps
  )

  useEffect(() => {
    let alive = true
    ;(async () => {
      let got = await readStored()
      // connected, yet nothing there: a phone may refuse the first reads after it wakes up, so ask again
      for (let i = 0; i < 4 && !got.db && loadCfg()?.orgId; i++) {
        await new Promise((r) => setTimeout(r, 400))
        got = await readStored()
      }
      const { db: raw, n: records, exact } = got
      // what the device holds, as it was read: bringing it up to date (next line) changes it in place
      const held = raw && exact ? { db: shapeOf(raw), small: smallParts(raw) } : null
      // eslint-disable-next-line no-undef
      let d = raw ? migrate(raw) : __SM_DEMO__ ? demoDb() : seedDb()
      const cfg = loadCfg()
      // eslint-disable-next-line no-undef
      if (!raw && cfg?.orgId && !__SM_DEMO__) {
        if (!alive) return
        lostNow.current = true
        setLost(true)
        show(d)
        return
      }
      // Back Office in use here: the till on this device keeps every shop's history from now on (they share this copy).
      // Versions before Dec 2026 dropped other shops on any device connected from the till (cfg.posStore) and left no
      // mark: such a copy is filled in once too (fillIn).
      if (cfg?.orgId && app === 'bo')
        saveCfg({
          ...cfg,
          boUsed: Date.now(),
          ...(!cfg.filledOnce && cfg.posStore ? { shopOnly: cfg.shopOnly || cfg.posStore, filledOnce: true } : {}),
        })
      const keep = cfg?.orgId ? tillShopToKeep(app, loadCfg(), loadDeviceStore('pos')) : null
      // (prune only replaces whole lists, so a plain copy of the top level is enough — no draft of every record)
      if (cfg?.orgId) {
        d = { ...d }
        prune(d, cfg.retentionDays || 90, keep)
      }
      // this copy now lacks the other shops' history: Back Office on this device fetches it back (fillIn)
      if (keep) saveCfg({ ...loadCfg(), shopOnly: keep })
      if (!alive) return
      if (!d._stamp) d = { ...d, _stamp: uid('s') }
      stamp.current = d._stamp
      show(d)
      if (!raw || raw._stamp !== d._stamp) {
        await writeRaw(d)
        kept.current = { db: d, n: 0 }
      }
      // Nothing but lists differs from what the device holds: the first save is a change record like every later one
      // (missing lists added, old history dropped, and whatever the screens change until then). When a part that is
      // not a list was changed at start, a once-only step ran: the whole copy is written, as it always was.
      else if (held && smallParts(d) === held.small) kept.current = { db: held.db, n: records }
      if (cfg?.orgId) startCloud(cfg)
      if (d.items?.some((i) => !i.sku))
        setDb((x) => {
          autoSkus(x)
        }) // items without a SKU get one now
    })()
    // another app on this device saved: take its copy (our own unsaved changes are merged on flush)
    const off = onOtherTabChange(async (st) => {
      if (st && st === stamp.current) return
      if (pending.current.length || flushing.current) return
      const saves0 = saves.current
      const raw = await readRaw()
      // not if we started saving or saved while reading: their copy is older than ours, and our save lays our changes on top of theirs
      if (
        raw &&
        raw._stamp !== stamp.current &&
        !pending.current.length &&
        !flushing.current &&
        saves.current === saves0
      ) {
        stamp.current = raw._stamp
        kept.current = { db: null, n: 0 }
        show(migrate(raw))
      }
    })
    const full = () => hooks.current.say('Storage on this device is full — back up and clear old data in Settings')
    window.addEventListener('sinimart-storage-full', full)
    const hide = () => {
      clearTimeout(timer.current)
      flush()
    }
    window.addEventListener('pagehide', hide)
    // switching apps: a phone may close the app later without any other warning
    const away = () => {
      if (document.visibilityState === 'hidden') hide()
    }
    document.addEventListener('visibilitychange', away)
    return () => {
      alive = false
      off()
      window.removeEventListener('sinimart-storage-full', full)
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', away)
      cloud.current?.stop()
    }
  }, [app, startCloud, flush, setDb])

  useEffect(() => {
    if (!db) return
    document.documentElement.classList.toggle('dark', !!db.settings.darkMode)
    // the strip round the page (phone status bar, browser bar) is the colour of the top bar
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', db.settings.darkMode ? '#000000' : '#f2f2f7')
  }, [db?.settings?.darkMode]) // eslint-disable-line

  // Staff PINs are kept scrambled: replace any readable PIN (older data, an older device) with its hash
  const emps = db?.employees
  useEffect(() => {
    if (!emps?.some((e) => e.pin)) return
    let alive = true
    plainPins(emps)
      .then((map) => {
        if (alive && Object.keys(map).length) setDb((d) => applyPinHashes(d, map))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [emps, setDb])

  const cloudApi = {
    status: cloudStatus,
    cfg: loadCfg(),
    lost,
    // eslint-disable-next-line react-hooks/refs -- the cloud screens get the engine of this draw; a new one makes a new draw (its status changes)
    engine: cloud.current,
    connect: async (cfg, replaceDb) => {
      saveCfg({ ...loadCfg(), ...cfg, ...(replaceDb ? { damagedSent: true } : {}) })
      if (replaceDb) {
        const d = { ...replaceDb, _stamp: uid('s') }
        lostNow.current = false
        setLost(false)
        stamp.current = d._stamp
        kept.current = { db: null, n: 0 }
        show(d)
        await writeRaw(d)
        kept.current = { db: d, n: 0 }
      }
      await startCloud(loadCfg())
    },
    // this device only: every other device stays signed in
    disconnect: async () => {
      const c0 = cloud.current
      c0?.stop()
      cloud.current = null
      try {
        await signOutHere(c0?.client)
      } catch {
        /* */
      }
      const c = loadCfg() || {}
      saveCfg({ device: c.device, seq: c.seq })
      await forgetWaiting()
      setCloudStatus(null)
    },
    // Signed out of the cloud: sign in again and carry on, with every change still waiting on this device.
    // Nothing on the device is replaced (connecting a new device downloads the cloud's copy; this does not).
    signInAgain: async (email, password) => {
      const cfg = loadCfg()
      if (!cfg?.orgId) throw new Error('This device is not connected to the cloud')
      const client = makeClient(cfg.url, cfg.key)
      await signIn(client, email, password)
      // the waiting changes belong to this device's cloud: an account that cannot reach it would have them all refused
      let org
      try {
        org = await myOrg(client)
      } catch {
        org = undefined
      } // could not check (no internet): syncing will say
      if (org !== undefined && org?.id !== cfg.orgId) {
        try {
          await signOutHere(client)
        } catch {
          /* */
        }
        throw new Error(
          `This account does not have this shop's cloud. Sign in with ${cfg.email || "the owner's account"}.`,
        )
      }
      if (email !== cfg.email) saveCfg({ ...loadCfg(), email })
      await startCloud(loadCfg(), client)
    },
    syncNow: () => {
      cloud.current?.flush()
      cloud.current?.pull()
      cloud.current?.refreshStock()
    },
  }
  // screens see every list A–Z (sorted.js); writes still go to the data as it is
  return [sortedView(db), setDb, cloudApi]
}
