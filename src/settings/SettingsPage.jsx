// Back Office → Settings.
import { useState, useEffect, useRef } from 'react'
import { Download, Plus, Upload } from 'lucide-react'
import { migrate } from '../core/data'
import { downloadFile } from '../core/format'
import { toast, askConfirm, rowButton } from '../core/ui'
import { sameName } from '../core/valid'
import { DeviceSettings } from '../devices/Devices'
import { CloudSync } from './Cloud'
import { DuitNowCard } from './DuitNowCard'
import { PriceLevelsCard } from './PriceLevelsCard'
import { AlertsCard } from './AlertsCard'
import { PosOptionsCard } from './PosOptionsCard'
import { settingsErrors, cleanSettings, SETTINGS_NEVER_FROM_FORM } from './settingsRules'
import { DangerZone } from './DangerZone'
import { storedOf } from '../core/sorted'
import { StoreSettings, FeatureSettings, TaxEditor } from './SettingsCards'

const SET_TABS = [
  ['shop', 'Shop rules'],
  ['pos', 'Payments & POS'],
  ['alerts', 'Owner alerts'],
  ['device', 'This device'],
  ['cloud', 'Cloud & data'],
]
export function SettingsPage({ db, setDb, cloud, user }) {
  const [tab, setTab] = useState(() => {
    try {
      return sessionStorage.getItem('sinimart-set-tab') || 'shop'
    } catch {
      return 'shop'
    }
  })
  useEffect(() => {
    try {
      sessionStorage.setItem('sinimart-set-tab', tab)
    } catch {
      /* */
    }
  }, [tab])

  const s = db.settings
  const [f, setF0] = useState(s)
  // remember what the form started from, so saving writes only the fields that were changed here
  const base = useRef(s)
  const setF = (v, fresh) => {
    if (fresh) base.current = v
    setF0(v)
  }
  // the shop settings that arrive from the cloud after this page was opened show up here, as long as nothing was typed yet
  useEffect(() => {
    if (JSON.stringify(f) === JSON.stringify(base.current) && JSON.stringify(s) !== JSON.stringify(f)) setF(s, true)
  }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  const [tax, setTax] = useState(null)
  const fileRef = useRef()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const [errs, setErrs] = useState({})
  const save = () => {
    const e = settingsErrors(f)
    setErrs(e)
    if (Object.keys(e).length) {
      toast('Not saved — fix the fields marked in red')
      return
    }
    const clean = { ...f, ...cleanSettings(f) }
    const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null)
    const changed = Object.keys(clean).filter(
      (k) => !SETTINGS_NEVER_FROM_FORM.includes(k) && !same(clean[k], base.current[k]),
    )
    if (!changed.length) {
      toast('Nothing to save — no changes')
      return
    }
    // someone else (another device or tab) changed the same field after this page was opened
    const clash = changed.filter((k) => !same(db.settings[k], base.current[k]))
    const go = () => {
      setDb((d) => {
        for (const k of changed) d.settings[k] = clean[k]
        return d
      })
      base.current = { ...base.current, ...Object.fromEntries(changed.map((k) => [k, clean[k]])) }
      toast(`Settings saved (${changed.length} change${changed.length === 1 ? '' : 's'})`)
    }
    if (clash.length) {
      askConfirm(
        <>
          <b>This page is out of date</b>
          <p>
            {clash.length} field{clash.length === 1 ? ' was' : 's were'} changed somewhere else after you opened it.
            Save your version anyway?
          </p>
        </>,
        { ok: 'SAVE MINE' },
      ).then((ok) => ok && go())
      return
    }
    go()
  }
  // a tax needs a name nobody else uses and a rate from 0 to 100 %
  const taxNameErr =
    tax &&
    (!tax.name.trim()
      ? 'Type the name, e.g. SST'
      : db.taxes.some((t) => t.id !== tax.id && sameName(t.name, tax.name))
        ? `There is already a tax called ${tax.name.trim()}`
        : '')
  const taxRateErr =
    tax &&
    (tax.rate === '' || !isFinite(Number(tax.rate))
      ? 'Type the rate'
      : Number(tax.rate) < 0 || Number(tax.rate) > 100
        ? 'From 0 to 100 %'
        : '')
  const taxErr = tax ? taxNameErr || taxRateErr : ''
  const live = (k, v) => {
    setF({ ...f, [k]: v })
    base.current = { ...base.current, [k]: v }
    setDb((d) => {
      d.settings[k] = v
      return d
    })
  }
  return (
    <div style={{ maxWidth: 760 }}>
      <div className="seg settings-tabs" role="tablist" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
        {SET_TABS.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? 'on' : ''}
            onClick={() => setTab(k)}
          >
            {l}
          </button>
        ))}
      </div>
      {tab === 'cloud' && cloud && (
        <div className="card card-pad">
          <h4>Cloud sync — all shops & devices</h4>
          <CloudSync db={db} cloud={cloud} app="bo" />
        </div>
      )}
      <StoreSettings tab={tab} errs={errs} f={f} set={set} setF={setF} save={save} />

      {tab === 'device' && (
        <div className="card card-pad">
          <DeviceSettings db={db} />
        </div>
      )}
      {tab === 'pos' && (
        <>
          <div className="card card-pad">
            <DuitNowCard db={db} setDb={setDb} />
          </div>
          <PosOptionsCard db={db} setDb={setDb} />
          <PriceLevelsCard db={db} setDb={setDb} />
        </>
      )}
      {tab === 'alerts' && <AlertsCard db={db} setDb={setDb} />}

      <FeatureSettings tab={tab} f={f} live={live} setF={setF} base={base} setDb={setDb} />

      {tab === 'shop' && (
        <div className="card card-pad">
          <div className="row" style={{ marginBottom: 8 }}>
            <h4 className="grow" style={{ margin: 0 }}>
              Taxes
            </h4>
            <button
              className="btn sm"
              onClick={() => setTax({ id: null, name: '', rate: '', inclusive: false, enabled: true })}
            >
              <Plus size={14} />
              Add tax
            </button>
          </div>
          {db.taxes.map((t) => (
            <div key={t.id} className="list-item" {...rowButton(() => setTax({ ...t, rate: t.badRate ? '' : t.rate }))}>
              <span className="grow">
                {t.name}
                {t.badRate && (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    Switched off: its rate ({t.rate}%) is not 0–100 %. Open it to set a correct rate, or delete it.
                  </div>
                )}
              </span>
              <span className="muted">
                {t.rate}% · {t.inclusive ? 'included in price' : 'added to price'} ·{' '}
                {db.items.filter((i) => i.taxIds.includes(t.id)).length} items
              </span>
            </div>
          ))}
          {!db.taxes.length && <div className="muted">No taxes</div>}
        </div>
      )}

      {tab === 'cloud' && (
        <div className="card card-pad">
          <h4>Data</h4>
          <div className="muted small" style={{ marginBottom: 12 }}>
            {cloud?.cfg?.orgId
              ? 'Everything is saved in the cloud. A backup file is still handy before big changes.'
              : 'All data is stored in this browser on this device. Back it up regularly — or turn on cloud sync.'}
            {db.settings.demo ? ' This device still has demo data — remove it in Settings → Go live.' : ''}
          </div>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button
              className="btn"
              onClick={() =>
                downloadFile(
                  `sinimart-backup-${new Date().toISOString().slice(0, 10)}.json`,
                  JSON.stringify(storedOf(db)),
                  'application/json',
                )
              }
            >
              <Download size={16} />
              Backup
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              hidden
              onChange={async (e) => {
                const fl = e.target.files[0]
                if (!fl) return
                try {
                  const d = JSON.parse(await fl.text())
                  if (!d.items || !d.settings) throw 0
                  const md = migrate(d)
                  setDb(() => md)
                  setF(md.settings, true)
                  toast('Backup restored')
                } catch {
                  toast('Not a valid backup file')
                }
                e.target.value = ''
              }}
            />
            <button className="btn" onClick={() => fileRef.current.click()}>
              <Upload size={16} />
              Restore
            </button>
          </div>
        </div>
      )}
      {tab === 'cloud' && <DangerZone db={db} setDb={setDb} user={user} />}

      <TaxEditor
        tax={tax}
        setTax={setTax}
        setDb={setDb}
        taxErr={taxErr}
        taxNameErr={taxNameErr}
        taxRateErr={taxRateErr}
        db={db}
      />
    </div>
  )
}
