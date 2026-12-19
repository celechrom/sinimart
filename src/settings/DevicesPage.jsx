// Back Office → Devices: every till and Back Office device and its shop, and the link and QR to install the apps.
import { toast, rowButton, Modal, askConfirm, Field } from '../core/ui'
import { Link, Copy, Send, MonitorSmartphone, Trash2, LogOut } from 'lucide-react'
import { CHANNEL } from '../core/channel'
import { qrDataUrl } from '../money/duitnow'
import { openExternal, rightNow, fmtDT } from '../core/format'
import { useState } from 'react'
import { deviceCode } from '../core/cloud'
import { storeName } from '../core/model'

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
