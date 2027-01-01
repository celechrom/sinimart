// Sini Mart Back Office — management app for all shops
import { useCameraScanning } from './devices/Scanner'
import { useEffect, useState } from 'react'
import { Lock, ExternalLink } from 'lucide-react'
import { ToastHost, PrintHost, ConfirmHost, Modal, toast } from './core/ui'
import { ManagerPinHost, ReasonHost } from './staff/ManagerPin'
import { UpdateBanner, Outdated } from './core/Update'
import { BUILD_TIME, minBuildOf, noteBuild, isOutdated } from './core/channel'
import { useSharedDb } from './core/useSharedDb'
import { tellSyncStalled } from './core/alerts'
import Login from './staff/Login'
import BackOffice, { BO_SECTION_KEYS } from './BackOffice'
import { StoreCtx, StoreSwitch, loadDeviceStore, saveDeviceStore } from './core/store'
import { SyncDot, CloudSync, SignedOutBar, isSignedOut } from './settings/Cloud'
import { readText, writeText } from './core/device'
import { useSessionUser } from './core/session'
import { useActor } from './core/useActor'
import { useDeviceHeartbeat, deviceShop, wasRemoved } from './settings/thisDevice'
import { RemovedScreen } from './settings/RemovedScreen'
import { ALL, userStores } from './core/shops'
import { canBackOffice, roleOf, lockMinutes } from './core/perms'

const fromHash = () => {
  const h = location.hash.slice(1)
  return BO_SECTION_KEYS.includes(h) ? h : 'dashboard'
}

export default function BoApp() {
  const [db, setDb, cloud] = useSharedDb('bo', { say: toast, onStalled: (s) => tellSyncStalled('bo', s) })
  const [user, setUser, setPaused] = useSessionUser(db, 'bo')
  // auto-lock covers the screen instead of closing it; the same person's PIN brings it back as it was
  const [locked, setLockedRaw] = useState(false)
  const [lockWarn, setLockWarn] = useState(0)
  const setLocked = (on) => {
    if (on) {
      try {
        document.activeElement?.blur?.()
      } catch {
        /* */
      }
    }
    setLockedRaw(on)
    setPaused(on, user)
  }
  useActor(user, 'bo', null, setDb)
  const [cloudOpen, setCloudOpen] = useState(false)
  const [section, setSectionRaw] = useState(fromHash)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('bo') || ALL)
  const setStoreId = (id) => {
    setStoreIdRaw(id)
    saveDeviceStore('bo', id)
  }
  const setSection = (s) => {
    setSectionRaw(s)
    try {
      history.replaceState(null, '', '#' + s)
    } catch {
      /* sandboxed */
    }
  }
  useEffect(() => {
    const h = () => setSectionRaw(fromHash())
    window.addEventListener('hashchange', h)
    return () => window.removeEventListener('hashchange', h)
  }, [])
  // this build is the newest the data has seen → record it; an older build is stopped below
  useEffect(() => {
    if (db && BUILD_TIME > minBuildOf(db))
      setDb((d) => {
        noteBuild(d)
        return d
      })
  }, [!!db]) // eslint-disable-line react-hooks/exhaustive-deps
  useDeviceHeartbeat(db, setDb, cloud, 'bo', null)
  // a device the owner gave a default shop starts on it, once for each change (the person can still pick another shop afterwards)
  const assignedShop = deviceShop(db)
  useEffect(() => {
    if (!assignedShop || readText('sinimart-bo-assigned') === assignedShop) return
    writeText('sinimart-bo-assigned', assignedShop)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the shop set for this device arrives with the data
    setStoreId(assignedShop)
  }, [assignedShop]) // eslint-disable-line react-hooks/exhaustive-deps
  useCameraScanning(db)
  // auto-lock (same setting as the POS)
  useEffect(() => {
    const min = lockMinutes(db?.settings)
    if (!user || !min) return
    let last = Date.now()
    const bump = () => {
      last = Date.now()
    }
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    const t = setInterval(() => {
      if (locked) return
      const idle = Date.now() - last,
        limit = min * 60000
      setLockWarn(idle > limit - 30000 ? Math.max(1, Math.ceil((limit - idle) / 1000)) : 0)
      if (idle > limit) {
        setLockWarn(0)
        setLocked(true)
      }
    }, 1000)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump, true))
      clearInterval(t)
    }
  }, [user, locked, db?.settings.autoLockMin, db?.settings.autoLockNeverOk]) // eslint-disable-line react-hooks/exhaustive-deps

  if (wasRemoved()) return <RemovedScreen />
  if (!db) return <div className="splash">Loading Sini Mart…</div>
  if (isOutdated(db)) return <Outdated />
  const cloudModal = cloudOpen && (
    <Modal
      title={isSignedOut(cloud) ? 'Sign in to the cloud again' : 'Connect this device to the cloud'}
      onClose={() => setCloudOpen(false)}
    >
      <CloudSync db={db} cloud={cloud} app="bo" onDone={() => setCloudOpen(false)} />
    </Modal>
  )
  if (!user)
    return (
      <>
        <Login
          db={db}
          setDb={setDb}
          cloud={cloud}
          onGetBack={() => setCloudOpen(true)}
          appName="Back Office"
          allow={(u) => canBackOffice(db, u)}
          denyMsg="Your role can't use the Back Office"
          onLogin={setUser}
          footer={
            <>
              {!cloud?.cfg?.orgId && (
                <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>
                  Connect to cloud
                </button>
              )}
              {isSignedOut(cloud) && (
                <button className="btn danger block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>
                  Signed out of the cloud: SIGN IN AGAIN
                </button>
              )}
              <div className="muted small" style={{ marginTop: 16 }}>
                {db.settings.demo && 'Demo PINs: Owner 1234 · Manager 2222 · '}
                <a href="./pos.html" style={{ color: 'var(--brand-700)' }}>
                  Go to POS
                </a>
              </div>
            </>
          }
        />
        {cloudModal}
        <ToastHost />
        <ConfirmHost />
      </>
    )

  // staff limited to some shops only see those
  const mine = userStores(db, user)
  const limited = mine.length < db.stores.length
  const sid = limited && !mine.some((s) => s.id === storeId) ? mine[0]?.id : storeId
  return (
    <StoreCtx.Provider value={{ storeId: sid, setStoreId }}>
      <div className="app">
        <SignedOutBar cloud={cloud} onSignIn={() => setCloudOpen(true)} />
        <BackOffice
          key={user.id}
          db={db}
          setDb={setDb}
          user={user}
          section={section}
          setSection={setSection}
          cloud={cloud}
          topRight={
            <>
              <SyncDot cloud={cloud} onSignIn={() => setCloudOpen(true)} />
              <span className="bo-shop-top">
                <StoreSwitch
                  db={limited ? { ...db, stores: mine } : db}
                  value={sid}
                  onChange={setStoreId}
                  allowAll={!limited}
                />
              </span>
              <span className="hide-sm small user-name" title={user.name}>
                {user.name}
                {roleOf(db, user).name !== user.name ? ' · ' + roleOf(db, user).name : ''}
              </span>
              <a className="applink" href="./pos.html" target="_blank" rel="noopener">
                <ExternalLink size={14} />
                <span className="hide-sm">Open </span>POS
              </a>
              <button
                className="iconbtn"
                title="Lock"
                onClick={() => {
                  setLockedRaw(false)
                  setUser(null)
                }}
              >
                <Lock size={20} />
              </button>
            </>
          }
          subBar={
            <div className="bo-shopbar">
              <span className="small muted">Shop</span>
              <StoreSwitch
                db={limited ? { ...db, stores: mine } : db}
                value={sid}
                onChange={setStoreId}
                allowAll={!limited}
              />
            </div>
          }
        />
        {cloudModal}
        <ToastHost />
        <PrintHost />
        <ConfirmHost />
        <ManagerPinHost />
        <ReasonHost />
        <UpdateBanner />
        {lockWarn > 0 && !locked && (
          <div className="lock-warn" role="status">
            Locking in {lockWarn} s — tap anywhere to stay signed in
          </div>
        )}
        {locked && (
          <div className="lock-overlay">
            <Login
              db={db}
              appName="Back Office"
              allow={(u) => canBackOffice(db, u)}
              denyMsg="Your role can't use the Back Office"
              top={
                <div className="muted small" style={{ textAlign: 'center', marginBottom: 6 }}>
                  Locked after {lockMinutes(db.settings)} min without use. {user.name}: your screen comes back as you
                  left it.
                </div>
              }
              onLogin={(u) => {
                if (u.id === user.id) {
                  setLocked(false)
                } else {
                  setLockedRaw(false)
                  setPaused(false, u)
                  setUser(u)
                }
              }}
            />
          </div>
        )}
      </div>
    </StoreCtx.Provider>
  )
}
