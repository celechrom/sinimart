// Sini Mart POS — the counter app (sales, receipts, shift, receive stock)
import { useCallback, useState } from 'react'
import { ShoppingBasket, ReceiptText, Clock, ScanLine, Lock, Menu, ExternalLink, Store, Timer, Tags, Printer, ShieldAlert } from 'lucide-react'
import { uid, buildReceipt, r2 } from './lib'
import { ToastHost, PrintHost, ConfirmHost } from './ui'
import { useSharedDb } from './useSharedDb'
import Login from './Login'
import POS from './POS'
import { Receipts, Shifts } from './BackOffice'
import ReceiveStock from './Receive'
import mascot from './assets/mascot.png'
import { addStock, can, canBackOffice, roleOf, userStores, storeName } from './model'
import { StoreCtx, StorePicker, loadDeviceStore, saveDeviceStore } from './store'
import { ClockInOut } from './TimeClock'
import { LabelsPage } from './Labels'
import { DeviceSettings } from './Devices'
import { AuditLog } from './RetailScreens'
import { CloudSync, SyncDot } from './Cloud'
import { nextDeviceNo } from './cloud'
import { CREDIT } from './Payment'
import { addCredit, balanceOf } from './retail'
import { Modal } from './ui'

export default function PosApp() {
  const [db, setDb, cloud] = useSharedDb('pos')
  const [cloudOpen, setCloudOpen] = useState(false)
  const [user, setUser] = useState(null)
  const [view, setView] = useState('pos')
  const [drawer, setDrawer] = useState(false)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('pos'))
  const [clock, setClock] = useState(false)
  const setStoreId = (id) => { setStoreIdRaw(id); saveDeviceStore('pos', id) }
  const isManager = !!user && can(db, user, 'bo.approveStock')
  const currentShift = db?.shifts.find((s) => !s.closedAt && s.storeId === storeId)

  const completeSale = useCallback(({ ticket, calc, payments, rounding, change, pointsEarned }) => {
    const lines = calc.lines.map((l) => ({ ...l, cost: r2((db.items.find((i) => i.id === l.itemId)?.cost || 0) * (l.unitQty || 1)) }))
    const receipt = buildReceipt({
      no: db.settings.nextReceiptNo, date: Date.now(), lines, calc, discountIds: ticket.discountIds,
      customerId: ticket.customerId, employeeId: user.id, payments, rounding, change, pointsEarned,
      pointsRedeemed: ticket.pointsRedeemedPts || 0, ticketName: ticket.name, shiftId: currentShift?.id, storeId,
    })
    setDb((d) => {
      // receipt number taken from the freshest copy (back office may have issued refunds)
      if (cloud.cfg?.orgId) receipt.no = nextDeviceNo('receipt')
      else { receipt.no = String(d.settings.nextReceiptNo).padStart(5, '0'); d.settings.nextReceiptNo++ }
      for (const l of lines) {
        const it = d.items.find((i) => i.id === l.itemId)
        if (it?.trackStock) {
          const base = r2(l.qty * (l.unitQty || 1))
          addStock(it, storeId, -base)
          d.stockMoves.push({ id: uid('m_'), date: receipt.date, itemId: it.id, storeId, qty: -base, reason: 'Sale', note: '#' + receipt.no, by: user.id })
        }
      }
      if (ticket.customerId) {
        const c = d.customers.find((x) => x.id === ticket.customerId)
        if (c) { c.points = Math.max(0, c.points - (ticket.pointsRedeemedPts || 0) + pointsEarned); c.visits++; c.spent = r2(c.spent + receipt.total); c.lastVisit = receipt.date }
      }
      // credit (hutang) part of the payment goes on the customer's account
      const owed = r2(payments.filter((p) => p.type === CREDIT).reduce((a, p) => a + p.amount, 0))
      if (owed > 0 && ticket.customerId) { addCredit(d, { customerId: ticket.customerId, type: 'charge', amount: owed, receiptId: receipt.id, receiptNo: receipt.no, storeId, employeeId: user.id }); receipt.creditBalance = balanceOf(d, ticket.customerId) }
      if (ticket.openId) d.openTickets = d.openTickets.filter((t) => t.id !== ticket.openId)
      d.receipts.push(receipt)
      return d
    })
    return receipt
  }, [setDb, user, db, currentShift, storeId, cloud.cfg?.orgId])

  if (!db) return <div className="splash">Loading Sini Mart…</div>
  const cloudModal = cloudOpen && <Modal title="Connect this device to the cloud" onClose={() => setCloudOpen(false)}><CloudSync db={db} cloud={cloud} app="pos" storeId={storeId} onDone={() => setCloudOpen(false)} /></Modal>
  // a new device first chooses which shop it belongs to
  if (!storeId || !db.stores.some((x) => x.id === storeId)) return <><StorePicker db={db} stores={db.stores} onPick={setStoreId}
    footer={!cloud.cfg?.orgId && <button className="btn ghost block" onClick={() => setCloudOpen(true)}>Connect this device to Sini Mart cloud first</button>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  if (clock) return <><ClockInOut db={db} setDb={setDb} storeId={storeId} onDone={() => setClock(false)} /><ToastHost /></>
  if (!user) return <><Login db={db} appName={'POS' + (storeId ? ' · ' + storeName(db, storeId) : '')} allow={(u) => roleOf(db, u).pos} denyMsg="This role can't use the POS"
    onLogin={(u) => { setUser(u); setView('pos') }}
    footer={<>
      {!cloud.cfg?.orgId && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>Connect to cloud</button>}
      {db.settings.timeClockEnabled && <button className="btn block" style={{ marginTop: 14 }} onClick={() => setClock(true)}><Timer size={18} />Clock in / out</button>}
      <div className="muted small" style={{ marginTop: 14 }}>Demo PINs — Owner 1234 · Manager 2222 · Cashier 1111</div>
    </>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  const myStores = userStores(db, user)
  if (!myStores.some((s) => s.id === storeId)) return <><StorePicker db={db} stores={myStores} onPick={setStoreId} title={`${user.name} doesn't work at ${storeName(db, storeId)}. Switch this device to:`} /><ToastHost /></>

  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const nav = [['pos', 'Sales', ShoppingBasket], ['receipts', 'Ticket history', ReceiptText], ['shift', 'Shift', Clock, 'pos.shift'], ['receive', 'Receive stock', ScanLine, 'pos.receiveStock'], ['labels', 'Price tags', Tags, 'pos.labels'], ['voids', 'Void log', ShieldAlert, 'pos.viewAllReceipts'], ['device', 'Printer & display', Printer]]
    .filter((n) => !n[3] || can(db, user, n[3]))
  const title = nav.find((n) => n[0] === view)?.[1]
  const props = { db, setDb, user, isManager, posMode: true }
  return (
    <StoreCtx.Provider value={{ storeId, setStoreId }}>
    <div className="app">
      {view === 'pos'
        ? <POS db={db} setDb={setDb} user={user} openDrawer={() => setDrawer(true)} completeSale={completeSale} currentShift={currentShift} goShift={() => setView('shift')} />
        : <>
          <div className="topbar">
            <button className="iconbtn" onClick={() => setDrawer(true)} aria-label="Menu"><Menu size={24} /></button>
            <div className="title">{title}</div>
          </div>
          <main className="bo-main">
            {view === 'receipts' && <Receipts {...props} />}
            {view === 'shift' && <Shifts {...props} />}
            {view === 'receive' && <ReceiveStock {...props} />}
            {view === 'labels' && <LabelsPage {...props} />}
            {view === 'voids' && <AuditLog {...props} />}
            {view === 'device' && <div className="card card-pad" style={{ maxWidth: 760 }}><DeviceSettings db={db} /></div>}
          </main>
        </>}
      {drawer && (
        <>
          <div className="scrim" onClick={() => setDrawer(false)} />
          <aside className="drawer">
            <div className="drawer-head">
              <img src={mascot} alt="" />
              <div className="grow"><b>{storeName(db, storeId)}</b><span className="small">{user.name} · {roleOf(db, user).name}</span></div>
              <SyncDot cloud={cloud} />
            </div>
            <nav>
              {nav.map(([k, label, Ic]) => (
                <button key={k} className={view === k ? 'active' : ''} onClick={() => { setView(k); setDrawer(false) }}><Ic size={22} />{label}{k === 'receive' && pending > 0 && isManager && <span className="nav-count">{pending}</span>}</button>
              ))}
              <hr />
              {myStores.length > 1 && <button onClick={() => { setDrawer(false); setUser(null); setStoreIdRaw(null) }}><Store size={22} />Change shop</button>}
              {canBackOffice(db, user) && <a href="./backoffice.html" target="_blank" rel="noopener" style={{ textDecoration: 'none' }}><button><ExternalLink size={22} />Open Back Office</button></a>}
              {!cloud.cfg?.orgId && roleOf(db, user).fixed && <button onClick={() => { setDrawer(false); setCloudOpen(true) }}><Store size={22} />Connect to cloud</button>}
              <button onClick={() => { setDrawer(false); setUser(null) }}><Lock size={22} />Lock / switch user</button>
            </nav>
            <div className="muted small" style={{ padding: 16 }}>Sini Mart POS · data saved on this device</div>
          </aside>
        </>
      )}
      {cloudModal}
      <ToastHost /><PrintHost /><ConfirmHost />
    </div>
    </StoreCtx.Provider>
  )
}
