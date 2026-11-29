// Sini Mart Back Office — management app for all shops
import { useEffect, useState } from 'react'
import { Lock, ExternalLink } from 'lucide-react'
import { ToastHost, PrintHost, ConfirmHost } from './ui'
import { useSharedDb } from './useSharedDb'
import Login from './Login'
import BackOffice, { BO_SECTION_KEYS } from './BackOffice'
import { ALL, canBackOffice, roleOf, userStores } from './model'
import { StoreCtx, StoreSwitch, loadDeviceStore, saveDeviceStore } from './store'
import { SyncDot } from './Cloud'

const fromHash = () => { const h = location.hash.slice(1); return BO_SECTION_KEYS.includes(h) ? h : 'dashboard' }

export default function BoApp() {
  const [db, setDb, cloud] = useSharedDb('bo')
  const [user, setUser] = useState(null)
  const [section, setSectionRaw] = useState(fromHash)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('bo') || ALL)
  const setStoreId = (id) => { setStoreIdRaw(id); saveDeviceStore('bo', id) }
  const setSection = (s) => { setSectionRaw(s); try { history.replaceState(null, '', '#' + s) } catch { /* sandboxed */ } }
  useEffect(() => { const h = () => setSectionRaw(fromHash()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h) }, [])

  if (!db) return <div className="splash">Loading Sini Mart…</div>
  if (!user) return <><Login db={db} appName="Back Office" allow={(u) => canBackOffice(db, u)} denyMsg="Your role can't use the Back Office"
    onLogin={setUser} footer={<div className="muted small" style={{ marginTop: 16 }}>Demo PINs: Owner 1234 · Manager 2222 · <a href="./pos.html" style={{ color: 'var(--brand-700)' }}>Go to POS</a></div>} /><ToastHost /></>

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
            <span className="hide-sm small" style={{ opacity: .9 }}>{user.name}{roleOf(db, user).name !== user.name ? ' · ' + roleOf(db, user).name : ''}</span>
            <a className="applink" href="./pos.html" target="_blank" rel="noopener"><ExternalLink size={14} /><span className="hide-sm">Open </span>POS</a>
            <button className="iconbtn" title="Lock" onClick={() => setUser(null)}><Lock size={20} /></button>
          </>} />
        <ToastHost /><PrintHost /><ConfirmHost />
      </div>
    </StoreCtx.Provider>
  )
}
