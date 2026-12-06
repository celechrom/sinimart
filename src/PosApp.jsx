// Sini Mart POS — the counter app (sales, receipts, shift, receive stock)
import { useCameraScanning } from './Scanner'
import { useCallback, useEffect, useState } from 'react'
import { MessageCircle, ShoppingBasket, ReceiptText, Clock, ScanLine, Lock, Menu, ExternalLink, Store, Timer, Tags, Printer, ShieldAlert, ScanSearch, Gift, GraduationCap, ShieldCheck, Cloud, X } from 'lucide-react'
import { askManagerPin, ManagerPinHost, ReasonHost } from './ManagerPin'
import { LangToggle } from './LangToggle'
import { UpdateBanner, Outdated } from './Update'
import { BUILD_TIME, minBuildOf, noteBuild, isOutdated, versionText } from './channel'
import { uid, buildReceipt, r2, takeReceiptNo } from './lib'
import { ToastHost, PrintHost, ConfirmHost, toast } from './ui'
import { useSharedDb } from './useSharedDb'
import Login from './Login'
import POS, { loadDraft, saveDraft, emptyTicket } from './POS'
import { Receipts, Shifts } from './BackOffice'
import ReceiveStock from './Receive'
import { HelpBox } from './AiTools'
import mascot from './assets/mascot.png'
import { can, canBackOffice, roleOf, userStores, storeName, lockMinutes } from './model'
import { StoreCtx, StorePicker, loadDeviceStore, saveDeviceStore } from './store'
import { ClockInOut } from './TimeClock'
import { LabelsPage } from './Labels'
import { DeviceSettings } from './Devices'
import { AuditLog } from './RetailScreens'
import { CloudSync, SyncDot } from './Cloud'
import { nextDeviceNo } from './cloud'
import { CREDIT } from './Payment'
import { addCredit, balanceOf, logAudit } from './retail'
import { lineCost, stockForLine, levelsOf, addVoucherTx, lowStockAlert, notify, tellSyncStalled } from './extras'
import { latestDb, paymentOpen } from './live'
import { PriceCheck } from './PosExtras'
import { withLog, withLogs } from './TicketLog'
import { refundableLeft, pointsForRefund, applyRefundPoints, addRefunded, returnCredit } from './refunds'
import { SellVoucher } from './Vouchers'
import { Modal } from './ui'
import { useDeviceHeartbeat, wasRemoved, RemovedScreen } from './Setup'
import { useSessionUser } from './session'
import { isCashPay } from './payKinds'

const TRAIN = 'sinimart-training'

export default function PosApp() {
  const [db, setDb, cloud] = useSharedDb('pos', { say: toast, onStalled: (s) => tellSyncStalled('pos', s) })
  const [cloudOpen, setCloudOpen] = useState(false)
  const [user, setUser] = useSessionUser(db, 'pos')
  const [view, setView] = useState('pos')
  const [drawer, setDrawer] = useState(false)
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('pos'))
  const [clock, setClock] = useState(false)
  const [voucher, setVoucher] = useState(false)
  const [shopPick, setShopPick] = useState(null)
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

  // H1 (round 4): this build is the newest the data has seen → record it; an older build is stopped below
  useEffect(() => { if (db && BUILD_TIME > minBuildOf(db)) setDb((d) => { noteBuild(d); return d }) }, [!!db]) // eslint-disable-line react-hooks/exhaustive-deps
  useDeviceHeartbeat(db, setDb, cloud, 'pos', storeId)
  useCameraScanning(db)
  // lock the POS after a few idle minutes (never in the middle of a payment)
  useEffect(() => {
    const min = lockMinutes(db?.settings)
    if (!user || !min) return
    let last = Date.now()
    const bump = () => { last = Date.now() }
    const evs = ['pointerdown', 'keydown', 'touchstart', 'wheel']
    evs.forEach((e) => window.addEventListener(e, bump, true))
    const t = setInterval(() => { if (Date.now() - last > min * 60000 && !paymentOpen()) { setUser(null); setDrawer(false) } }, 10000)
    return () => { evs.forEach((e) => window.removeEventListener(e, bump, true)); clearInterval(t) }
  }, [user, db?.settings.autoLockMin])

  const completeSale = useCallback(({ ticket, calc, payments, rounding, change, pointsEarned }) => {
    const lines = calc.lines.map((l) => ({ ...l, cost: lineCost(db, l) }))
    // H2: only the points this bill actually used are taken from the customer
    const pv = Number(db.settings.pointValue) || 0.01
    const ptsUsed = Math.min(ticket.pointsRedeemedPts || 0, Math.ceil((calc.pointsUsed || 0) / pv - 1e-9))
    const level = levelsOf(db).find((x) => x.id === ticket.priceLevelId)
    const receipt = buildReceipt({
      no: db.settings.nextReceiptNo, date: Date.now(), lines, calc, discountIds: ticket.discountIds,
      customerId: ticket.customerId, employeeId: user.id, payments, rounding, change, pointsEarned,
      pointsRedeemed: ptsUsed, ticketName: ticket.name, shiftId: currentShift?.id, storeId,
      extra: { ...(ticket.ageOk ? { ageChecked: true } : {}), ...(level ? { priceLevel: level.name } : {}), ...(lines.some((l) => l.qty < 0) ? { exchange: true } : {}),
        // ticket history (staff only): who started it, added items, took payment
        log: [...(ticket.log || []), { at: Date.now(), by: user.id, type: 'pay', total: r2(calc.total + (rounding || 0)), payments: payments.map((p) => ({ type: p.type, amount: p.amount })) }] },
    })
    // training: nothing is saved, stock and cash don't change
    if (training) { receipt.no = 'TRAINING'; receipt.training = true; return receipt }
    if (ticket.returnReason) receipt.returnReason = ticket.returnReason
    let touched = []
    setDb((d) => {
      // receipt number taken from the freshest copy (back office may have issued refunds)
      if (cloud.cfg?.orgId) receipt.no = nextDeviceNo('receipt')
      else receipt.no = takeReceiptNo(d)
      for (const l of lines) {
        // M2 (round 4): faulty / expired returns go to the Damaged list, not back on the shelf
        if (l.qty < 0 && l.damaged) { d.damaged = d.damaged || []; d.damaged.push({ id: uid('dm_'), at: receipt.date, itemId: l.itemId, storeId, qty: Math.abs(l.qty * (l.unitQty || 1)), reason: ticket.returnReason || 'Damaged', receiptNo: receipt.no, by: user.id }); d.stockMoves.push({ id: uid('m_'), date: receipt.date, itemId: l.itemId, storeId, qty: 0, reason: 'Returned damaged (kept apart)', note: '#' + receipt.no + ' · ' + Math.abs(l.qty) + ' pcs', by: user.id }); continue }
        touched.push(...stockForLine(d, l, storeId, { date: receipt.date, note: '#' + receipt.no, by: user.id }))
      }
      // H2 (round 4): a big manual discount is written in the Void log
      if (ticket.discountBy) logAudit(d, { type: 'big_discount', storeId, employeeId: user.id, detail: `#${receipt.no}: ${d.settings.currency} ${ticket.discountOk.toFixed(2)} off (${ticket.discountPct}%)` + (ticket.discountBy !== user.id ? ` — approved by ${d.employees.find((e) => e.id === ticket.discountBy)?.name || '?'}` : ''), amount: ticket.discountOk })
      // items brought back from an earlier receipt (exchange)
      const backBy = {}
      for (const l of lines) {
        if (!l.returnOf) continue
        const o = d.receipts.find((r) => r.id === l.returnOf.receiptId)
        const ol = o?.lines[l.returnOf.idx]
        if (ol) { ol.refundedNet = r2((ol.refundedNet ?? (ol.net ?? ol.gross) * (ol.refundedQty || 0) / ol.qty) + Math.abs(l.price * l.qty)); ol.refundedQty = r2((ol.refundedQty || 0) + Math.abs(l.qty)); o.refunded = o.lines.every((x) => x.qty < 0 || (x.refundedQty || 0) >= x.qty) }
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
      if (noRec.length) logAudit(d, { type: 'return_no_receipt', storeId, employeeId: user.id, detail: `#${receipt.no}: ` + noRec.map((l) => `${Math.abs(l.qty)} × ${l.name}`).join(', ') + (ticket.returnReason ? ` — ${ticket.returnReason}` : '') + (ticket.returnApprovedBy && ticket.returnApprovedBy !== user.id ? ` (approved by ${d.employees.find((e) => e.id === ticket.returnApprovedBy)?.name || '?'})` : ''), amount: r2(noRec.reduce((a, l) => a + l.net, 0)) })
      // round 5: takings by card / QR / e-wallet while no shift is open are listed for the owner
      if (!d.shifts.some((x) => !x.closedAt && x.storeId === storeId)) { const nc = r2(payments.filter((p) => p.type !== CREDIT && !isCashPay(d.settings, p.type)).reduce((a, p) => a + p.amount, 0)); if (nc > 0) logAudit(d, { type: 'no_shift_sale', storeId, employeeId: user.id, detail: `#${receipt.no}: non-cash takings with no shift open`, amount: nc }) }
      if (ticket.customerId) {
        const c = d.customers.find((x) => x.id === ticket.customerId)
        if (c) { c.points = Math.max(0, c.points - ptsUsed + pointsEarned); c.visits++; c.spent = r2(c.spent + receipt.total); c.lastVisit = receipt.date }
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
    setTimeout(() => { // after the sale screen is shown
      const now = latestDb() || db
      lowStockAlert(now, touched, storeId)
      if (ticket.discountBy) notify(now, 'approvals', `🏷️ Big discount at ${storeName(now, storeId)}: ${now.settings.currency} ${ticket.discountOk.toFixed(2)} off (${ticket.discountPct}%) on #${receipt.no} by ${user.name}${ticket.discountBy !== user.id ? ', approved by ' + (now.employees.find((e) => e.id === ticket.discountBy)?.name || '?') : ''}`)
      if (receipt.total < 0) notify(now, 'refunds', `↩️ Exchange at ${storeName(now, storeId)}: ${now.settings.currency} ${Math.abs(receipt.total).toFixed(2)} given back by ${user.name} (#${receipt.no})`)
    }, 0)
    return receipt
  }, [setDb, user, db, currentShift, storeId, cloud.cfg?.orgId, training])

  // exchange: returned items go into the sales ticket as RETURN lines
  const startExchange = (rec, qtys) => {
    const lines = rec.lines.map((l, idx) => ({ l, idx, q: Number(qtys[idx]) || 0 })).filter((x) => x.q > 0 && x.l.qty > 0).map(({ l, idx, q }) => ({
      key: uid(), itemId: l.itemId, name: l.name, price: r2(returnCredit(db, l, q) / q), qty: -q, discountIds: [], taxIds: [], cost: l.cost, noPromo: true,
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
    t = withLogs(t, user, lines.map((l) => ({ type: 'return', key: l.key, name: l.name, qty: l.qty, fromNo: rec.no })))
    if (!t.customerId && rec.customerId) t.customerId = rec.customerId
    saveDraft(storeId, t)
    setView('pos')
    toast('Now scan the new items — the returned items are already on the ticket')
  }

  if (wasRemoved()) return <RemovedScreen />
  if (!db) return <div className="splash">Loading Sini Mart…</div>
  // a till on an older build than the shop already uses does not sell until it is updated
  if (isOutdated(db)) return <Outdated pos />
  const cloudModal = cloudOpen && <Modal title="Connect this device to the cloud" onClose={() => setCloudOpen(false)}><CloudSync db={db} cloud={cloud} app="pos" storeId={storeId} onDone={() => setCloudOpen(false)} /></Modal>
  // a new device first chooses which shop it belongs to
  if (!storeId || !db.stores.some((x) => x.id === storeId)) return <><StorePicker db={db} stores={db.stores} onPick={setStoreId}
    footer={!cloud.cfg?.orgId && <button className="btn ghost block" onClick={() => setCloudOpen(true)}>Connect this device to Sini Mart cloud first</button>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  if (clock) return <><ClockInOut db={db} setDb={setDb} storeId={storeId} onDone={() => setClock(false)} /><ToastHost /></>
  if (!user) return <><Login db={db} setDb={setDb} top={<div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 8px' }}><LangToggle compact /></div>} appName={'POS' + (storeId ? ' · ' + storeName(db, storeId) : '')} allow={(u) => roleOf(db, u).pos} denyMsg="This role can't use the POS"
    onLogin={(u) => { setUser(u); setView('pos') }}
    footer={<>
      {!cloud.cfg?.orgId && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>Connect to cloud</button>}
      {db.settings.timeClockEnabled && <button className="btn block" style={{ marginTop: 14 }} onClick={() => setClock(true)}><Timer size={18} />Clock in / out</button>}
      {training && <div className="training-bar" style={{ marginTop: 14, borderRadius: 8 }}><GraduationCap size={16} />Training mode is on</div>}
      {db.settings.demo && <div className="muted small" style={{ marginTop: 14 }}>Demo PINs — Owner 1234 · Manager 2222 · Cashier 1111</div>}
    </>} />{cloudModal}<ToastHost /><ConfirmHost /></>
  const myStores = userStores(db, user)
  if (!myStores.some((s) => s.id === storeId)) return <><StorePicker db={db} stores={myStores} onPick={setStoreId} title={`${user.name} doesn't work at ${storeName(db, storeId)}. Switch this device to:`} /><ToastHost /></>

  // cashiers and managers use the POS only while a shift is open in this shop; the owner always can
  const needShift = db.settings.requireShift !== false && !roleOf(db, user).fixed && !currentShift && !training
  if (needShift) return (
    <StoreCtx.Provider value={{ storeId, setStoreId }}>
      <div className="app">
        <div className="topbar">
          <div className="title">Open the shift</div>
          <button className="btn sm" style={{ background: 'transparent', color: '#fff', borderColor: 'rgba(255,255,255,.6)' }} onClick={() => setUser(null)}><Lock size={16} />Lock</button>
        </div>
        <main className="bo-main">
          <div className="rv-warn" style={{ maxWidth: 620 }}><Clock size={16} /><span>{`No shift is open at ${storeName(db, storeId)}.`}</span> <span>{can(db, user, 'pos.shift') ? 'Count the cash in the drawer and open the shift to start selling.' : 'Ask a manager or the owner to open the shift.'}</span></div>
          {can(db, user, 'pos.shift') && <Shifts db={db} setDb={setDb} user={user} isManager={isManager} posMode training={training} />}
        </main>
      </div>
      <ToastHost /><PrintHost /><ConfirmHost /><ManagerPinHost /><ReasonHost /><UpdateBanner />
    </StoreCtx.Provider>
  )

  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const nav = [['pos', 'Sales', ShoppingBasket], ['receipts', 'Receipts', ReceiptText], ['pricecheck', 'Price check', ScanSearch], ['shift', 'Shift', Clock, 'pos.shift'], ['receive', 'Receive stock', ScanLine, 'pos.receiveStock'], ['labels', 'Price tags', Tags, 'pos.labels'], ['voids', 'Void log', ShieldAlert, 'pos.viewAllReceipts'], ['help', 'Help', MessageCircle], ['device', 'Printer & display', Printer]]
    .filter((n) => !n[3] || can(db, user, n[3]))
  const title = nav.find((n) => n[0] === view)?.[1]
  const props = { db, setDb, user, isManager, posMode: true, cloud }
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
            {view === 'shift' && <Shifts {...props} training={training} />}
            {view === 'receive' && <ReceiveStock {...props} />}
            {view === 'labels' && <LabelsPage {...props} />}
            {view === 'voids' && <AuditLog {...props} />}
            {view === 'help' && <HelpBox {...props} />}
            {view === 'device' && <div className="card card-pad" style={{ maxWidth: 760 }}><DeviceSettings db={db} pos /></div>}
          </main>
        </>}
      {drawer && (
        <>
          <div className="scrim" onClick={() => setDrawer(false)} />
          <aside className="drawer">
            <div className="drawer-head">
              <img src={mascot} alt="" />
              <div className="grow clip"><b className="clip">{storeName(db, storeId)}</b><span className="small clip">{user.name} · {roleOf(db, user).name}</span></div>
              <SyncDot cloud={cloud} />
            </div>
            <div className="drawer-lang"><LangToggle compact /></div>
            <nav>
              {nav.map(([k, label, Ic]) => (
                <button key={k} className={view === k ? 'active' : ''} onClick={() => { setView(k); setDrawer(false) }}><Ic size={22} />{label}{k === 'receive' && pending > 0 && isManager && <span className="nav-count">{pending}</span>}</button>
              ))}
              <button onClick={() => { setDrawer(false); setUser(null) }}><Lock size={22} />Lock / switch user</button>
              {can(db, user, 'pos.vouchers') && <button onClick={() => { setDrawer(false); setVoucher(true) }}><Gift size={22} />Sell gift voucher</button>}
              {canBackOffice(db, user) && <a className="navlink" href="./backoffice.html" target="_blank" rel="noopener"><button tabIndex={-1}><ExternalLink size={22} />Open Back Office</button></a>}
              <hr />
              <div className="nav-group"><ShieldCheck size={14} />Manager (PIN needed)</div>
              <button onClick={async () => {
                setDrawer(false)
                if (training) { setTraining(false); return }
                const ok = await askManagerPin({ db, title: 'Training mode', why: 'Sales are not saved, stock does not change and the drawer does not open. Use it to teach new cashiers.', need: (e) => can(db, e, 'pos.training') })
                if (ok) setTraining(true)
              }}><GraduationCap size={22} />{training ? 'Turn training mode off' : 'Training mode'}</button>
              {db.stores.length > 1 && <button onClick={async () => {
                setDrawer(false)
                const by = await askManagerPin({ db, title: 'Change shop', why: `This till belongs to ${storeName(db, storeId)}. Changing it moves the till to another shop.` })
                if (by) setShopPick({ by })
              }}><Store size={22} />Change shop</button>}
              {!cloud.cfg?.orgId && <button onClick={async () => { setDrawer(false); const by = await askManagerPin({ db, title: 'Connect to cloud', need: (e) => roleOf(db, e).fixed, why: 'Owner only.' }); if (by) setCloudOpen(true) }}><Cloud size={22} />Connect to cloud</button>}
            </nav>
            <div className="muted small" style={{ padding: '16px 16px 4px' }}>Sini Mart POS · {cloud.cfg?.orgId ? 'synced with the cloud' : 'data saved on this device'}</div>
            <div className="muted small drawer-ver">Build: {versionText()}</div>
          </aside>
        </>
      )}
      {shopPick && <ChangeShop db={db} storeId={storeId} by={shopPick.by} onCancel={() => setShopPick(null)} onPick={(to) => {
        const from = storeId
        setDb((d) => { logAudit(d, { type: 'change_shop', storeId: from, employeeId: shopPick.by.id, detail: `${storeName(d, from)} → ${storeName(d, to)} (approved by ${shopPick.by.name})`, amount: 0 }); return d })
        notify(db, 'pinFail', `🏪 A till was moved from ${storeName(db, from)} to ${storeName(db, to)} by ${shopPick.by.name}`)
        setShopPick(null); setUser(null); setStoreId(to)
      }} />}
      {voucher && <SellVoucher db={db} setDb={setDb} user={user} storeId={storeId} training={training} onClose={() => setVoucher(false)} />}
      {cloudModal}
      <ToastHost /><PrintHost /><ConfirmHost /><ManagerPinHost /><ReasonHost /><UpdateBanner />
    </div>
    </StoreCtx.Provider>
  )
}

// Moving a till to another shop: manager PIN first (asked before this opens), current shop shown,
// Cancel, and blocked while this shop still has an open shift, parked tickets or a ticket in progress.
function ChangeShop({ db, storeId, by, onPick, onCancel }) {
  const shift = db.shifts.find((x) => !x.closedAt && x.storeId === storeId)
  const parked = db.openTickets.filter((t) => (t.storeId || storeId) === storeId)
  const draft = loadDraft(storeId)
  const blockers = [
    shift && `The shift at ${storeName(db, storeId)} is still open — close it first (Shift → Close shift).`,
    parked.length > 0 && `${parked.length} parked ticket${parked.length === 1 ? '' : 's'} at ${storeName(db, storeId)} — finish or delete ${parked.length === 1 ? 'it' : 'them'} first.`,
    draft?.lines?.length > 0 && `The ticket on the sales screen has ${draft.lines.length} item${draft.lines.length === 1 ? '' : 's'} — charge, save or clear it first.`,
  ].filter(Boolean)
  return (
    <Modal title="Change shop" onClose={onCancel} footer={<button className="btn" onClick={onCancel}><X size={16} />Cancel</button>}>
      <div className="small" style={{ marginBottom: 10 }}>This till is now at <b>{storeName(db, storeId)}</b>. Approved by {by.name}.</div>
      {blockers.length > 0 && <div className="rv-warn red" style={{ alignItems: 'flex-start' }}><div>{blockers.map((b) => <div key={b}>• {b}</div>)}</div></div>}
      <div className="shop-pick">{db.stores.map((st) => st.id === storeId
        ? <button key={st.id} className="btn cur" disabled><Store size={18} />{st.name} <span className="badge">current</span></button>
        : <button key={st.id} className="btn" disabled={blockers.length > 0} onClick={() => onPick(st.id)}><Store size={18} />Move this till to {st.name}</button>)}</div>
    </Modal>
  )
}
