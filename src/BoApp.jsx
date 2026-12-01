// Sini Mart Back Office — management app for all shops
import { useEffect, useState } from 'react'
import { Lock, ExternalLink } from 'lucide-react'
import { ToastHost, PrintHost, ConfirmHost, Modal } from './ui'
import { ManagerPinHost, ReasonHost } from './ManagerPin'
import { UpdateBanner } from './Update'
import { useSharedDb } from './useSharedDb'
import Login from './Login'
import BackOffice, { BO_SECTION_KEYS } from './BackOffice'
import { ALL, canBackOffice, roleOf, userStores, lockMinutes } from './model'
import { StoreCtx, StoreSwitch, loadDeviceStore, saveDeviceStore } from './store'
import { SyncDot, CloudSync } from './Cloud'
import { useDeviceHeartbeat, wasRemoved, RemovedScreen } from './Setup'
import { useSessionUser } from './session'

const fromHash = () => { const h = location.hash.slice(1); return BO_SECTION_KEYS.includes(h) ? h : 'dashboard' }

export default function BoApp() {
  const [db, setDb, cloud] = useSharedDb('bo')
  const [user, setUser] = useSessionUser(db, 'bo')
  const [cloudOpen, setCloudOpen] = useState(false)
  const [section, setSectionRaw] = useState(fromHash)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('bo') || ALL)
  const setStoreId = (id) => { setStoreIdRaw(id); saveDeviceStore('bo', id) }
  const setSection = (s) => { setSectionRaw(s); try { history.replaceState(null, '', '#' + s) } catch { /* sandboxed */ } }
  useEffect(() => { const h = () => setSectionRaw(fromHash()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h) }, [])
  useDeviceHeartbeat(db, setDb, cloud, 'bo', null)
  // auto-lock (same setting as the POS)
  useEffect(() => {
    const min = lockMinutes(db?.settings)
    if (!user || !min) return
    let last = Date.now()
    const bump = () => { last = Date.now() }
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    const t = setInterval(() => { if (Date.now() - last > Math.max(min, 5) * 60000) setUser(null) }, 15000)
    return () => { evs.forEach((e) => window.removeEventListener(e, bump, true)); clearInterval(t) }
  }, [user, db?.settings.autoLockMin])

  if (wasRemoved()) return <RemovedScreen />
  if (!db) return <div className="splash">Loading Sini Mart…</div>
  const cloudModal = cloudOpen && <Modal title="Connect this device to the cloud" onClose={() => setCloudOpen(false)}><CloudSync db={db} cloud={cloud} app="bo" onDone={() => setCloudOpen(false)} /></Modal>
  if (!user) return <><Login db={db} setDb={setDb} appName="Back Office" allow={(u) => canBackOffice(db, u)} denyMsg="Your role can't use the Back Office"
    onLogin={setUser} footer={<>
      {!cloud?.cfg?.orgId && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>Connect to cloud</button>}
      <div className="muted small" style={{ marginTop: 16 }}>{db.settings.demo && 'Demo PINs: Owner 1234 · Manager 2222 · '}<a href="./pos.html" style={{ color: 'var(--brand-700)' }}>Go to POS</a></div>
    </>} />{cloudModal}<ToastHost /><ConfirmHost /></>

  // staff limited to some shops only see those
  const mine = userStores(db, user)
  const limited = mine.length < db.stores.length
  const sid = limited && !mine.some((s) => s.id === storeId) ? mine[0]?.id : storeId
  return (
    <StoreCtx.Provider value={{ storeId: sid, setStoreId }}>
      <div className="app">
        <BackOffice db={db} setDb={setDb} user={user} section={section} setSection={setSection} cloud={cloud}
          topRight={<>
            <SyncDot cloud={cloud} />
            <StoreSwitch db={limited ? { ...db, stores: mine } : db} value={sid} onChange={setStoreId} allowAll={!limited} />
            <span className="hide-sm small user-name" style={{ opacity: .9 }} title={user.name}>{user.name}{roleOf(db, user).name !== user.name ? ' · ' + roleOf(db, user).name : ''}</span>
            <a className="applink" href="./pos.html" target="_blank" rel="noopener"><ExternalLink size={14} /><span className="hide-sm">Open </span>POS</a>
            <button className="iconbtn" title="Lock" onClick={() => setUser(null)}><Lock size={20} /></button>
          </>} />
        <ToastHost /><PrintHost /><ConfirmHost /><ManagerPinHost /><ReasonHost /><UpdateBanner />
      </div>
    </StoreCtx.Provider>
  )
}
