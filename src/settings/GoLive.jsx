// Settings → Go live: start with the real shop (practice sales and history are cleared).
import { useState } from 'react'
import { WEAK_PINS, hashPin } from '../core/pins'
import { askConfirm, toast, Field } from '../core/ui'
import { savedNames, forget } from '../core/device'
import { skey } from '../core/channel'
import { CheckCircle2, AlertTriangle, Rocket } from 'lucide-react'
import { fmtDT } from '../core/format'
import { nameCase } from '../core/model'

// Go live
const HISTORY = [
  'receipts',
  'shifts',
  'stockMoves',
  'receivings',
  'openTickets',
  'timecards',
  'purchaseOrders',
  'transfers',
  'creditTx',
  'batches',
  'auditLog',
  'priceHistory',
  'tagQueue',
  'priceAlerts',
  'vouchers',
  'voucherTx',
  'expenses',
  'ticketHistory',
  'activityLog',
]

export function GoLive({ db, setDb, user }) {
  const demoItems = db.items.some((i) => /^i_10\d\d$/.test(i.id))
  const [o, setO] = useState({
    items: demoItems,
    people: true,
    staff: true,
    pin: '',
    name: user.name === 'Owner' ? '' : user.name,
    biz: db.settings.storeName,
  })
  const [shops, setShops] = useState(() => db.stores.map((x) => ({ ...x })))
  const [done, setDone] = useState(false)
  const pinOk = /^\d{4}$/.test(o.pin) && !WEAK_PINS.includes(o.pin)
  const go = async () => {
    if (
      !(await askConfirm(
        <>
          <b>Start fresh?</b>
          <p>
            This deletes all sales, shifts and stock history{o.items ? ', the demo items' : ''}
            {o.people ? ', demo customers, suppliers, discounts and promotions' : ''}
            {o.staff ? ' and the demo staff' : ''}. It can't be undone. Back up first if you want to keep anything.
          </p>
        </>,
        { ok: 'YES, START FRESH' },
      ))
    )
      return
    let pinHash
    try {
      pinHash = await hashPin(o.pin, user.id)
    } catch (e) {
      toast(e.message)
      return
    }
    setDb((d) => {
      for (const k of HISTORY) d[k] = []
      if (o.items) {
        d.items = []
        d.categories = []
      } else for (const i of d.items) i.stockBy = {}
      if (o.people) {
        d.customers = []
        d.suppliers = []
        d.discounts = []
        d.promotions = []
      } else
        d.customers.forEach((c) => {
          c.visits = 0
          c.spent = 0
          c.points = 0
          delete c.lastVisit
        })
      if (o.staff) d.employees = d.employees.filter((e) => e.id === user.id || e.roleId === 'r_owner')
      const me = d.employees.find((e) => e.id === user.id)
      if (me) {
        me.pinHash = pinHash
        delete me.pin
        if (o.name.trim()) me.name = o.name.trim()
      }
      d.stores = shops.map((x) => ({ ...x, name: x.name.trim() || x.name }))
      d.settings.storeName = o.biz.trim() || d.settings.storeName
      d.settings.demo = false
      d.settings.nextReceiptNo = 1
      d.settings.liveSince = Date.now()
      d.settings.requireShift = true
      d.settings.cashNeedsShift = true
      d.counters = { po: 1, to: 1 }
      d.ocrAliases = {}
      return d
    })
    for (const k of savedNames())
      if (k.startsWith(skey('sinimart-draft-')) || k === skey('sinimart-cds-last')) forget(k)
    setDone(true)
  }
  if (done || !db.settings.demo)
    return (
      <div className="card card-pad" style={{ maxWidth: 720 }}>
        <div className="row" style={{ marginBottom: 10 }}>
          <CheckCircle2 color="var(--ok)" />
          <h4 style={{ margin: 0 }}>
            Live with your own data{db.settings.liveSince ? ' since ' + fmtDT(db.settings.liveSince) : ''}
          </h4>
        </div>
        <ol className="small" style={{ lineHeight: 1.9, paddingLeft: 18 }}>
          <li>
            <b>Items</b> → Item list → <b>Paste from Excel</b> (or Import CSV). A Stock column sets the starting stock
            of the shop chosen at the top.
          </li>
          <li>
            <b>Employees</b> → add your staff with their own 4-digit PINs and the shops they work at.
          </li>
          <li>
            <b>Customers</b> → import members (optional); set credit limits and price levels.
          </li>
          <li>
            <b>Settings</b> → receipt header/footer, DuitNow QR, payment types, auto-lock, owner alerts.
          </li>
          <li>On each POS: open a shift with the starting cash and make a test sale.</li>
        </ol>
        {db.settings.demo === false && db.items.length === 0 && (
          <div className="rv-warn">
            <AlertTriangle size={16} />
            No items yet — start with step 1.
          </div>
        )}
      </div>
    )
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="card card-pad">
        <div className="row" style={{ marginBottom: 6 }}>
          <Rocket color="var(--brand)" />
          <h4 style={{ margin: 0 }}>Go live with your real data</h4>
        </div>
        <div className="muted small" style={{ marginBottom: 14 }}>
          The app is still using demo data. When you are ready to start selling for real, remove it here. Do this on one
          device — with cloud sync on, every device gets the clean start.
        </div>
        <Field label="Business name">
          <input className="input" value={o.biz} onChange={(e) => setO({ ...o, biz: e.target.value })} />
        </Field>
        <Field label="Shops (name, address and phone print on receipts)">
          {shops.map((x, k) => (
            <div key={x.id} className="grid3" style={{ marginBottom: 6 }}>
              <label className="mini-field">
                <span>{'Shop ' + (k + 1)}</span>
                <input
                  className="input caps"
                  value={x.name}
                  onChange={(e) =>
                    setShops(shops.map((y, j) => (j === k ? { ...y, name: nameCase(db, e.target.value) } : y)))
                  }
                />
              </label>
              <label className="mini-field">
                <span>Address</span>
                <input
                  className="input"
                  placeholder="Address"
                  value={x.address || ''}
                  onChange={(e) => setShops(shops.map((y, j) => (j === k ? { ...y, address: e.target.value } : y)))}
                />
              </label>
              <label className="mini-field">
                <span>Phone</span>
                <input
                  className="input"
                  placeholder="Phone"
                  value={x.phone || ''}
                  onChange={(e) => setShops(shops.map((y, j) => (j === k ? { ...y, phone: e.target.value } : y)))}
                />
              </label>
            </div>
          ))}
        </Field>
        <h4>Remove demo data</h4>
        <label className="check">
          <input type="checkbox" checked disabled />
          Sales, shifts, stock history, purchase orders, credit and vouchers (always)
        </label>
        <label className="check">
          <input type="checkbox" checked={o.items} onChange={(e) => setO({ ...o, items: e.target.checked })} />
          Demo items and categories ({db.items.length} item{db.items.length === 1 ? '' : 's'}) — untick to keep the
          items with stock set to 0
        </label>
        <label className="check">
          <input type="checkbox" checked={o.people} onChange={(e) => setO({ ...o, people: e.target.checked })} />
          Demo customers, suppliers, discounts and promotions
        </label>
        <label className="check">
          <input type="checkbox" checked={o.staff} onChange={(e) => setO({ ...o, staff: e.target.checked })} />
          Demo staff (Manager 2222, Cashier 1111) — owners stay
        </label>
        <h4 style={{ marginTop: 14 }}>Your owner login</h4>
        <div className="grid2">
          <Field label="Your name">
            <input
              className="input"
              value={o.name}
              onChange={(e) => setO({ ...o, name: e.target.value })}
              placeholder={user.name}
            />
          </Field>
          <Field label="New 4-digit PIN (not 1234)">
            <input
              className="input"
              inputMode="numeric"
              maxLength={4}
              value={o.pin}
              onChange={(e) => setO({ ...o, pin: e.target.value.replace(/\D/g, '') })}
            />
          </Field>
        </div>
        <button className="btn primary" disabled={!pinOk} onClick={go}>
          <Rocket size={16} />
          START FRESH
        </button>
        {!pinOk && (
          <span className="small muted" style={{ marginLeft: 10 }}>
            Choose a new PIN first
          </span>
        )}
      </div>
    </div>
  )
}
