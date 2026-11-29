// Sini Mart POS — the counter app (sales, receipts, shift, receive stock)
import { useCallback, useEffect, useState } from 'react'
import { ShoppingBasket, ReceiptText, Clock, ScanLine, Lock, Menu, ExternalLink, Store, Timer, Tags, Printer, ShieldAlert, ScanSearch, Gift, GraduationCap } from 'lucide-react'
import { uid, buildReceipt, r2 } from './lib'
import { ToastHost, PrintHost, ConfirmHost, toast, askConfirm } from './ui'
import { useSharedDb } from './useSharedDb'
import Login from './Login'
import POS, { loadDraft, saveDraft, emptyTicket } from './POS'
import { Receipts, Shifts } from './BackOffice'
import ReceiveStock from './Receive'
import mascot from './assets/mascot.png'
import { can, canBackOffice, roleOf, userStores, storeName } from './model'
import { StoreCtx, StorePicker, loadDeviceStore, saveDeviceStore } from './store'
import { ClockInOut } from './TimeClock'
import { LabelsPage } from './Labels'
import { DeviceSettings } from './Devices'
import { AuditLog } from './RetailScreens'
import { CloudSync, SyncDot } from './Cloud'
import { nextDeviceNo } from './cloud'
import { CREDIT } from './Payment'
import { addCredit, balanceOf, logAudit } from './retail'
import { lineCost, stockForLine, levelsOf, addVoucherTx, lowStockAlert, notify } from './extras'
import { PriceCheck } from './PosExtras'
import { withLog, withLogs } from './TicketLog'
import { refundableLeft, pointsForRefund, applyRefundPoints, addRefunded } from './refunds'
import { SellVoucher } from './Vouchers'
import { Modal } from './ui'
import { useDeviceHeartbeat, wasRemoved, RemovedScreen } from './Setup'
import { useSessionUser } from './session'

const TRAIN = 'sinimart-training'

export default function PosApp() {
  const [db, setDb, cloud] = useSharedDb('pos')
  const [cloudOpen, setCloudOpen] = useState(false)
  const [user, setUser] = useSessionUser(db, 'pos')
  const [view, setView] = useState('pos')
  const [drawer, setDrawer] = useState(false)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('pos'))
  const [clock, setClock] = useState(false)
  const [voucher, setVoucher] = useState(false)
  const [training, setTrainingRaw] = useState(() => { try { return sessionStorage.getItem(TRAIN) === '1' } catch { return false } })
  const setStoreId = (id) => { setStoreIdRaw(id); saveDeviceStore('pos', id) }
  const isManager = !!user && can(db, user, 'bo.approveStock')
  const currentShift = db?.shifts.find((s) => !s.closedAt && s.storeId === storeId)

  const setTraining = (on) => {
    setTrainingRaw(on)
    try { if (on) sessionStorage.setItem(TRAIN, '1'); else sessionStorage.removeItem(TRAIN) } catch { /* */ }
    setDb((d) => { logAudit(d, { type: on ? 'training_on' : 'training_off', storeId, employeeId: user.id, detail: on ? 'Training mode on' : 'Training mode off', amount: 0 }); return d })
    if (on) notify(db, 'noSale', `🎓 Training mode turned on at ${storeName(db, storeId)} by ${user.name}`)
    toast(on ? 'Training mode on — nothing is saved' : 'Training mode off')
  }

  useDeviceHeartbeat(db, setDb, cloud, 'pos', storeId)
  // lock the POS after a few idle minutes (never in the middle of a payment)
  useEffect(() => {
    const min = Number(db?.settings.autoLockMin) || 0
    if (!user || !min) return
    let last = Date.now()
    const bump = () => { last = Date.now() }
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    const t = setInterval(() => { if (Date.now() - last > min * 60000 && !window.__smBusy) { setUser(null); setDrawer(false) } }, 10000)
    return () => { evs.forEach((e) => window.removeEventListener(e, bump, true)); clearInterval(t) }
  }, [user, db?.settings.autoLockMin])

  const completeSale = useCallback(({ ticket, calc, payments, rounding, change, pointsEarned }) => {
    const lines = calc.lines.map((l) => ({ ...l, cost: lineCost(db, l) }))
    const level = levelsOf(db).find((x) => x.id === ticket.priceLevelId)
    const receipt = buildReceipt({
      no: db.settings.nextReceiptNo, date: Date.now(), lines, calc, discountIds: ticket.discountIds,
      customerId: ticket.customerId, employeeId: user.id, payments, rounding, change, pointsEarned,
      pointsRedeemed: ticket.pointsRedeemedPts || 0, ticketName: ticket.name, shiftId: currentShift?.id, storeId,
      extra: { ...(ticket.ageOk ? { ageChecked: true } : {}), ...(level ? { priceLevel: level.name } : {}), ...(lines.some((l) => l.qty < 0) ? { exchange: true } : {}),
        // ticket history (staff only): who started it, added items, took payment
        log: [...(ticket.log || []), { at: Date.now(), by: user.id, type: 'pay', total: r2(calc.total + (rounding || 0)), payments: payments.map((p) => ({ type: p.type, amount: p.amount })) }] },
    })
    // training: nothing is saved, stock and cash don't change
    if (training) { receipt.no = 'TRAINING'; receipt.training = true; return receipt }
    let touched = []
    setDb((d) => {
      // receipt number taken from the freshest copy (back office may have issued refunds)
      if (cloud.cfg?.orgId) receipt.no = nextDeviceNo('receipt')
      else { receipt.no = String(d.settings.nextReceiptNo).padStart(5, '0'); d.settings.nextReceiptNo++ }
      for (const l of lines) touched.push(...stockForLine(d, l, storeId, { date: receipt.date, note: '#' + receipt.no, by: user.id }))
      // items brought back from an earlier receipt (exchange)
      const backBy = {}
      for (const l of lines) {
        if (!l.returnOf) continue
        const o = d.receipts.find((r) => r.id === l.returnOf.receiptId)
        const ol = o?.lines[l.returnOf.idx]
        if (ol) { ol.refundedQty = r2((ol.refundedQty || 0) + Math.abs(l.qty)); o.refunded = o.lines.every((x) => x.qty < 0 || (x.refundedQty || 0) >= x.qty) }
        if (o) backBy[o.id] = r2((backBy[o.id] || 0) + Math.abs(l.net))
      }
      // the returned value counts against what the customer paid on that receipt; its points are taken back
      for (const [id, amount] of Object.entries(backBy)) {
        const o = d.receipts.find((r) => r.id === id)
        const pts = pointsForRefund(o, amount, o.refunded)
        applyRefundPoints(d, o, pts)
        addRefunded(d, id, amount)
      }
      // returns without a receipt are the riskiest refunds: they go in the void log (M11)
      const noRec = lines.filter((l) => l.qty < 0 && !l.returnOf)
      if (noRec.length) logAudit(d, { type: 'return_no_receipt', storeId, employeeId: user.id, detail: `#${receipt.no}: ` + noRec.map((l) => `${Math.abs(l.qty)} × ${l.name}`).join(', '), amount: r2(noRec.reduce((a, l) => a + l.net, 0)) })
      if (ticket.customerId) {
        const c = d.customers.find((x) => x.id === ticket.customerId)
        if (c) { c.points = Math.max(0, c.points - (ticket.pointsRedeemedPts || 0) + pointsEarned); c.visits++; c.spent = r2(c.spent + receipt.total); c.lastVisit = receipt.date }
      }
      // credit (hutang) / prepaid part of the payment goes on the customer's account
      const owed = r2(payments.filter((p) => p.type === CREDIT).reduce((a, p) => a + p.amount, 0))
      if (owed !== 0 && ticket.customerId) { addCredit(d, { customerId: ticket.customerId, type: 'charge', amount: owed, receiptId: receipt.id, receiptNo: receipt.no, storeId, employeeId: user.id }); receipt.creditBalance = balanceOf(d, ticket.customerId) }
      // gift vouchers used
      for (const p of payments) if (p.voucherId) addVoucherTx(d, { voucherId: p.voucherId, amount: -p.amount, receiptId: receipt.id, receiptNo: receipt.no, storeId, employeeId: user.id })
      if (ticket.openId) d.openTickets = d.openTickets.filter((t) => t.id !== ticket.openId)
      d.receipts.push(receipt)
      return d
    })
    setTimeout(() => {
      const now = window.__smDb?.() || db
      lowStockAlert(now, touched, storeId)
      if (receipt.total < 0) notify(now, 'refunds', `↩️ Exchange at ${storeName(now, storeId)}: ${now.settings.currency} ${Math.abs(receipt.total).toFixed(2)} given back by ${user.name} (#${receipt.no})`)
    }, 50)
    return receipt
  }, [setDb, user, db, currentShift, storeId, cloud.cfg?.orgId, training])

  // exchange: returned items go into the sales ticket as RETURN lines
  const startExchange = (rec, qtys) => {
    const lines = rec.lines.map((l, idx) => ({ l, idx, q: Number(qtys[idx]) || 0 })).filter((x) => x.q > 0 && x.l.qty > 0).map(({ l, idx, q }) => ({
      key: uid(), itemId: l.itemId, name: l.name, price: r2((l.net ?? l.gross) / l.qty), qty: -q, discountIds: [], taxIds: [], cost: l.cost, noPromo: true,
      returnOf: { receiptId: rec.id, idx, no: rec.no }, maxQty: r2(l.qty - (l.refundedQty || 0)),
      ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}),
    }))
    if (!lines.length) return
    // never give back more than is left of what the customer paid on that receipt (H2)
    const over = r2(lines.reduce((a, l) => a + l.price * -l.qty, 0) - refundableLeft(db, rec))
    if (over > 0) { const last = lines[lines.length - 1]; last.price = Math.max(0, r2((last.price * -last.qty - over) / -last.qty)) }
    let t = loadDraft(storeId) || emptyTicket()
    if (!t.lines.length && !t.log?.length) t = withLog(t, user, { type: 'create' })
    t.lines = [...t.lines.filter((x) => !(x.returnOf && x.returnOf.receiptId === rec.id)), ...lines.map((l) => ({ ...l, addedBy: user.id, addedAt: Date.now() }))]
    t = withLogs(t, user, lines.map((l) => ({ type: 'return', name: l.name, qty: l.qty, fromNo: rec.no })))
    if (!t.customerId && rec.customerId) t.customerId = rec.customerId
    saveDraft(storeId, t)
    setView('pos')
    toast('Now scan the new items — the returned items are already on the ticket')
  }

  if (wasRemoved()) return <RemovedScreen />
  if (!db) return <div className="splash">Loading Sini Mart…</div>
  const cloudModal = cloudOpen && <Modal title="Connect this device to the cloud" onClose={() => setCloudOpen(false)}><CloudSync db={db} cloud={cloud} app="pos" storeId={storeId} onDone={() => setCloudOpen(false)} /></Modal>
  // a new device first chooses which shop it belongs to
  if (!storeId || !db.stores.some((x) => x.id === storeId)) return <><StorePicker db={db} stores={db.stores} onPick={setStoreId}
    footer={!cloud.cfg?.orgId && <button className="btn ghost block" onClick={() => setCloudOpen(true)}>Connect this device to Sini Mart cloud first</button>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  if (clock) return <><ClockInOut db={db} setDb={setDb} storeId={storeId} onDone={() => setClock(false)} /><ToastHost /></>
  if (!user) return <><Login db={db} setDb={setDb} appName={'POS' + (storeId ? ' · ' + storeName(db, storeId) : '')} allow={(u) => roleOf(db, u).pos} denyMsg="This role can't use the POS"
    onLogin={(u) => { setUser(u); setView('pos') }}
    footer={<>
      {!cloud.cfg?.orgId && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>Connect to cloud</button>}
      {db.settings.timeClockEnabled && <button className="btn block" style={{ marginTop: 14 }} onClick={() => setClock(true)}><Timer size={18} />Clock in / out</button>}
      {training && <div className="training-bar" style={{ marginTop: 14, borderRadius: 8 }}><GraduationCap size={16} />Training mode is on</div>}
      {db.settings.demo && <div className="muted small" style={{ marginTop: 14 }}>Demo PINs — Owner 1234 · Manager 2222 · Cashier 1111</div>}
    </>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  const myStores = userStores(db, user)
  if (!myStores.some((s) => s.id === storeId)) return <><StorePicker db={db} stores={myStores} onPick={setStoreId} title={`${user.name} doesn't work at ${storeName(db, storeId)}. Switch this device to:`} /><ToastHost /></>

  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const nav = [['pos', 'Sales', ShoppingBasket], ['receipts', 'Receipts', ReceiptText], ['pricecheck', 'Price check', ScanSearch], ['shift', 'Shift', Clock, 'pos.shift'], ['receive', 'Receive stock', ScanLine, 'pos.receiveStock'], ['labels', 'Price tags', Tags, 'pos.labels'], ['voids', 'Void log', ShieldAlert, 'pos.viewAllReceipts'], ['device', 'Printer & display', Printer]]
    .filter((n) => !n[3] || can(db, user, n[3]))
  const title = nav.find((n) => n[0] === view)?.[1]
  const props = { db, setDb, user, isManager, posMode: true }
  return (
    <StoreCtx.Provider value={{ storeId, setStoreId }}>
    <div className="app">
      {view === 'pos'
        ? <POS db={db} setDb={setDb} user={user} openDrawer={() => setDrawer(true)} completeSale={completeSale} currentShift={currentShift} goShift={() => setView('shift')} training={training} />
        : <>
          {training && <div className="training-bar"><GraduationCap size={16} />TRAINING MODE</div>}
          <div className="topbar">
            <button className="iconbtn" onClick={() => setDrawer(true)} aria-label="Menu"><Menu size={24} /></button>
            <div className="title">{title}</div>
          </div>
          <main className="bo-main">
            {view === 'receipts' && <Receipts {...props} onExchange={startExchange} training={training} />}
            {view === 'pricecheck' && <PriceCheck db={db} storeId={storeId} user={user} />}
            {view === 'shift' && <Shifts {...props} />}
            {view === 'receive' && <ReceiveStock {...props} />}
            {view === 'labels' && <LabelsPage {...props} />}
            {view === 'voids' && <AuditLog {...props} />}
            {view === 'device' && <div className="card card-pad" style={{ maxWidth: 760 }}><DeviceSettings db={db} pos /></div>}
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
              {can(db, user, 'pos.vouchers') && <button onClick={() => { setDrawer(false); setVoucher(true) }}><Gift size={22} />Sell gift voucher</button>}
              {(training || can(db, user, 'pos.training')) && <button onClick={async () => { setDrawer(false); if (training || await askConfirm('Turn on training mode? Sales are not saved, stock does not change and the drawer does not open. Use it to teach new cashiers.')) setTraining(!training) }}><GraduationCap size={22} />{training ? 'Turn training mode off' : 'Training mode'}</button>}
              {myStores.length > 1 && <button onClick={() => { setDrawer(false); setUser(null); setStoreIdRaw(null) }}><Store size={22} />Change shop</button>}
              {canBackOffice(db, user) && <a className="navlink" href="./backoffice.html" target="_blank" rel="noopener"><button tabIndex={-1}><ExternalLink size={22} />Open Back Office</button></a>}
              {!cloud.cfg?.orgId && roleOf(db, user).fixed && <button onClick={() => { setDrawer(false); setCloudOpen(true) }}><Store size={22} />Connect to cloud</button>}
              <button onClick={() => { setDrawer(false); setUser(null) }}><Lock size={22} />Lock / switch user</button>
            </nav>
            <div className="muted small" style={{ padding: 16 }}>Sini Mart POS · {cloud.cfg?.orgId ? 'synced with the cloud' : 'data saved on this device'}</div>
          </aside>
        </>
      )}
      {voucher && <SellVoucher db={db} setDb={setDb} user={user} storeId={storeId} training={training} onClose={() => setVoucher(false)} />}
      {cloudModal}
      <ToastHost /><PrintHost /><ConfirmHost />
    </div>
    </StoreCtx.Provider>
  )
}
