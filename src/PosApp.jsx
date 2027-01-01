// Sini Mart POS — the counter app (sales, receipts, shift, receive stock)
import { useCameraScanning } from './devices/Scanner'
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import {
  MessageCircle,
  Package,
  ShoppingBasket,
  ReceiptText,
  Clock,
  ScanLine,
  Lock,
  Menu,
  ExternalLink,
  Store,
  Timer,
  Tags,
  Printer,
  ShieldAlert,
  ScanSearch,
  Gift,
  GraduationCap,
  ShieldCheck,
  Cloud,
  X,
  Truck,
} from 'lucide-react'
import { askManagerPin, ManagerPinHost, ReasonHost } from './staff/ManagerPin'
import { LangToggle } from './core/LangToggle'
import { UpdateBanner, Outdated } from './core/Update'
import { BUILD_TIME, minBuildOf, noteBuild, isOutdated, versionText } from './core/channel'
import { uid, r2 } from './core/format'
import { buildReceipt, takeReceiptNo } from './sales/ticket'
import { recordPartPayment } from './sales/ticketPayments'
import { ToastHost, PrintHost, ConfirmHost, toast, Modal } from './core/ui'
import { trapTab } from './core/focus'
import { useSharedDb } from './core/useSharedDb'
import Login from './staff/Login'
import POS from './sales/POS'
import { Shifts } from './money/Shifts'
import { Receipts } from './sales/Receipts'
import ReceiveStock from './stock/Receive'
import { Transfers } from './stock/Transfers'
import { Items } from './items/Items'
import mascot from './assets/mascot.png'
import { StoreCtx, StorePicker, loadDeviceStore, saveDeviceStore } from './core/store'
import { ClockInOut } from './staff/TimeClock'
import { LabelsPage } from './items/Labels'
import { DeviceSettings } from './devices/Devices'
import { AuditLog } from './reports/AuditLog'
import { CloudSync, SyncDot, SignedOutBar, isSignedOut } from './settings/Cloud'
import { nextDeviceNo } from './core/cloud'
import { logAudit } from './core/audit'
import { useActor } from './core/useActor'
import { lowStockAlert, notify, tellSyncStalled } from './core/alerts'
import { levelsOf } from './items/catalog'
import { lineCost } from './stock/stockRules'
import { latestDb, paymentOpen } from './core/live'
import { PriceCheck } from './sales/PosExtras'
import { refundableLeft, returnCredit } from './sales/refunds'
import { SellVoucher } from './money/Vouchers'
import { useSessionUser } from './core/session'
import { recordSale, mustOpenShift } from './money/money'
import { openShiftOf } from './core/shifts'
import { loadDraft, saveDraft, emptyTicket } from './sales/ticketDraft'
import { HelpBox } from './ai/HelpBox'
import { useDeviceHeartbeat, deviceShop, wasRemoved } from './settings/thisDevice'
import { RemovedScreen } from './settings/RemovedScreen'
import { userStores, storeName } from './core/shops'
import { can, posBackOffice, roleOf, lockMinutes } from './core/perms'
import { withLog, withLogs } from './sales/ticketEvents'

const TRAIN = 'sinimart-training'

// the headings in the menu: each stands before the page it names
const MENU_GROUPS = { pos: 'Selling', items: 'Stock', voids: 'More' }
export default function PosApp() {
  const [db, setDb, cloud] = useSharedDb('pos', { say: toast, onStalled: (s) => tellSyncStalled('pos', s) })
  const [cloudOpen, setCloudOpen] = useState(false)
  const [user, setUser] = useSessionUser(db, 'pos')
  const [view, setView] = useState('pos')
  const [drawer, setDrawer] = useState(false)
  const drawerRef = useRef(null)
  useEffect(() => {
    if (!drawer) return
    const back = document.activeElement
    drawerRef.current?.querySelector('nav button')?.focus({ preventScroll: true })
    const k = (e) => {
      if (document.querySelector('.modal-wrap')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        setDrawer(false)
      } else trapTab(e, drawerRef.current)
    }
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('keydown', k)
      setTimeout(() => {
        const a = document.activeElement
        if (back?.isConnected && (!a || a === document.body || !a.isConnected)) back.focus({ preventScroll: true })
      }, 0)
    }
  }, [drawer])
  const [storeId, setStoreIdRaw] = useState(() => loadDeviceStore('pos'))
  const [clock, setClock] = useState(false)
  const [voucher, setVoucher] = useState(false)
  const [shopPick, setShopPick] = useState(null)
  const [training, setTrainingRaw] = useState(() => {
    try {
      return sessionStorage.getItem(TRAIN) === '1'
    } catch {
      return false
    }
  })
  const setStoreId = (id) => {
    setStoreIdRaw(id)
    saveDeviceStore('pos', id)
  }
  useActor(user, 'pos', storeId, setDb)
  const isManager = !!user && can(db, user, 'bo.approveStock')
  const currentShift = db ? openShiftOf(db, storeId) : null

  const setTraining = (on) => {
    setTrainingRaw(on)
    try {
      if (on) sessionStorage.setItem(TRAIN, '1')
      else sessionStorage.removeItem(TRAIN)
    } catch {
      /* */
    }
    setDb((d) => {
      logAudit(d, {
        type: on ? 'training_on' : 'training_off',
        storeId,
        employeeId: user.id,
        detail: on ? 'Training mode on' : 'Training mode off',
        amount: 0,
      })
      return d
    })
    if (on) notify(db, 'noSale', `🎓 Training mode turned on at ${storeName(db, storeId)} by ${user.name}`)
    toast(on ? 'Training mode on — nothing is saved' : 'Training mode off')
  }

  // this build is the newest the data has seen → record it; an older build is stopped below
  useEffect(() => {
    if (db && BUILD_TIME > minBuildOf(db))
      setDb((d) => {
        noteBuild(d)
        return d
      })
  }, [!!db]) // eslint-disable-line react-hooks/exhaustive-deps
  useDeviceHeartbeat(db, setDb, cloud, 'pos', storeId)
  // the shop the owner set for this device (Back Office → Devices): a new device uses it without asking; a device in another
  // shop moves to it when nobody is signed in and nothing is open (shift, parked tickets, a half-done ticket)
  const assigned = deviceShop(db)
  const moved = useRef('')
  useEffect(() => {
    if (!assigned || assigned === storeId) return
    if (!storeId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the shop set for this device arrives with the data
      setStoreId(assigned)
      return
    }
    if (user || shopMoveBlockers(db, storeId).length || moved.current === storeId + '>' + assigned) return
    moved.current = storeId + '>' + assigned
    const from = storeId
    setDb((d) => {
      logAudit(d, {
        type: 'change_shop',
        storeId: from,
        employeeId: null,
        detail: `${storeName(d, from)} → ${storeName(d, assigned)} (shop set for this device in Back Office)`,
        amount: 0,
      })
      return d
    })
    notify(
      db,
      'pinFail',
      `🏪 A till was moved from ${storeName(db, from)} to ${storeName(db, assigned)}, as set in Back Office → Devices`,
    )
    toast(`This till now works at ${storeName(db, assigned)}`)
    setStoreId(assigned)
  }) // eslint-disable-line react-hooks/exhaustive-deps
  useCameraScanning(db)
  // lock the POS after a few idle minutes (never in the middle of a payment)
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
      if (Date.now() - last > min * 60000 && !paymentOpen()) {
        setUser(null)
        setDrawer(false)
      }
    }, 10000)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump, true))
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the timer starts again only when the person or the lock time changes
  }, [user, db?.settings.autoLockMin])

  const completeSale = useCallback(
    ({ ticket, calc, payments, rounding, change, pointsEarned }) => {
      const lines = calc.lines.map((l) => ({ ...l, cost: lineCost(db, l) }))
      // only the points this bill actually used are taken from the customer
      const pv = Number(db.settings.pointValue) || 0.01
      const ptsUsed = Math.min(ticket.pointsRedeemedPts || 0, Math.ceil((calc.pointsUsed || 0) / pv - 1e-9))
      const level = levelsOf(db).find((x) => x.id === ticket.priceLevelId)
      const receipt = buildReceipt({
        no: db.settings.nextReceiptNo,
        date: Date.now(),
        lines,
        calc,
        discountIds: ticket.discountIds,
        discountVals: ticket.discountVals,
        customerId: ticket.customerId,
        employeeId: user.id,
        payments,
        rounding,
        change,
        pointsEarned,
        pointsRedeemed: ptsUsed,
        ticketName: ticket.name,
        shiftId: currentShift?.id,
        storeId,
        extra: {
          ...(ticket.ageOk ? { ageChecked: true } : {}),
          ...(level ? { priceLevel: level.name } : {}),
          ...(lines.some((l) => l.qty < 0) ? { exchange: true } : {}),
          // ticket history (staff only): who started it, added items, took payment
          log: [
            ...(ticket.log || []),
            {
              at: Date.now(),
              by: user.id,
              type: 'pay',
              total: r2(calc.total + (rounding || 0)),
              payments: payments.map((p) => ({ type: p.type, amount: p.amount })),
            },
          ],
        },
      })
      // training: nothing is saved, stock and cash don't change
      if (training) {
        receipt.no = 'TRAINING'
        receipt.training = true
        return receipt
      }
      if (ticket.returnReason) receipt.returnReason = ticket.returnReason
      let touched = []
      const number = (d) => (cloud.cfg?.orgId ? nextDeviceNo('receipt') : takeReceiptNo(d))
      setDb((d) => {
        touched = recordSale(d, { receipt, lines, ticket, payments, ptsUsed, pointsEarned, storeId, user, number })
        return d
      })
      setTimeout(() => {
        // after the sale screen is shown
        const now = latestDb() || db
        lowStockAlert(now, touched, storeId)
        if (ticket.discountBy)
          notify(
            now,
            'approvals',
            `🏷️ Big discount at ${storeName(now, storeId)}: ${now.settings.currency} ${ticket.discountOk.toFixed(2)} off (${ticket.discountPct}%) on #${receipt.no} by ${user.name}${ticket.discountBy !== user.id ? ', approved by ' + (now.employees.find((e) => e.id === ticket.discountBy)?.name || '?') : ''}`,
          )
        if (receipt.total < 0)
          notify(
            now,
            'refunds',
            `↩️ Exchange at ${storeName(now, storeId)}: ${now.settings.currency} ${Math.abs(receipt.total).toFixed(2)} given back by ${user.name} (#${receipt.no})`,
          )
      }, 0)
      return receipt
    },
    [setDb, user, db, currentShift, storeId, cloud.cfg?.orgId, training],
  )

  // part of a saved ticket paid now: its own receipt, the sale itself is booked when the ticket is paid in full
  const completePartPayment = useCallback(
    ({ rec, payments, rounding, change }) => {
      let receipt = null
      const number = (d) => (cloud.cfg?.orgId ? nextDeviceNo('receipt') : takeReceiptNo(d))
      setDb((d) => {
        receipt = recordPartPayment(d, {
          rec,
          payments,
          rounding,
          change,
          storeId,
          user,
          number,
          shiftId: currentShift?.id,
        })
        return d
      })
      return receipt
    },
    [setDb, user, currentShift, storeId, cloud.cfg?.orgId],
  )

  // exchange: returned items go into the sales ticket as RETURN lines
  const startExchange = (rec, qtys) => {
    const lines = rec.lines
      .map((l, idx) => ({ l, idx, q: Number(qtys[idx]) || 0 }))
      .filter((x) => x.q > 0 && x.l.qty > 0)
      .map(({ l, idx, q }) => ({
        key: uid(),
        itemId: l.itemId,
        name: l.name,
        price: r2(returnCredit(db, l, q) / q),
        qty: -q,
        discountIds: [],
        taxIds: [],
        cost: l.cost,
        noPromo: true,
        returnOf: { receiptId: rec.id, idx, no: rec.no },
        maxQty: r2(l.qty - (l.refundedQty || 0)),
        ...(l.unitQty > 1 ? { unitId: l.unitId, unitName: l.unitName, unitQty: l.unitQty } : {}),
      }))
    if (!lines.length) return
    // never give back more than is left of what the customer paid on that receipt
    const over = r2(lines.reduce((a, l) => a + l.price * -l.qty, 0) - refundableLeft(db, rec))
    if (over > 0) {
      const last = lines[lines.length - 1]
      last.price = Math.max(0, r2((last.price * -last.qty - over) / -last.qty))
    }
    let t = loadDraft(storeId) || emptyTicket()
    if (!t.lines.length && !t.log?.length) t = withLog(t, user, { type: 'create' })
    t.lines = [
      ...t.lines.filter((x) => !(x.returnOf && x.returnOf.receiptId === rec.id)),
      ...lines.map((l) => ({ ...l, addedBy: user.id, addedAt: Date.now() })),
    ]
    t = withLogs(
      t,
      user,
      lines.map((l) => ({ type: 'return', key: l.key, name: l.name, qty: l.qty, fromNo: rec.no })),
    )
    if (!t.customerId && rec.customerId) t.customerId = rec.customerId
    saveDraft(storeId, t)
    setView('pos')
    toast('Now scan the new items — the returned items are already on the ticket')
  }

  if (wasRemoved()) return <RemovedScreen />
  if (!db) return <div className="splash">Loading Sini Mart…</div>
  // a till on an older build than the shop already uses does not sell until it is updated
  if (isOutdated(db)) return <Outdated pos />
  const cloudModal = cloudOpen && (
    <Modal
      title={isSignedOut(cloud) ? 'Sign in to the cloud again' : 'Connect this device to the cloud'}
      onClose={() => setCloudOpen(false)}
    >
      <CloudSync db={db} cloud={cloud} app="pos" storeId={storeId} onDone={() => setCloudOpen(false)} />
    </Modal>
  )
  // signed out of the cloud: anyone can open Sign in again (it needs the owner's cloud password, and replaces nothing)
  const signInAgain = () => {
    setDrawer(false)
    setCloudOpen(true)
  }
  // a new device first chooses which shop it belongs to
  if (!storeId || !db.stores.some((x) => x.id === storeId))
    return (
      <>
        <StorePicker
          db={db}
          stores={db.stores}
          onPick={setStoreId}
          footer={
            !cloud.cfg?.orgId && (
              <button className="btn ghost block" onClick={() => setCloudOpen(true)}>
                Connect this device to Sini Mart cloud first
              </button>
            )
          }
        />
        {cloudModal}
        <ToastHost />
        <ConfirmHost />
      </>
    )
  if (clock)
    return (
      <>
        <ClockInOut db={db} setDb={setDb} storeId={storeId} onDone={() => setClock(false)} />
        <ToastHost />
      </>
    )
  if (!user)
    return (
      <>
        <Login
          db={db}
          setDb={setDb}
          cloud={cloud}
          onGetBack={() => setCloudOpen(true)}
          top={
            <div style={{ display: 'flex', justifyContent: 'center', margin: '4px 0 8px' }}>
              <LangToggle compact />
            </div>
          }
          appName={'POS' + (storeId ? ' · ' + storeName(db, storeId) : '')}
          allow={(u) => roleOf(db, u).pos}
          denyMsg="This role can't use the POS"
          onLogin={(u) => {
            setUser(u)
            setView('pos')
          }}
          footer={
            <>
              {!cloud.cfg?.orgId && (
                <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCloudOpen(true)}>
                  Connect to cloud
                </button>
              )}
              {isSignedOut(cloud) && (
                <button className="btn danger block" style={{ marginTop: 10 }} onClick={signInAgain}>
                  Signed out of the cloud: SIGN IN AGAIN
                </button>
              )}
              {db.settings.timeClockEnabled && (
                <button className="btn block" style={{ marginTop: 14 }} onClick={() => setClock(true)}>
                  <Timer size={18} />
                  Clock in / out
                </button>
              )}
              {training && (
                <div className="training-bar" style={{ marginTop: 14, borderRadius: 8 }}>
                  <GraduationCap size={16} />
                  Training mode is on
                </div>
              )}
              {db.settings.demo && (
                <div className="muted small" style={{ marginTop: 14 }}>
                  Demo PINs — Owner 1234 · Manager 2222 · Cashier 1111
                </div>
              )}
            </>
          }
        />
        {cloudModal}
        <ToastHost />
        <ConfirmHost />
      </>
    )
  const myStores = userStores(db, user)
  if (!myStores.some((s) => s.id === storeId))
    return (
      <>
        <StorePicker
          db={db}
          stores={myStores}
          onPick={setStoreId}
          title={`${user.name} doesn't work at ${storeName(db, storeId)}. Switch this device to:`}
        />
        <ToastHost />
      </>
    )

  // cashiers and managers use the POS only while a shift is open in this shop; the owner always can
  const needShift = mustOpenShift(db, user, currentShift, training)
  if (needShift)
    return (
      <StoreCtx.Provider value={{ storeId, setStoreId }}>
        <div className="app">
          <header className="topbar">
            <h1 className="title">Open the shift</h1>
            <button className="btn sm ghost" onClick={() => setUser(null)}>
              <Lock size={16} />
              Lock
            </button>
          </header>
          <main className="bo-main">
            <div className="rv-warn" style={{ maxWidth: 620 }}>
              <Clock size={16} />
              <span>{`No shift is open on this till at ${storeName(db, storeId)}.`}</span>{' '}
              <span>
                {can(db, user, 'pos.shift')
                  ? 'Count the cash in the drawer and open the shift to start selling.'
                  : 'Ask a manager or the owner to open the shift.'}
              </span>
            </div>
            {can(db, user, 'pos.shift') && (
              <Shifts db={db} setDb={setDb} user={user} isManager={isManager} posMode training={training} />
            )}
          </main>
        </div>
        <ToastHost />
        <PrintHost />
        <ConfirmHost />
        <ManagerPinHost />
        <ReasonHost />
        <UpdateBanner />
      </StoreCtx.Provider>
    )

  const pending = db.receivings.filter((r) => r.status === 'pending').length
  const incoming = db.transfers.filter(
    (t) => (t.status === 'in_transit' && t.to === storeId) || (t.status === 'requested' && t.from === storeId),
  ).length
  const props = { db, setDb, user, isManager, posMode: true, cloud }
  // [key, label, icon, permission, page] — the menu and the pages come from this one list (Sales is the till itself)
  const nav = [
    ['pos', 'Sales', ShoppingBasket, null, null],
    [
      'receipts',
      'Receipts',
      ReceiptText,
      null,
      () => <Receipts {...props} onExchange={startExchange} training={training} />,
    ],
    ['pricecheck', 'Price check', ScanSearch, null, () => <PriceCheck db={db} storeId={storeId} user={user} />],
    ['shift', 'Shift', Clock, 'pos.shift', () => <Shifts {...props} training={training} />],
    // Item list and Receive stock: everyone (a cashier's stock waits for a manager's approval)
    ['items', 'Item list', Package, null, () => <Items {...props} />],
    ['receive', 'Receive stock', ScanLine, null, () => <ReceiveStock {...props} />],
    // send stock to another shop, and receive what another shop sent (the count shows transfers on their way here)
    ['transfers', 'Transfer stock', Truck, 'pos.transfers', () => <Transfers {...props} />],
    ['labels', 'Price tags', Tags, 'pos.labels', () => <LabelsPage {...props} />],
    ['voids', 'Void log', ShieldAlert, 'pos.viewAllReceipts', () => <AuditLog {...props} />],
    ['help', 'Help', MessageCircle, null, () => <HelpBox {...props} />],
    [
      'device',
      'Printer & display',
      Printer,
      null,
      () => (
        <div className="card card-pad" style={{ maxWidth: 760 }}>
          <DeviceSettings db={db} pos />
        </div>
      ),
    ],
  ].filter((n) => !n[3] || can(db, user, n[3]))
  const page = nav.find((n) => n[0] === view)
  const title = page?.[1]
  return (
    <StoreCtx.Provider value={{ storeId, setStoreId }}>
      <div className="app">
        <SignedOutBar cloud={cloud} onSignIn={signInAgain} />
        {view === 'pos' ? (
          <POS
            db={db}
            setDb={setDb}
            user={user}
            openDrawer={() => setDrawer(true)}
            completeSale={completeSale}
            completePartPayment={completePartPayment}
            currentShift={currentShift}
            goShift={() => setView('shift')}
            training={training}
          />
        ) : (
          <>
            {training && (
              <div className="training-bar">
                <GraduationCap size={16} />
                TRAINING MODE
              </div>
            )}
            <header className="topbar">
              <button className="iconbtn" onClick={() => setDrawer(true)} aria-label="Menu">
                <Menu size={24} />
              </button>
              <h1 className="title short">{title}</h1>
              <span className="where">{storeName(db, storeId)}</span>
            </header>
            <main className="bo-main">
              {page ? page[4]() : <div className="empty">Your role can't open this page</div>}
            </main>
          </>
        )}
        {drawer && (
          <>
            <div className="scrim" onClick={() => setDrawer(false)} />
            <aside className="drawer" ref={drawerRef} role="dialog" aria-modal="true" aria-label="Menu" tabIndex={-1}>
              <div className="drawer-head">
                <img src={mascot} alt="" />
                <div className="grow clip">
                  <b className="clip">{storeName(db, storeId)}</b>
                  <span className="small clip">
                    {user.name} · {roleOf(db, user).name}
                  </span>
                </div>
                <SyncDot cloud={cloud} onSignIn={signInAgain} />
              </div>
              <div className="drawer-lang">
                <LangToggle compact />
              </div>
              <nav>
                {nav.map(([k, label, Ic]) => (
                  <Fragment key={k}>
                    {MENU_GROUPS[k] && <div className="nav-group">{MENU_GROUPS[k]}</div>}
                    <button
                      data-page={k}
                      className={view === k ? 'active' : ''}
                      onClick={() => {
                        setView(k)
                        setDrawer(false)
                      }}
                    >
                      <Ic size={22} />
                      {label}
                      {k === 'receive' && pending > 0 && isManager && <span className="nav-count">{pending}</span>}
                      {k === 'transfers' && incoming > 0 && <span className="nav-count">{incoming}</span>}
                    </button>
                  </Fragment>
                ))}
                <button
                  onClick={() => {
                    setDrawer(false)
                    setUser(null)
                  }}
                >
                  <Lock size={22} />
                  Lock / switch user
                </button>
                {can(db, user, 'pos.vouchers') && (
                  <button
                    onClick={() => {
                      setDrawer(false)
                      setVoucher(true)
                    }}
                  >
                    <Gift size={22} />
                    Sell gift voucher
                  </button>
                )}
                {posBackOffice(db, user) && (
                  <a className="navlink" href="./backoffice.html" target="_blank" rel="noopener">
                    <button tabIndex={-1}>
                      <ExternalLink size={22} />
                      Open Back Office
                    </button>
                  </a>
                )}
                {db.stores.length > 1 && (
                  <button
                    onClick={() => {
                      setDrawer(false)
                      setShopPick({ by: user })
                    }}
                  >
                    <Store size={22} />
                    Change shop
                  </button>
                )}
                <hr />
                <div className="nav-group">
                  <ShieldCheck size={14} />
                  Manager (PIN needed)
                </div>
                <button
                  onClick={async () => {
                    setDrawer(false)
                    if (training) {
                      setTraining(false)
                      return
                    }
                    const ok = await askManagerPin({
                      db,
                      title: 'Training mode',
                      why: 'Sales are not saved, stock does not change and the drawer does not open. Use it to teach new cashiers.',
                      need: (e) => can(db, e, 'pos.training'),
                    })
                    if (ok) setTraining(true)
                  }}
                >
                  <GraduationCap size={22} />
                  {training ? 'Turn training mode off' : 'Training mode'}
                </button>
                {!cloud.cfg?.orgId && (
                  <button
                    onClick={async () => {
                      setDrawer(false)
                      const by = await askManagerPin({
                        db,
                        title: 'Connect to cloud',
                        need: (e) => roleOf(db, e).fixed,
                        why: 'Owner only.',
                      })
                      if (by) setCloudOpen(true)
                    }}
                  >
                    <Cloud size={22} />
                    Connect to cloud
                  </button>
                )}
                {isSignedOut(cloud) && (
                  <button onClick={signInAgain}>
                    <Cloud size={22} />
                    Sign in to the cloud again
                  </button>
                )}
              </nav>
              <div className="muted small" style={{ padding: '16px 16px 4px' }}>
                Sini Mart POS · {cloud.cfg?.orgId ? 'synced with the cloud' : 'data saved on this device'}
              </div>
              <div className="muted small drawer-ver">Build: {versionText()}</div>
            </aside>
          </>
        )}
        {shopPick && (
          <ChangeShop
            db={db}
            storeId={storeId}
            onCancel={() => setShopPick(null)}
            onPick={(to) => {
              const from = storeId
              setDb((d) => {
                logAudit(d, {
                  type: 'change_shop',
                  storeId: from,
                  employeeId: shopPick.by.id,
                  detail: `${storeName(d, from)} → ${storeName(d, to)} (moved by ${shopPick.by.name}, no shift open)`,
                  amount: 0,
                })
                return d
              })
              notify(
                db,
                'pinFail',
                `🏪 A till was moved from ${storeName(db, from)} to ${storeName(db, to)} by ${shopPick.by.name} (no shift was open)`,
              )
              setShopPick(null)
              setUser(null)
              setStoreId(to)
            }}
          />
        )}
        {voucher && (
          <SellVoucher
            db={db}
            setDb={setDb}
            user={user}
            storeId={storeId}
            training={training}
            onClose={() => setVoucher(false)}
          />
        )}
        {cloudModal}
        <ToastHost />
        <PrintHost />
        <ConfirmHost />
        <ManagerPinHost />
        <ReasonHost />
        <UpdateBanner />
      </div>
    </StoreCtx.Provider>
  )
}

// Moving a till to another shop: anyone signed in can do it while this shop has no open shift (no manager PIN); current shop shown,
// Cancel, and blocked while this shop still has an open shift or a ticket in progress.
// Saved (parked) tickets never block: each one belongs to its shop (the shops keep hutang as saved tickets) and stays there.
// what stops this till moving to another shop: its own open shift, a ticket being rung up
function shopMoveBlockers(db, storeId) {
  const shift = openShiftOf(db, storeId)
  const draft = loadDraft(storeId)
  return [
    shift && `The shift at ${storeName(db, storeId)} is still open — close it first (Shift → Close shift).`,
    draft?.lines?.length > 0 &&
      `The ticket on the sales screen has ${draft.lines.length} item${draft.lines.length === 1 ? '' : 's'} — charge, save or clear it first.`,
  ].filter(Boolean)
}
function ChangeShop({ db, storeId, onPick, onCancel }) {
  const blockers = shopMoveBlockers(db, storeId)
  return (
    <Modal
      title="Change shop"
      onClose={onCancel}
      footer={
        <button className="btn" onClick={onCancel}>
          <X size={16} />
          Cancel
        </button>
      }
    >
      <div className="small" style={{ marginBottom: 10 }}>
        This till is now at <b>{storeName(db, storeId)}</b>.
      </div>
      {blockers.length === 0 && (
        <div className="small muted" style={{ marginBottom: 10 }}>
          No shift is open here, so it can move to another shop.
        </div>
      )}
      {blockers.length > 0 && (
        <div className="rv-warn red" style={{ alignItems: 'flex-start' }}>
          <div>
            {blockers.map((b) => (
              <div key={b}>• {b}</div>
            ))}
          </div>
        </div>
      )}
      <div className="shop-pick">
        {db.stores.map((st) =>
          st.id === storeId ? (
            <button key={st.id} className="btn cur" disabled>
              <Store size={18} />
              {st.name} <span className="badge">current</span>
            </button>
          ) : (
            <button key={st.id} className="btn" disabled={blockers.length > 0} onClick={() => onPick(st.id)}>
              <Store size={18} />
              Move this till to {st.name}
            </button>
          ),
        )}
      </div>
    </Modal>
  )
}
