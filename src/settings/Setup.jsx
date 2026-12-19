// Setup screens: go live with real data, devices, DuitNow QR, price levels,
// owner alerts (Telegram) and POS options.
import { decodePhoto } from '../core/images'
import { lockMinutes } from '../core/model'
import { useEffect, useState } from 'react'
import {
  Rocket,
  Trash2,
  MonitorSmartphone,
  Plus,
  Send,
  QrCode,
  Upload,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Tag,
  Bell,
  Copy,
  Link,
} from 'lucide-react'
import jsQR from 'jsqr'
import { uid, fmtDT, openExternal, rightNow } from '../core/format'
import { Modal, Field, SwitchRow, toast, askConfirm, rowButton } from '../core/ui'
import { storeName, nameCase } from '../core/model'
import { deviceCode } from '../core/cloud'
import { sendTelegram, sendWhatsApp, daySummaryText } from '../core/alerts'
import { fetchT } from '../core/net'
import { describeQr, withAmount, qrDataUrl, qrAmountOn } from '../money/duitnow'
import { hashPin, WEAK_PINS } from '../core/pins'
import { skey, ownKey, CHANNEL } from '../core/channel'
import { readText, writeText, forget, savedNames } from '../core/device'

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

// Devices
const ua = () => {
  const u = navigator.userAgent
  return /SiniMartApp/.test(u)
    ? 'Sini Mart Android app'
    : /Android/.test(u)
      ? 'Android browser'
      : /iPhone|iPad/.test(u)
        ? 'iPhone / iPad'
        : /Windows/.test(u)
          ? 'Windows PC'
          : /Mac/.test(u)
            ? 'Mac'
            : 'Browser'
}
const REMOVED = 'sinimart-removed'
// Each device says "I'm here" every 10 minutes (only with cloud sync)
export function useDeviceHeartbeat(db, setDb, cloud, app, storeId) {
  const on = !!cloud?.cfg?.orgId && !!db
  const me = on ? (db.devices || []).find((x) => x.id === deviceCode()) : null
  useEffect(() => {
    if (!on) return
    const beat = () =>
      setDb((d) => {
        const id = deviceCode(),
          now = Date.now()
        d.devices = d.devices || []
        let x = d.devices.find((v) => v.id === id)
        if (x?.revoked) return d
        if (x && now - (x.apps?.[app] || 0) < 9 * 60000 && (app !== 'pos' || x.storeId === storeId)) return d
        if (!x) {
          x = { id, name: (app === 'pos' ? 'POS ' : 'Back Office ') + id, createdAt: now, apps: {} }
          d.devices.push(x)
        }
        x.apps = { ...(x.apps || {}), [app]: now }
        x.lastSeen = now
        x.kind = ua()
        if (app === 'pos' && storeId) x.storeId = storeId
        return d
      })
    const t0 = setTimeout(beat, 3000)
    const t = setInterval(beat, 10 * 60000)
    return () => {
      clearTimeout(t0)
      clearInterval(t)
    }
  }, [on, app, storeId]) // eslint-disable-line
  // removed by the owner: sign out and delete the data on this device
  useEffect(() => {
    if (!me?.revoked) return
    ;(async () => {
      try {
        await cloud.disconnect()
      } catch {
        /* */
      }
      try {
        indexedDB.deleteDatabase('sinimart-data')
      } catch {
        /* */
      }
      for (const k of savedNames()) if (ownKey(k)) forget(k)
      writeText(REMOVED, Date.now())
      location.reload()
    })()
  }, [me?.revoked]) // eslint-disable-line
}
// the shop the owner set for this device in Back Office → Devices (none when not set or no longer a shop)
export const deviceShop = (db) => {
  const x = db?.devices?.find((v) => v.id === deviceCode())
  return x?.assignedStoreId && db.stores?.some((s) => s.id === x.assignedStoreId) ? x.assignedStoreId : null
}
export const wasRemoved = () => !!readText(REMOVED)
export function RemovedScreen() {
  return (
    <div className="login">
      <div className="login-card">
        <LogOut size={40} color="var(--danger)" />
        <h2>This device was removed</h2>
        <p className="muted">
          The owner removed this device from Sini Mart, so it was signed out and its shop data was deleted.
        </p>
        <button
          className="btn primary block"
          onClick={() => {
            forget(REMOVED)
            location.reload()
          }}
        >
          Set up this device again
        </button>
      </div>
    </div>
  )
}
// The app's private address, for staff phones, iPads and new tills
export const appBase = () => location.href.split(/[?#]/)[0].replace(/[^/]*$/, '')
export function AppLinkCard() {
  const base = appBase()
  const hosted = location.protocol === 'https:'
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(base)
      toast('Link copied')
    } catch {
      const i = document.getElementById('app-link-input')
      i?.select()
      try {
        document.execCommand('copy')
        toast('Link copied')
      } catch {
        toast('Select the link and copy it')
      }
    }
  }
  return (
    <div className="card card-pad app-link" style={{ maxWidth: 900, marginBottom: 14 }}>
      <h3 style={{ marginTop: 0 }}>
        <Link size={18} />{' '}
        {CHANNEL === 'beta' ? 'Beta link — for testers and a pilot till' : 'Link for phones, iPads and new tills'}
      </h3>
      {CHANNEL === 'beta' && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          This is the <b>beta</b> copy: it gets new versions first. Its data on each device is separate from the shops
          app. Don't connect testers to your shop's cloud account.
        </div>
      )}
      <div className="row" style={{ gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <img
          src={qrDataUrl(base, 200)}
          width={170}
          height={170}
          alt="QR code of the app link"
          style={{ borderRadius: 10, border: '1px solid var(--line)' }}
        />
        <div style={{ flex: 1, minWidth: 260 }}>
          <div className="row" style={{ gap: 8 }}>
            <input
              aria-label="App link"
              id="app-link-input"
              className="input"
              readOnly
              value={base}
              onFocus={(e) => e.target.select()}
              style={{ flex: 1 }}
            />
            <button className="btn" onClick={copy}>
              <Copy size={16} />
              Copy
            </button>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button
              className="btn"
              onClick={() =>
                openExternal(
                  'https://wa.me/?text=' + encodeURIComponent('Sini Mart staff app (internal, do not share): ' + base),
                )
              }
            >
              <Send size={16} />
              Send by WhatsApp
            </button>
          </div>
          <ol className="small" style={{ paddingLeft: 18, margin: '10px 0 0' }}>
            <li>
              <b>iPhone / iPad:</b> scan the QR with the Camera → opens Safari → tap POS or Back Office →{' '}
              <b>Share → Add to Home Screen</b>. Receipts print with AirPrint.
            </li>
            <li>
              <b>Android till with the Sini Mart app:</b> scan or open the link on the till → tap{' '}
              <b>Open in Sini Mart app</b>.
            </li>
            <li>
              <b>PC or laptop:</b> open the link in Chrome or Edge.
            </li>
          </ol>
        </div>
      </div>
      <div className="small muted" style={{ marginTop: 10 }}>
        {hosted
          ? 'Keep this link inside the team. Search engines are told not to list it, and staff still need their PIN (and the cloud sign-in) — but anyone with the link can reach the sign-in screen. If it gets out, change APP_PATH on GitHub and send everyone the new link.'
          : 'This is a local copy. Once the app is published, the private link shows here.'}
      </div>
    </div>
  )
}

export function DevicesPage({ db, setDb, cloud }) {
  const [edit, setEdit] = useState(null)
  const list = [...(db.devices || [])].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0))
  const ago = (t) => {
    if (!t) return '—'
    const m = Math.round((rightNow() - t) / 60000)
    return m < 2 ? 'online now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmtDT(t)
  }
  if (!cloud?.cfg?.orgId)
    return (
      <>
        <AppLinkCard />
        <div className="card card-pad" style={{ maxWidth: 640 }}>
          <MonitorSmartphone />
          <p>
            Devices appear here once cloud sync is on (Settings → Cloud sync). Each POS and Back Office device then
            checks in every few minutes.
          </p>
        </div>
      </>
    )
  return (
    <>
      <AppLinkCard />
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Device</th>
              <th className="hide-sm">Type</th>
              <th>Shop</th>
              <th className="hide-sm">Apps</th>
              <th className="num">Last seen</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr
                key={x.id}
                className={x.revoked ? '' : 'click'}
                {...(x.revoked ? {} : rowButton(() => setEdit({ ...x })))}
              >
                <td>
                  <b>{x.name}</b>
                  {x.id === deviceCode() && (
                    <span className="badge green" style={{ marginLeft: 6 }}>
                      this device
                    </span>
                  )}
                  <div className="small muted">code {x.id}</div>
                </td>
                <td className="hide-sm">{x.kind || '—'}</td>
                <td>
                  {x.storeId ? storeName(db, x.storeId) : '—'}
                  {x.assignedStoreId &&
                    x.assignedStoreId !== x.storeId &&
                    db.stores.some((s) => s.id === x.assignedStoreId) && (
                      <div className="small muted">set to {storeName(db, x.assignedStoreId)}</div>
                    )}
                </td>
                <td className="hide-sm small">
                  {Object.keys(x.apps || {})
                    .map((a) => (a === 'pos' ? 'POS' : 'Back Office'))
                    .join(', ')}
                </td>
                <td className="num">{x.revoked ? <span className="badge red">removed</span> : ago(x.lastSeen)}</td>
                <td className="right">
                  {x.revoked && (
                    <button
                      className="btn sm"
                      onClick={(e) => {
                        e.stopPropagation()
                        setDb((d) => {
                          d.devices = d.devices.filter((v) => v.id !== x.id)
                          return d
                        })
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No devices have checked in yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Lost or stolen device? Open it here and choose <b>Remove device</b>: next time it goes online it is signed out
        of the cloud and its shop data is deleted. Also change the cloud account password if it may know it.
      </div>
      {edit && (
        <Modal
          title={edit.name}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id !== deviceCode() && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (
                      await askConfirm(
                        `Remove ${edit.name}? It will be signed out and its data deleted the next time it is online.`,
                      )
                    ) {
                      setDb((d) => {
                        const v = d.devices.find((y) => y.id === edit.id)
                        v.revoked = true
                        v.revokedAt = Date.now()
                        return d
                      })
                      setEdit(null)
                    }
                  }}
                >
                  <LogOut size={16} />
                  Remove device
                </button>
              )}
              <div style={{ flex: 1 }} />
              <button
                className="btn primary"
                onClick={() => {
                  setDb((d) => {
                    const v = d.devices.find((y) => y.id === edit.id)
                    v.name = edit.name.trim() || edit.name
                    if (edit.assignedStoreId) v.assignedStoreId = edit.assignedStoreId
                    else delete v.assignedStoreId
                    return d
                  })
                  setEdit(null)
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Name (e.g. Counter 1 Riana Green, Owner's phone)">
            <input
              className="input"
              autoFocus
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </Field>
          <Field
            label="Default shop"
            hint="This device uses this shop without asking. A till that is in the middle of a shift, or has a ticket half done on the screen, moves when it is free and nobody is signed in. Saved tickets stay at their shop."
          >
            <select
              className="input"
              value={edit.assignedStoreId || ''}
              onChange={(e) => setEdit({ ...edit, assignedStoreId: e.target.value })}
            >
              <option value="">Ask on the device</option>
              {db.stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="small muted">
            Code {edit.id} · {edit.kind} · first seen {fmtDT(edit.createdAt)}
          </div>
        </Modal>
      )}
    </>
  )
}

// DuitNow QR with the amount filled in
async function decodeQrFile(file) {
  const pic = await decodePhoto(file)
  try {
    const tries = [1, 0.8, 0.6, 0.45, 0.3, 0.2, 1.5] // photos of other banks' fancier QR often decode at another size
    for (const f of tries) {
      const w = Math.max(200, Math.round(Math.min(f > 1 ? 2000 : 1400, pic.width * (f > 1 ? f : 1)) * (f > 1 ? 1 : f))),
        h = Math.round((pic.height * w) / pic.width)
      const cv = document.createElement('canvas')
      cv.width = w
      cv.height = h
      const cx = cv.getContext('2d')
      cx.fillStyle = '#fff'
      cx.fillRect(0, 0, w, h)
      cx.drawImage(pic.source, 0, 0, w, h)
      const img = cx.getImageData(0, 0, w, h)
      const r = jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' })
      if (r?.data) {
        // small picture of the QR area only (kept with the shop, synced to every device)
        const L = r.location,
          xs = [L.topLeftCorner.x, L.topRightCorner.x, L.bottomLeftCorner.x, L.bottomRightCorner.x],
          ys = [L.topLeftCorner.y, L.topRightCorner.y, L.bottomLeftCorner.y, L.bottomRightCorner.y]
        const pad = (Math.max(...xs) - Math.min(...xs)) * 0.12
        const x0 = Math.max(0, Math.min(...xs) - pad),
          y0 = Math.max(0, Math.min(...ys) - pad),
          side = Math.min(
            w - x0,
            h - y0,
            Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + pad * 2,
          )
        const pv = document.createElement('canvas')
        pv.width = pv.height = 360
        const pc = pv.getContext('2d')
        pc.fillStyle = '#fff'
        pc.fillRect(0, 0, 360, 360)
        pc.imageSmoothingEnabled = false
        pc.drawImage(cv, x0, y0, side, side, 0, 0, 360, 360)
        return { text: r.data, preview: pv.toDataURL('image/png') }
      }
    }
    return { text: null, preview: null }
  } finally {
    pic.close()
  }
}
export function DuitNowCard({ db, setDb }) {
  const s = db.settings
  const [test, setTest] = useState(null) // store id
  const [testPoi, setTestPoi] = useState(s.duitnowPoi === '11' ? '11' : '12')
  const [paste, setPaste] = useState(null) // { storeId, text }
  const save = (storeId, text, preview) => {
    const d0 = describeQr(text)
    if (!d0.ok) {
      toast(d0.why || 'Not a DuitNow QR')
      return false
    }
    setDb((d) => {
      const st = d.stores.find((x) => x.id === storeId)
      st.duitnowPayload = text
      if (preview) st.duitnowQr = preview
      return d
    })
    toast(`DuitNow QR saved for ${storeName(db, storeId)}${d0.name ? ': ' + d0.name : ''}`)
    return true
  }
  const upload = async (storeId, file) => {
    try {
      const r = await decodeQrFile(file)
      if (!r.text) {
        toast('Could not read a QR in that picture — try a sharper, straight photo, or Paste QR text')
        return
      }
      save(storeId, r.text, r.preview)
    } catch {
      toast('Could not read that image')
    }
  }
  const any = db.stores.some((x) => x.duitnowPayload)
  const testShop = test && db.stores.find((x) => x.id === test)
  return (
    <>
      <h4 style={{ marginTop: 22 }}>
        <QrCode size={16} /> DuitNow QR — one per shop
      </h4>
      <div className="muted small" style={{ marginBottom: 8 }}>
        Upload each shop's own DuitNow QR from Public Bank (photo or screenshot). It shows on that shop's customer
        display and payment screen.
      </div>
      {db.stores.map((st) => {
        const info = st.duitnowPayload ? describeQr(st.duitnowPayload) : null
        return (
          <div
            key={st.id}
            className="row"
            style={{
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              padding: '10px 0',
              borderBottom: '1px solid var(--line)',
            }}
          >
            {st.duitnowQr ? (
              <img
                src={st.duitnowQr}
                alt={'DuitNow QR of ' + st.name}
                style={{ width: 84, height: 84, objectFit: 'contain', border: '1px solid var(--line)' }}
              />
            ) : (
              <div
                style={{
                  width: 84,
                  height: 84,
                  border: '1px dashed var(--line)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <QrCode color="var(--muted)" />
              </div>
            )}
            <div className="grow">
              <b>{st.name}</b>
              {info ? (
                info.ok ? (
                  <div className="small">
                    <CheckCircle2 size={14} color="var(--ok)" /> {info.name || 'DuitNow QR'}
                    {info.city ? ' · ' + info.city : ''}
                    {info.merchantId ? ' · ID ' + info.merchantId : ''}
                    {info.note && <div className="why">{info.note}</div>}
                  </div>
                ) : (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    {info.why}
                  </div>
                )
              ) : (
                <div className="small muted">
                  {st.duitnowQr
                    ? 'Picture only — upload again to read the QR inside'
                    : s.duitnowQr
                      ? 'Using the business QR'
                      : 'No QR yet'}
                </div>
              )}
              <div className="row" style={{ flexWrap: 'wrap', marginTop: 6, gap: 6 }}>
                <label className="btn sm">
                  <Upload size={14} />
                  {st.duitnowQr ? 'Replace' : 'Upload QR'}
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      const fl = e.target.files[0]
                      e.target.value = ''
                      if (fl) upload(st.id, fl)
                    }}
                  />
                </label>
                <button className="btn sm ghost" onClick={() => setPaste({ storeId: st.id, text: '' })}>
                  Paste QR text
                </button>
                {info?.ok && (
                  <button className="btn sm" onClick={() => setTest(st.id)}>
                    <QrCode size={14} />
                    Test RM 0.10
                  </button>
                )}
                {(st.duitnowQr || st.duitnowPayload) && (
                  <button
                    className="btn sm ghost"
                    onClick={() =>
                      setDb((d) => {
                        const x = d.stores.find((y) => y.id === st.id)
                        delete x.duitnowQr
                        delete x.duitnowPayload
                        return d
                      })
                    }
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {s.duitnowQr && (
        <div className="small muted" style={{ marginTop: 6 }}>
          An older business-wide QR is also saved and is used by shops without their own.{' '}
          <button
            className="btn sm ghost"
            onClick={() =>
              setDb((d) => {
                d.settings.duitnowQr = null
                d.settings.duitnowPayload = null
                return d
              })
            }
          >
            Remove it
          </button>
        </div>
      )}
      {any && (
        <SwitchRow
          label="Put the sale amount in the QR"
          hint="Customers scan and the amount is already filled in. Payment still goes to the shop's account; the cashier checks it arrived. Test each shop's QR with a few banking apps first."
          checked={qrAmountOn(s)}
          onChange={(v) =>
            setDb((d) => {
              d.settings.duitnowAmount = v
              d.settings.qrAmountV1 = true
              return d
            })
          }
        />
      )}
      {testShop && (
        <Modal title={`Test ${testShop.name}: scan and pay RM 0.10`} onClose={() => setTest(null)}>
          <div className="seg" style={{ marginBottom: 8, justifyContent: 'center' }}>
            {[
              ['11', 'Version A (as the bank made it)'],
              ['12', 'Version B (amount QR — default)'],
            ].map(([k, l]) => (
              <button key={k} className={testPoi === k ? 'on' : ''} onClick={() => setTestPoi(k)}>
                {l}
              </button>
            ))}
          </div>
          <div style={{ textAlign: 'center' }}>
            <img
              src={qrDataUrl(withAmount(testShop.duitnowPayload, 0.1, testPoi), 300)}
              alt="Test DuitNow QR for RM 0.10"
              style={{ width: 280, height: 280 }}
            />
          </div>
          <div className="small" style={{ textAlign: 'center', margin: '8px 0' }}>
            {(s.duitnowPoi === '11' ? '11' : '12') === testPoi ? (
              'This version is the one customers get now.'
            ) : (
              <button
                className="btn sm primary"
                onClick={() => {
                  setDb((d) => {
                    d.settings.duitnowPoi = testPoi
                    return d
                  })
                  toast('Customers now get this version')
                }}
              >
                Use this version for customers
              </button>
            )}
          </div>
          <ol className="small" style={{ lineHeight: 1.8 }}>
            <li>Scan with your phone's banking app (try Public Bank, Maybank, CIMB, TNG eWallet).</li>
            <li>
              The amount should show <b>RM 0.10</b> already filled in, paid to{' '}
              <b>{describeQr(testShop.duitnowPayload).name}</b>.
            </li>
            <li>Pay, and check the money arrived in this shop's Public Bank account.</li>
            <li>If an app refuses the QR, turn the switch off — the normal QR keeps working.</li>
          </ol>
        </Modal>
      )}
      {paste && (
        <Modal
          title={`Paste the DuitNow QR text — ${storeName(db, paste.storeId)}`}
          onClose={() => setPaste(null)}
          footer={
            <button
              className="btn primary"
              disabled={!paste.text.trim()}
              onClick={() => {
                if (save(paste.storeId, paste.text.trim(), qrDataUrl(paste.text.trim(), 300))) setPaste(null)
              }}
            >
              SAVE
            </button>
          }
        >
          <div className="small muted" style={{ marginBottom: 8 }}>
            If the picture can't be read, scan the QR with any QR reader app, copy the text (it starts with 000201…) and
            paste it here.
          </div>
          <textarea
            aria-label="DuitNow QR text"
            className="input"
            rows={4}
            style={{ fontFamily: 'monospace' }}
            value={paste.text}
            onChange={(e) => setPaste({ ...paste, text: e.target.value })}
          />
        </Modal>
      )}
    </>
  )
}

// Price levels
export function PriceLevelsCard({ db, setDb }) {
  const levels = db.settings.priceLevels || []
  const [name, setName] = useState('')
  return (
    <div className="card card-pad">
      <h4>
        <Tag size={16} /> Price levels (e.g. WHOLESALE)
      </h4>
      <div className="muted small" style={{ marginBottom: 10 }}>
        Give some customers their own prices. Set each item's level price in the item editor; give the customer the
        level in Customers. Items without a level price keep their normal price.
      </div>
      {levels.map((lv) => (
        <div key={lv.id} className="list-item" style={{ cursor: 'default' }}>
          <b className="grow">{lv.name}</b>
          <span className="muted small">
            {db.items.filter((i) => i.levelPrices?.[lv.id] != null).length} items ·{' '}
            {db.customers.filter((c) => c.priceLevelId === lv.id).length} customers
          </span>
          <button
            className="iconbtn"
            aria-label="Remove"
            onClick={async () => {
              if (await askConfirm(`Delete price level ${lv.name}? Its prices are removed from all items.`))
                setDb((d) => {
                  d.settings.priceLevels = levels.filter((x) => x.id !== lv.id)
                  for (const i of d.items) if (i.levelPrices) delete i.levelPrices[lv.id]
                  for (const c of d.customers) if (c.priceLevelId === lv.id) c.priceLevelId = null
                  return d
                })
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <input
          className="input grow caps"
          placeholder="New level, e.g. WHOLESALE, RUNCIT, STAFF"
          value={name}
          onChange={(e) => setName(nameCase(db, e.target.value))}
        />
        <button
          className="btn"
          disabled={!name.trim()}
          onClick={() => {
            setDb((d) => {
              d.settings.priceLevels = [...levels, { id: uid('pl_'), name: name.trim() }]
              return d
            })
            setName('')
          }}
        >
          <Plus size={16} />
          Add
        </button>
      </div>
    </div>
  )
}

// Owner alerts (Telegram)
export function AlertsCard({ db, setDb }) {
  const t = db.settings.telegram || {}
  const w = db.settings.whatsapp || {}
  const [f, setF] = useState({ token: t.token || '', chatId: t.chatId || '' })
  const [wf, setWf] = useState({ phone: w.phone || '', apikey: w.apikey || '' })
  const tgOn = !!(t.token && t.chatId),
    waOn = !!(w.phone && w.apikey)
  const saveWa = async () => {
    const phone = wf.phone.replace(/[^+\d]/g, ''),
      apikey = wf.apikey.trim()
    if (!/^\+\d{8,15}$/.test(phone)) return toast('Phone with country code, e.g. +60123456789')
    setDb((d) => {
      d.settings.whatsapp = { phone, apikey }
      return d
    })
    try {
      await sendWhatsApp(phone, apikey, `✅ ${db.settings.storeName}: WhatsApp alerts are working.`)
      toast('Test sent — check WhatsApp in a minute. Nothing? Check the number and key.')
    } catch (e) {
      toast(e.message)
    }
  }
  const [busy, setBusy] = useState(false)
  const set = (patch) =>
    setDb((d) => {
      d.settings.telegram = {
        shift: true,
        lowStock: true,
        refunds: true,
        noSale: true,
        ...(d.settings.telegram || {}),
        ...patch,
      }
      return d
    })
  const findChat = async () => {
    setBusy(true)
    try {
      const r = await fetchT(`https://api.telegram.org/bot${encodeURIComponent(f.token.trim())}/getUpdates`)
      const j = await r.json()
      if (!j.ok) throw new Error(j.description || 'Wrong bot token')
      const chat = [...(j.result || [])]
        .reverse()
        .map((u) => u.message?.chat || u.my_chat_member?.chat || u.channel_post?.chat)
        .find(Boolean)
      if (!chat) throw new Error('No message yet — open your bot in Telegram, press Start or send "hi", then try again')
      setF({ ...f, chatId: String(chat.id) })
      toast('Found: ' + (chat.title || [chat.first_name, chat.last_name].filter(Boolean).join(' ')))
    } catch (e) {
      toast(e.message || 'Could not reach Telegram')
    } finally {
      setBusy(false)
    }
  }
  const saveTest = async () => {
    set({ token: f.token.trim(), chatId: f.chatId.trim() })
    try {
      await sendTelegram(f.token.trim(), f.chatId.trim(), `✅ ${db.settings.storeName}: owner alerts are working.`)
      toast('Test message sent — check Telegram')
    } catch (e) {
      toast('Telegram: ' + (e.message || e))
    }
  }
  return (
    <div className="card card-pad">
      <h4>
        <Bell size={16} /> Owner alerts — Telegram and WhatsApp
      </h4>
      <div className="muted small" style={{ marginBottom: 8 }}>
        Use one or both. Every alert (and the AI morning report) goes to each one that is set up.
      </div>
      <h5 style={{ margin: '12px 0 4px' }}>Telegram {tgOn && <span className="badge green">on</span>}</h5>
      <ol className="small muted" style={{ lineHeight: 1.7, paddingLeft: 18, marginTop: 0 }}>
        <li>
          In Telegram, open <b>@BotFather</b>, send <b>/newbot</b>, give it a name. Copy the token it gives you.
        </li>
        <li>
          Open your new bot and press <b>Start</b> (or add it to a group with your partners).
        </li>
        <li>
          Paste the token below, press <b>Find my chat</b>, then <b>Save & test</b>.
        </li>
      </ol>
      <div className="grid2">
        <Field label="Bot token">
          <input
            className="input"
            value={f.token}
            onChange={(e) => setF({ ...f, token: e.target.value })}
            placeholder="123456:ABC…"
            autoComplete="off"
          />
        </Field>
        <Field label="Chat ID">
          <div className="row">
            <input
              aria-label="Chat ID"
              className="input grow"
              value={f.chatId}
              onChange={(e) => setF({ ...f, chatId: e.target.value })}
            />
            <button className="btn sm" disabled={!f.token.trim() || busy} onClick={findChat}>
              Find my chat
            </button>
          </div>
        </Field>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!f.token.trim() || !f.chatId.trim()} onClick={saveTest}>
          <Send size={16} />
          Save & test
        </button>
        {tgOn && (
          <button
            className="btn ghost"
            onClick={() =>
              setDb((d) => {
                const x = { ...(d.settings.telegram || {}) }
                delete x.token
                delete x.chatId
                d.settings.telegram = x
                return d
              })
            }
          >
            Turn off Telegram
          </button>
        )}
      </div>

      <h5 style={{ margin: '18px 0 4px' }}>WhatsApp {waOn && <span className="badge green">on</span>}</h5>
      <ol className="small muted" style={{ lineHeight: 1.7, paddingLeft: 18, marginTop: 0 }}>
        <li>
          On your phone, open{' '}
          <a href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noreferrer">
            callmebot.com → free WhatsApp API
          </a>{' '}
          and save the CallMeBot number shown there in your contacts.
        </li>
        <li>
          In WhatsApp, send it: <b>I allow callmebot to send me messages</b>
        </li>
        <li>
          It replies with your key. Enter your number and the key below, then <b>Save & test</b>.
        </li>
      </ol>
      <div className="grid2">
        <Field label="Your WhatsApp number">
          <input
            className="input"
            type="tel"
            value={wf.phone}
            onChange={(e) => setWf({ ...wf, phone: e.target.value })}
            placeholder="+60123456789"
            autoComplete="off"
          />
        </Field>
        <Field label="CallMeBot key">
          <input
            className="input"
            value={wf.apikey}
            onChange={(e) => setWf({ ...wf, apikey: e.target.value })}
            autoComplete="off"
          />
        </Field>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" disabled={!wf.phone.trim() || !wf.apikey.trim()} onClick={saveWa}>
          <Send size={16} />
          Save & test
        </button>
        {waOn && (
          <button
            className="btn ghost"
            onClick={() =>
              setDb((d) => {
                delete d.settings.whatsapp
                return d
              })
            }
          >
            Turn off WhatsApp
          </button>
        )}
      </div>
      <div className="muted small">
        CallMeBot is free for personal use and only sends to your own number. If it stops working, Telegram still works.
      </div>

      {(tgOn || waOn) && (
        <>
          <h5 style={{ margin: '18px 0 4px' }}>What to send</h5>
          <SwitchRow
            label="Shift closed"
            hint="Sales, cash expected vs counted, difference"
            checked={t.shift !== false}
            onChange={(v) => set({ shift: v })}
          />
          <SwitchRow
            label="Low stock"
            hint="Once a day per item, when it drops to its alert level"
            checked={t.lowStock !== false}
            onChange={(v) => set({ lowStock: v })}
          />
          <SwitchRow
            label="Refunds & exchanges"
            hint="When money is given back"
            checked={t.refunds !== false}
            onChange={(v) => set({ refunds: v })}
          />
          <SwitchRow
            label="Drawer opened without a sale, training mode"
            checked={t.noSale !== false}
            onChange={(v) => set({ noSale: v })}
          />
          <SwitchRow
            label="Big discounts and approvals"
            hint="A discount above the set %, vouchers, returns without a receipt and other things a manager approved"
            checked={t.approvals !== false}
            onChange={(v) => set({ approvals: v })}
          />
          <SwitchRow
            label="Wrong PINs"
            hint="When a till locks after 5 wrong PINs, and when a till is moved to another shop"
            checked={t.pinFail !== false}
            onChange={(v) => set({ pinFail: v })}
          />
          <SwitchRow
            label="App errors"
            hint="If a till or the Back Office hits a bug: what broke and where (once an hour per error)"
            checked={t.crash !== false}
            onChange={(v) => set({ crash: v })}
          />
          <SwitchRow
            label="Cloud sync stuck"
            hint="A device has had changes waiting for 30 minutes or more (signed out, a server problem or no internet)"
            checked={t.sync !== false}
            onChange={(v) => set({ sync: v })}
          />
          <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={async () => {
                const msg =
                  `🟠 ${db.settings.storeName}\n` +
                  daySummaryText(
                    db,
                    db.stores.map((x) => x.id),
                  )
                try {
                  if (tgOn) await sendTelegram(t.token, t.chatId, msg)
                  if (waOn) await sendWhatsApp(w.phone, w.apikey, msg)
                  toast('Sent')
                } catch (e) {
                  toast(e.message)
                }
              }}
            >
              <Send size={16} />
              Send today's sales now
            </button>
          </div>
        </>
      )}
      <div className="muted small" style={{ marginTop: 8 }}>
        Alerts are sent by the device where it happens, so that device needs internet (they wait and retry when
        offline).
      </div>
    </div>
  )
}

// POS options
export function PosOptionsCard({ db, setDb }) {
  const s = db.settings
  const set = (k, v) =>
    setDb((d) => {
      d.settings[k] = v
      return d
    })
  return (
    <div className="card card-pad">
      <h4>POS options</h4>
      <div className="grid2">
        <Field
          label="Lock the POS and Back Office after no use for"
          hint="A warning shows 30 seconds before. In the Back Office the screen comes back as it was after the PIN."
        >
          <select
            className="input"
            aria-label="Auto-lock"
            value={lockMinutes(s)}
            onChange={(e) => {
              const v = Number(e.target.value)
              set('autoLockMin', v)
              set('autoLockNeverOk', v === 0)
            }}
          >
            {[
              [1, '1 minute'],
              [2, '2 minutes'],
              [5, '5 minutes'],
              [10, '10 minutes'],
              [15, '15 minutes'],
              [30, '30 minutes'],
              [0, 'Never (not recommended)'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Receipt language">
          <select
            className="input"
            aria-label="Receipt language"
            value={s.receiptLang || ''}
            onChange={(e) => set('receiptLang', e.target.value)}
          >
            <option value="">Same as the till's screen language</option>
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
        </Field>
        <Field label={`Returns without a receipt need a manager above (${s.currency})`}>
          <select
            className="input"
            value={s.returnPinAbove ?? 50}
            onChange={(e) => set('returnPinAbove', Number(e.target.value))}
          >
            {[0, 20, 50, 100, 200, 500].map((v) => (
              <option key={v} value={v}>
                {v ? `${s.currency} ${v}` : 'Always'}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Gift vouchers valid for">
          <select
            className="input"
            value={s.voucherMonths ?? 12}
            onChange={(e) => set('voucherMonths', Number(e.target.value))}
          >
            {[
              [3, '3 months'],
              [6, '6 months'],
              [12, '12 months'],
              [24, '24 months'],
              [0, 'No expiry'],
            ].map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="muted small">
        The ticket being rung up is kept when the POS locks, so the next person can carry on. Screen language is chosen
        on each POS (Printer & display).
      </div>
    </div>
  )
}
