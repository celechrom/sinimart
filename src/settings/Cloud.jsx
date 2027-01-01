import { useState } from 'react'
import { Cloud as CloudIcon, CloudOff, RefreshCw, LogOut, Copy, CheckCircle2 } from 'lucide-react'
import { needsSetup } from '../core/data'
import { fmtDT } from '../core/format'
import { CHANNEL } from '../core/channel'
import { Field, toast, askConfirm, rowButton } from '../core/ui'
import {
  DEFAULT_URL,
  DEFAULT_KEY,
  makeClient,
  signIn,
  signUp,
  myOrg,
  createOrg,
  uploadAll,
  downloadAll,
  deviceCode,
} from '../core/cloud'
import setupSql from '../../supabase/setup.sql?raw'

const LABEL = {
  synced: ['All changes saved to cloud', 'var(--ok)'],
  syncing: ['Syncing…', 'var(--warn)'],
  offline: ['Offline — will sync when back online', 'var(--muted)'],
  error: ['Sync problem', 'var(--danger)'],
  starting: ['Connecting…', 'var(--warn)'],
  'signed-out': ['Signed out — sign in again', 'var(--danger)'],
  online: ['Online', 'var(--ok)'],
}

// onSignIn: what a tap does when the device is signed out (opens Sign in again)
export function SyncDot({ cloud, onSignIn }) {
  if (!cloud?.status) return null
  const st = cloud.status.state
  const [l, c] = LABEL[st] || [st, 'var(--muted)']
  return (
    <span
      className="sync-dot"
      title={`${l}${cloud.status.pending ? ` · ${cloud.status.pending} waiting` : ''}`}
      {...rowButton(() => (st === 'signed-out' && onSignIn ? onSignIn() : cloud.syncNow?.()))}
    >
      {st === 'offline' || st === 'signed-out' ? <CloudOff size={16} /> : <CloudIcon size={16} />}
      <i style={{ background: c }} />
      {cloud.status.pending > 0 && <b>{cloud.status.pending}</b>}
    </span>
  )
}

const changes = (n) => `${n} change${n === 1 ? '' : 's'}`
export const isSignedOut = (cloud) => !!cloud?.cfg?.orgId && cloud?.status?.state === 'signed-out'

// Across the top of the till and Back Office while the device is signed out of the cloud: selling goes on, the
// changes wait on the device, and the owner signs in again from here.
export function SignedOutBar({ cloud, onSignIn }) {
  if (!isSignedOut(cloud)) return null
  const n = cloud.status.pending || 0
  return (
    <div className="cloud-out-bar" role="alert">
      <CloudOff size={18} />
      <span className="grow">
        Not saving to the cloud: this device is signed out.{n ? ` ${changes(n)} kept on it.` : ''}
      </span>
      <button className="btn" onClick={onSignIn}>
        SIGN IN AGAIN
      </button>
    </div>
  )
}

// A device that lost its cloud sign-in (signed out somewhere else, or it could not be renewed) signs in again here.
// Its data and the changes waiting for the cloud stay as they are; they are sent once it is signed in.
function SignInAgain({ cloud, cfg, pending, onDone }) {
  const [email, setEmail] = useState(cfg.email || '')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const go = async (e) => {
    e.preventDefault()
    setBusy(true)
    setMsg('')
    try {
      await cloud.signInAgain(email.trim(), password)
      toast(pending ? `Signed in. Sending ${changes(pending)} to the cloud…` : 'Signed in to the cloud')
      onDone?.()
    } catch (err) {
      const t = err?.message || String(err)
      setMsg(
        /invalid login/i.test(t)
          ? 'Wrong email or password. Tick Show password to check what you typed.'
          : /email not confirmed/i.test(t)
            ? 'Confirm your email first (check your inbox), then sign in.'
            : t,
      )
    } finally {
      setBusy(false)
    }
  }
  // one field under the other at full width, big enough to read and type on a small till (14 Dec 2026: on a Sunmi V3
  // the fields were squeezed into narrow columns and the password could not be checked)
  const typed = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false }
  return (
    <form className="signin-again" onSubmit={go}>
      <b>This device was signed out of the cloud.</b>
      <p className="small">
        {pending
          ? `${changes(pending)} ${pending === 1 ? 'is' : 'are'} kept on this device and will be sent when you sign in.`
          : 'Sign in to save to the cloud again.'}{' '}
        Use the owner's cloud account. Nothing on this device is replaced. Don't press Disconnect.
      </p>
      <Field label="Email">
        <input
          className="input"
          type="email"
          inputMode="email"
          autoComplete="username"
          {...typed}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setMsg('')
          }}
        />
      </Field>
      <Field label="Password">
        <input
          className="input"
          type={show ? 'text' : 'password'}
          autoComplete="current-password"
          {...typed}
          value={password}
          onChange={(e) => {
            setPassword(e.target.value)
            setMsg('')
          }}
        />
      </Field>
      <div className="field">
        <label className="check">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          Show password
        </label>
      </div>
      {msg && (
        <div className="field-err" role="alert">
          {msg}
        </div>
      )}
      <button className="btn primary block" type="submit" disabled={busy || !email.trim() || password.length < 6}>
        {busy ? 'Signing in…' : 'SIGN IN AGAIN'}
      </button>
    </form>
  )
}

// Settings card (Back Office) and first-run setup (POS device)
export function CloudSync({ db, cloud, app = 'bo', storeId, onDone }) {
  const cfg = cloud.cfg
  const connected = !!cfg?.orgId && !cloud.lost
  const [f, setF] = useState({
    url: cfg?.url || DEFAULT_URL,
    key: cfg?.key || DEFAULT_KEY,
    email: cfg?.email || '',
    password: '',
    days: cfg?.retentionDays || 90,
  })
  const [step, setStep] = useState('auth') // auth | choose | working | sql
  const [client, setClient] = useState(null)
  const [org, setOrg] = useState(null)
  const [msg, setMsg] = useState('')
  const [clearDemo, setClearDemo] = useState(true)

  const fail = (e) => {
    const t = e?.message || String(e)
    if (/my_org|create_org|docs|stock_levels|schema cache|does not exist/i.test(t)) {
      setStep('sql')
      setMsg('The cloud database is not set up yet.')
    } else if (/email not confirmed/i.test(t)) setMsg('Confirm your email first (check your inbox), then sign in.')
    else if (/invalid login/i.test(t)) setMsg('Wrong email or password.')
    else setMsg(t)
  }
  const auth = async (create) => {
    setMsg('')
    try {
      const c = makeClient(f.url.trim(), f.key.trim())
      if (create) {
        const r = await signUp(c, f.email.trim(), f.password)
        if (!r.session) {
          setMsg('Account created. Check your email to confirm it, then press Sign in.')
          return
        }
      } else await signIn(c, f.email.trim(), f.password)
      setClient(c)
      const o = await myOrg(c)
      // what this device has not sent yet belongs to its own shop's cloud
      if (cloud.lost && o?.id !== cfg.orgId)
        return setMsg(
          `This account does not have this shop's cloud. Sign in with ${cfg.email || "the owner's account"}.`,
        )
      setOrg(o)
      setStep('choose')
    } catch (e) {
      fail(e)
    }
  }
  const base = () => ({
    url: f.url.trim(),
    key: f.key.trim(),
    email: f.email.trim(),
    retentionDays: Number(f.days),
    device: deviceCode(),
    posStore: app === 'pos' ? storeId : undefined,
  })
  const createAndUpload = async () => {
    setStep('working')
    setMsg('Creating your cloud…')
    try {
      const id = await createOrg(client, db.settings.storeName || 'Sini Mart')
      let data = db
      if (clearDemo && db.settings.demo)
        data = {
          ...db,
          receipts: [],
          shifts: [],
          stockMoves: [],
          receivings: [],
          openTickets: [],
          ticketHistory: [],
          timecards: [],
          purchaseOrders: [],
          transfers: [],
          customers: db.customers.map((c) => ({ ...c, visits: 0, spent: 0 })),
          settings: { ...db.settings, nextReceiptNo: 1 },
        }
      const r = await uploadAll(client, id, data, (p) => setMsg(`Uploading… ${Math.round(p * 100)}%`))
      await cloud.connect(
        { ...base(), orgId: id, orgName: db.settings.storeName, lastPull: new Date().toISOString() },
        data !== db ? data : null,
      )
      toast(`Cloud ready — ${r.docs} records uploaded`)
      onDone?.()
    } catch (e) {
      setStep('choose')
      fail(e)
    }
  }
  const download = async () => {
    if (!(await askConfirm('This replaces the data on this device with the data from the cloud. Continue?'))) return
    setStep('working')
    setMsg('Downloading…')
    try {
      const d = await downloadAll(client, org.id, Number(f.days), (n) => setMsg(`Downloading… ${n} records`))
      await cloud.connect({ ...base(), orgId: org.id, orgName: org.name, lastPull: new Date().toISOString() }, d)
      toast('This device is now synced')
      onDone?.()
    } catch (e) {
      setStep('choose')
      fail(e)
    }
  }

  if (connected) {
    const st = cloud.status || {}
    const [l, c] = LABEL[st.state] || ['Starting…', 'var(--muted)']
    const out = st.state === 'signed-out',
      n = st.pending || 0
    // only this device stops syncing; changes not yet in the cloud are thrown away, so that is said first, with the count
    const disconnect = async () => {
      const ask = n
        ? `${changes(n)} on this device ${n === 1 ? 'has' : 'have'} not reached the cloud yet. Disconnecting throws ${n === 1 ? 'it' : 'them'} away: ${n === 1 ? 'it' : 'they'} will never reach the cloud.${out ? ' Sign in again instead to send them.' : ''} Disconnect anyway?`
        : 'Disconnect this device from the cloud? Only this device stops syncing; the other devices stay signed in. Data on this device stays.'
      if (await askConfirm(ask, n ? { ok: `Disconnect and lose ${changes(n)}` } : {})) cloud.disconnect()
    }
    return (
      <div>
        <div className="row" style={{ marginBottom: 10 }}>
          {out ? <CloudOff color="var(--danger)" /> : <CheckCircle2 color="var(--ok)" />}
          <div className="grow">
            <b>
              {out ? 'Signed out of' : 'Connected to'} {cfg.orgName || 'Sini Mart'} cloud
            </b>
            <div className="small muted">
              {cfg.email} · device {cfg.device}
            </div>
          </div>
        </div>
        <div className="small" style={{ color: c, fontWeight: 600 }}>
          {l}
          {n ? ` · ${changes(n)} waiting` : ''}
          {st.live ? ' · live' : ''}
        </div>
        {st.last && <div className="small muted">Last saved {fmtDT(st.last)}</div>}
        {st.error && (
          <div className="small" style={{ color: 'var(--danger)' }}>
            {st.error}
          </div>
        )}
        {out && <SignInAgain cloud={cloud} cfg={cfg} pending={n} onDone={onDone} />}
        <div className="small muted" style={{ margin: '8px 0' }}>
          This device keeps the last {cfg.retentionDays || 90} days of sales; older history stays in the cloud.
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {!out && (
            <button className="btn" onClick={() => cloud.syncNow()}>
              <RefreshCw size={16} />
              Sync now
            </button>
          )}
          <button className="btn danger" onClick={disconnect}>
            <LogOut size={16} />
            Disconnect this device
          </button>
        </div>
      </div>
    )
  }
  return (
    <div>
      {step === 'auth' && (
        <>
          <div className="small muted" style={{ marginBottom: 12 }}>
            Sign in once on each device with the owner's cloud account. Staff keep using their PINs.
          </div>
          {CHANNEL === 'beta' && (
            <div className="rv-warn" style={{ marginBottom: 12 }}>
              This is the beta app. Connect it to your shop's cloud only on a pilot till that is testing with real sales
              — never on a tester's phone.
            </div>
          )}
          <div className="grid2">
            <Field label="Email">
              <input
                className="input"
                type="email"
                autoComplete="username"
                value={f.email}
                onChange={(e) => setF({ ...f, email: e.target.value })}
              />
            </Field>
            <Field label="Password">
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                value={f.password}
                onChange={(e) => setF({ ...f, password: e.target.value })}
              />
            </Field>
          </div>
          <details style={{ marginBottom: 12 }}>
            <summary className="small muted">Advanced</summary>
            <Field label="Project URL">
              <input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} />
            </Field>
            <Field label="Publishable key">
              <input className="input" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} />
            </Field>
            <Field label="Sales history kept on this device">
              <select className="input" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })}>
                {[30, 60, 90, 180, 365].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </Field>
          </details>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button className="btn primary" disabled={!f.email || f.password.length < 6} onClick={() => auth(false)}>
              SIGN IN
            </button>
            <button className="btn" disabled={!f.email || f.password.length < 6} onClick={() => auth(true)}>
              Create owner account
            </button>
          </div>
        </>
      )}
      {step === 'choose' &&
        (org ? (
          <>
            <p>
              This account belongs to <b>{org.name}</b>. Download its data to this device and keep it in sync.
            </p>
            <button className="btn primary" onClick={download}>
              DOWNLOAD & CONNECT
            </button>
          </>
        ) : (
          <>
            <p>No Sini Mart cloud on this account yet. This device's data becomes the starting data for all shops.</p>
            {needsSetup(db) ? (
              <div className="rv-warn">
                Close this, set up the owner name and PIN on this device first, then connect to the cloud again.
              </div>
            ) : (
              <>
                {db.settings.demo && (
                  <label className="check">
                    <input type="checkbox" checked={clearDemo} onChange={(e) => setClearDemo(e.target.checked)} />
                    Start fresh: remove demo sales, shifts and stock history (keeps items, shops, staff and settings)
                  </label>
                )}
                <button className="btn primary" onClick={createAndUpload}>
                  CREATE CLOUD & UPLOAD
                </button>
              </>
            )}
          </>
        ))}
      {step === 'working' && <div className="muted">{msg}</div>}
      {step === 'sql' && (
        <>
          <p>
            <b>One-time setup:</b> open your Supabase project → <b>SQL Editor</b> → New query, paste the setup script,
            press <b>Run</b>. Then come back and sign in.
          </p>
          <button
            className="btn"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(setupSql)
                toast('Setup script copied')
              } catch {
                toast('Copy blocked — it is also in supabase/setup.sql')
              }
            }}
          >
            <Copy size={16} />
            Copy setup script
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              setStep('auth')
              setMsg('')
            }}
          >
            Back
          </button>
        </>
      )}
      {msg && step !== 'working' && (
        <div className="rv-warn" style={{ marginTop: 10 }}>
          {msg}
        </div>
      )}
    </div>
  )
}
