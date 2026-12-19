// Per-device hardware settings: receipt printer, cash drawer, customer display
import { useState } from 'react'
import { Tag, Printer, MonitorSmartphone, Usb, Cable, Smartphone, Wallet, Languages, Check } from 'lucide-react'
import { Field, SwitchRow, toast } from '../core/ui'
import {
  printerCfg,
  savePrinterCfg,
  connectPrinter,
  sendBytes,
  testBytes,
  openDrawer,
  isNativeApp,
  labelCfg,
  saveLabelCfg,
  connectLabelPrinter,
  pairedPrinters,
  scanBle,
  testLabel,
  labelLog,
  probeLabelPrinter,
} from './printer'
import { openCdsWindow, cdsSend, hasNativeDisplay } from '../sales/cds'
import { THEMES, getCdsCfg, saveCdsCfg, resolveTheme, suggestDates, manualActive } from '../sales/cdsThemes'
import { LangToggle } from '../core/LangToggle'
import { getItemLayout, setItemLayout } from '../sales/SalePages'
import { isIOS } from '../core/IosHint'
import { appHas, tell } from '../core/native'

// Plain-language result from the Android connection log (the log itself stays under "Details").
const RANK = { paired: 0, 'classic+BLE': 1, classic: 2, unknown: 3, BLE: 4 }
function tidyPrinters(list) {
  const byName = new Map()
  for (const x of list) {
    const k = (x.name || x.address).trim().toLowerCase(),
      cur = byName.get(k)
    if (!cur || (RANK[x.kind] ?? 3) < (RANK[cur.kind] ?? 3)) byName.set(k, x)
  }
  return [...byName.values()]
}
function plainResult(log, sent) {
  const has = (t) => log.includes(t)
  if (has('Update the Sini Mart Android app'))
    return { ok: false, text: 'Please update the Sini Mart app on this device first.' }
  if (has('permission NOT granted') || has('permission refused'))
    return {
      ok: false,
      text: 'Sini Mart is not allowed to use Bluetooth. Open Settings → Apps → Sini Mart → Permissions, and allow "Nearby devices".',
    }
  if (has('Bluetooth is switched off')) return { ok: false, text: 'Bluetooth is off. Turn it on and try again.' }
  if (has('No Bluetooth on this device')) return { ok: false, text: 'This device has no Bluetooth.' }
  if (has('printer answered')) return { ok: true, text: 'Connected. The printer is ready.' }
  if (has('RESULT: connected')) return { ok: true, text: 'Connected to the printer.' }
  if (sent || has('Sent '))
    return {
      ok: true,
      text: 'Test label sent. If nothing came out, check the label roll is loaded and the cover is shut.',
    }
  if (has('Pairing result: not paired') || has('Pairing failed') || has('refused to start pairing'))
    return {
      ok: false,
      text: 'The printer did not pair. Switch it off and on, try again, and accept the pairing message if one pops up.',
    }
  return {
    ok: false,
    text: "Can't reach the printer. Make sure it is switched on and close by, and close the Clabel app (Settings → Apps → Clabel trade → Force stop). Then try again.",
  }
}

function LabelPrinterSettings({ native }) {
  const [c, setC] = useState(labelCfg())
  const [paired, setPaired] = useState(() => tidyPrinters(pairedPrinters()))
  const [scanning, setScanning] = useState(false)
  const [log, setLog] = useState('')
  const [result, setResult] = useState(null)
  const [details, setDetails] = useState(false)
  const [more, setMore] = useState(false)
  const [checking, setChecking] = useState(false)
  const set = (p) => {
    const n = { ...c, ...p }
    setC(n)
    saveLabelCfg(n)
  }
  const show = (l, sent) => {
    setLog(l)
    setDetails(false)
    setResult(plainResult(l, sent))
  }
  const check = async () => {
    setChecking(true)
    setResult(null)
    const l = await probeLabelPrinter(c.address)
    setChecking(false)
    show(l)
  }
  const search = async () => {
    setScanning(true)
    setResult(null)
    const f = await scanBle()
    setScanning(false)
    const list = tidyPrinters([...pairedPrinters(), ...f])
    setPaired(list)
    if (!c.address && list.length === 1) set({ address: list[0].address, name: list[0].name || '' })
    toast(
      list.length
        ? 'Pick your label printer from the list'
        : 'No printer found. Switch the printer on and keep it close.',
    )
  }
  const modes = [
    ['browser', 'Print dialog'],
    ['receipt', 'Same printer as receipts'],
    ...(native ? [['app', 'Another Bluetooth printer']] : []),
    ['serial', 'Serial / Bluetooth (PC)'],
    ['usb', 'USB (PC)'],
  ]
  const test = async () => {
    setResult(null)
    try {
      await testLabel()
      if (c.mode === 'app') show(await labelLog(), true)
      else toast('Test label sent')
    } catch (e) {
      if (c.mode === 'app') show((await labelLog()) || String(e.message || e))
      else toast('Label printer: ' + (e.message || e))
    }
  }
  return (
    <>
      <h4 style={{ marginTop: 22 }}>
        <Tag size={16} /> Label printer for price tags <span className="muted small">(this device)</span>
      </h4>
      <div className="small muted" style={{ marginBottom: 8 }}>
        Separate from the receipt printer. Price tags and barcode stickers are sent here when you press PRINT on the
        Price tags page.
      </div>
      <Field label="Print price tags with">
        <div className="seg" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          {modes.map(([k, l]) => (
            <button key={k} className={c.mode === k ? 'on' : ''} onClick={() => set({ mode: k })}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      {c.mode === 'app' && (
        <>
          <Field label="Label printer">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <select
                aria-label="Label printer"
                className="input"
                style={{ minWidth: 220 }}
                value={c.address}
                onChange={(e) => {
                  const o = paired.find((x) => x.address === e.target.value)
                  set({ address: e.target.value, name: o?.name || '' })
                  setResult(null)
                }}
              >
                <option value="">— choose your label printer —</option>
                {c.address && !paired.some((x) => x.address === c.address) && (
                  <option value={c.address}>{c.name || 'Saved printer'}</option>
                )}
                {paired.map((x) => (
                  <option key={x.address} value={x.address}>
                    {x.name || 'Unnamed printer'}
                  </option>
                ))}
              </select>
              <button className="btn" disabled={scanning} onClick={search}>
                {scanning ? 'Searching…' : 'Search for printers'}
              </button>
            </div>
            <div className="small muted" style={{ marginTop: 6 }}>
              Switch the printer on, then press Search. Close the Clabel app first: the printer can only connect to one
              app at a time.
            </div>
          </Field>
        </>
      )}
      {c.mode === 'usb' && (
        <button
          className="btn"
          onClick={async () => {
            try {
              await connectLabelPrinter()
              toast('USB label printer chosen')
            } catch (e) {
              toast(e.message || String(e))
            }
          }}
        >
          <Usb size={16} />
          Choose USB label printer
        </button>
      )}
      {c.mode === 'serial' && (
        <>
          <button
            className="btn"
            onClick={async () => {
              try {
                await connectLabelPrinter()
                toast('Label printer port chosen')
              } catch (e) {
                toast(e.message || String(e))
              }
            }}
          >
            <Cable size={16} />
            Choose printer port
          </button>
          <Field label="Baud rate">
            <select
              className="input"
              style={{ width: 160 }}
              value={c.baud || 9600}
              onChange={(e) => set({ baud: Number(e.target.value) })}
            >
              {[9600, 19200, 38400, 115200].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </Field>
        </>
      )}
      {c.mode !== 'browser' && (
        <>
          <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" disabled={c.mode === 'app' && !c.address} onClick={test}>
              <Printer size={16} />
              Print a test label
            </button>
            {c.mode === 'app' && (
              <button className="btn" disabled={!c.address || checking} onClick={check}>
                {checking ? 'Checking…' : 'Check connection'}
              </button>
            )}
          </div>
          {c.mode === 'app' && result && (
            <div
              className="rv-warn"
              style={{
                marginTop: 10,
                background: result.ok ? '#e8f6ee' : '#fdecea',
                color: result.ok ? '#1d6b3f' : '#9b2c2c',
              }}
            >
              <span style={{ flex: 1 }}>
                {result.ok && <Check size={14} aria-hidden="true" />} {result.text}
              </span>
              {log && (
                <button className="btn sm" style={{ marginLeft: 8 }} onClick={() => setDetails(!details)}>
                  {details ? 'Hide details' : 'Details'}
                </button>
              )}
            </div>
          )}
          {c.mode === 'app' && result && details && log && (
            <div style={{ marginTop: 6 }}>
              <div className="small muted" style={{ marginBottom: 4 }}>
                For support only.{' '}
                <button
                  className="btn sm"
                  onClick={() => {
                    try {
                      navigator.clipboard.writeText(log)
                      toast('Copied')
                    } catch {
                      toast('Select the text and copy it')
                    }
                  }}
                >
                  Copy
                </button>
              </div>
              <pre
                className="small"
                style={{
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  background: 'var(--bg-2, #f4f4f5)',
                  padding: 10,
                  borderRadius: 8,
                  maxHeight: 220,
                  overflow: 'auto',
                  userSelect: 'text',
                }}
              >
                {log}
              </pre>
            </div>
          )}
          <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setMore(!more)}>
            {more ? 'Hide printer settings' : 'More printer settings'}
          </button>
          {more && (
            <>
              <div className="grid2" style={{ marginTop: 8 }}>
                <Field label="Printer language">
                  <select className="input" value={c.lang} onChange={(e) => set({ lang: e.target.value })}>
                    <option value="tspl">TSPL — Xprinter, TSC, Gprinter, most label printers</option>
                    <option value="escpos">ESC/POS image — Phomemo, small thermal printers</option>
                  </select>
                </Field>
                <Field label="Print quality (dpi)">
                  <select className="input" value={c.dpi} onChange={(e) => set({ dpi: Number(e.target.value) })}>
                    <option value={203}>203 dpi (standard)</option>
                    <option value={300}>300 dpi (sharper)</option>
                    <option value={600}>600 dpi (finest)</option>
                  </select>
                </Field>
                <Field label="Darkness">
                  <select
                    className="input"
                    value={c.density}
                    onChange={(e) => set({ density: Number(e.target.value) })}
                  >
                    {[4, 6, 8, 10, 12, 15].map((n) => (
                      <option key={n} value={n}>
                        {n}
                        {n === 8 ? ' (normal)' : ''}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              {c.lang === 'tspl' && (
                <Field label="Gap between labels">
                  <select
                    className="input"
                    style={{ width: 160 }}
                    value={c.gap}
                    onChange={(e) => set({ gap: Number(e.target.value) })}
                  >
                    {[2, 3, 4].map((n) => (
                      <option key={n} value={n}>
                        {n} mm
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {c.lang === 'escpos' && (
                <SwitchRow
                  label="Feed to the next label after printing"
                  hint="Turn off if the printer skips a label each time"
                  checked={c.formFeed}
                  onChange={(v) => set({ formFeed: v })}
                />
              )}
              <div className="small muted" style={{ marginTop: 6 }}>
                Most label printers work with the first options. Label too small? Raise the print quality. Cut off?
                Lower it. Blank or strange characters? Switch the language. Set the label size on the Price tags page to
                match the roll.
              </div>
            </>
          )}
        </>
      )}
    </>
  )
}

export function DeviceSettings({ db, pos }) {
  const [c, setC] = useState(printerCfg())
  const set = (p) => {
    const n = { ...c, ...p }
    setC(n)
    savePrinterCfg(n)
  }
  const native = isNativeApp()
  const [layout, setLayout] = useState(getItemLayout())
  const test = async () => {
    try {
      await sendBytes(testBytes(c.width))
      toast('Test page sent')
    } catch (e) {
      toast('Printer: ' + (e.message || e))
    }
  }
  return (
    <div>
      <h4 style={{ marginTop: 0 }}>
        <MonitorSmartphone size={16} /> Customer display
      </h4>
      <CdsLook db={db} />
      {native ? (
        <div className="small">
          {hasNativeDisplay()
            ? 'Second screen found — the customer display opens on it automatically.'
            : 'No second screen on this device.'}
        </div>
      ) : (
        <>
          <div className="small muted" style={{ marginBottom: 8 }}>
            PC with a second monitor: open the display, then drag or full-screen it on the customer monitor. Android POS
            with a second screen: use the Sini Mart Android app — it opens there automatically.
          </div>
          <button
            className="btn"
            onClick={() => {
              cdsSend({ type: 'idle', store: db.stores?.[0]?.name })
              openCdsWindow()
            }}
          >
            <MonitorSmartphone size={16} />
            Open customer display
          </button>
        </>
      )}
      <div style={{ height: 18 }} />
      {pos && (
        <>
          <h4>
            <Languages size={16} /> Language on this POS
          </h4>
          <div style={{ marginBottom: 18 }}>
            <LangToggle />
          </div>
          <h4>Items on the sales screen</h4>
          <div className="seg" style={{ marginBottom: 6 }}>
            {[
              ['grid', 'Tiles (pictures)'],
              ['list', 'List (names & prices)'],
            ].map(([k, l]) => (
              <button
                key={k}
                className={layout === k ? 'on' : ''}
                onClick={() => {
                  setItemLayout(k)
                  setLayout(k)
                }}
              >
                {l}
              </button>
            ))}
          </div>
          <div className="small muted" style={{ marginBottom: 18 }}>
            List suits small screens (Sunmi V3 Plus) and long item names. Favourite pages always show tiles.
          </div>
        </>
      )}
      <h4>
        <Printer size={16} /> Receipt printer & cash drawer <span className="muted small">(this device)</span>
      </h4>
      {isIOS() && (
        <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>
          <Smartphone size={16} />
          iPhone / iPad: receipts print through AirPrint (the print dialog) — choose <b>
            &nbsp;Automatic&nbsp;
          </b> or <b>&nbsp;Print dialog</b>. USB / Bluetooth receipt printers and cash drawers can't be used from
          Safari; use an Android till for those.
        </div>
      )}
      {native && (
        <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>
          <Smartphone size={16} />
          Running in the Sini Mart Android app — a USB printer plugged in, or the built-in Sunmi / iMin printer, is used
          automatically.
        </div>
      )}
      {!native && !isIOS() && /Android/i.test(navigator.userAgent) && (
        <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}>
          <Smartphone size={16} />
          You are in a browser, and Android browsers can't use this printer. On the iMin / Sunmi, open the Sini Mart
          Android app (SiniMart.apk) instead: it prints to a USB or built-in printer by itself (allow USB access the
          first time Android asks).
        </div>
      )}
      <Field label="Print with">
        <div className="seg" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          {[
            ['auto', native ? 'Built-in printer' : 'Automatic'],
            ['usb', 'USB printer'],
            ['serial', 'Serial / Bluetooth (PC)'],
            ['browser', 'Print dialog'],
          ].map(([k, l]) => (
            <button key={k} className={c.mode === k ? 'on' : ''} onClick={() => set({ mode: k })}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      {c.mode === 'usb' && (
        <button
          className="btn"
          onClick={async () => {
            try {
              await connectPrinter('usb')
              toast('USB printer connected')
            } catch (e) {
              toast(e.message || String(e))
            }
          }}
        >
          <Usb size={16} />
          Choose USB printer
        </button>
      )}
      {c.mode === 'serial' && (
        <>
          <button
            className="btn"
            onClick={async () => {
              try {
                await connectPrinter('serial')
                toast('Printer port chosen')
              } catch (e) {
                toast(e.message || String(e))
              }
            }}
          >
            <Cable size={16} />
            Choose printer port
          </button>
          <Field label="Baud rate">
            <select
              className="input"
              style={{ width: 160 }}
              value={c.baud || 9600}
              onChange={(e) => set({ baud: Number(e.target.value) })}
            >
              {[9600, 19200, 38400, 115200].map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </Field>
        </>
      )}
      <div className="grid2" style={{ marginTop: 12 }}>
        <Field label="Paper width">
          <select className="input" value={c.width} onChange={(e) => set({ width: Number(e.target.value) })}>
            <option value={48}>80 mm (48 characters)</option>
            <option value={42}>80 mm (42 characters)</option>
            <option value={32}>58 mm (32 characters)</option>
          </select>
        </Field>
        <Field label="Copies per receipt">
          <select className="input" value={c.copies} onChange={(e) => set({ copies: Number(e.target.value) })}>
            {[1, 2].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </Field>
      </div>
      <SwitchRow
        label="Print receipt automatically after each sale"
        checked={c.autoPrint}
        onChange={(v) => set({ autoPrint: v })}
      />
      <SwitchRow
        label="Open cash drawer on cash payments"
        hint="The drawer must be plugged into the receipt printer"
        checked={c.drawerOnCash}
        onChange={(v) => set({ drawerOnCash: v })}
      />
      <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn" disabled={c.mode === 'browser' || (c.mode === 'auto' && !native)} onClick={test}>
          <Printer size={16} />
          Test print
        </button>
        <button
          className="btn"
          disabled={c.mode === 'browser' || (c.mode === 'auto' && !native)}
          onClick={() => openDrawer()}
        >
          <Wallet size={16} />
          Test cash drawer
        </button>
        {native && appHas('openSettings') && (
          <button className="btn" onClick={() => tell('openSettings')}>
            <Smartphone size={16} />
            App settings (printer, POS / Back Office)
          </button>
        )}
      </div>
      <LabelPrinterSettings native={native} />
    </div>
  )
}

// festive look for the customer display: Auto follows the calendar, or force one theme / switch off
function CdsLook({ db }) {
  const [cfg, setCfg] = useState(getCdsCfg)
  const set = (patch) => {
    const c = saveCdsCfg(patch)
    setCfg(c)
    cdsSend({ type: 'idle', store: db.stores?.[0]?.name })
  }
  const today = resolveTheme({ theme: 'auto' })
  const manual = cfg.theme !== 'auto' && cfg.theme !== 'off'
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="grid2">
        <Field
          label="Festive theme"
          hint={
            cfg.theme === 'auto'
              ? `Auto: ${today ? today.name : 'no festival today — normal look'}`
              : cfg.theme === 'off'
                ? undefined
                : manualActive(cfg)
                  ? 'Showing now'
                  : 'Not today — the normal look is used'
          }
        >
          <select
            className="input"
            value={cfg.theme}
            onChange={(e) => {
              const t = e.target.value
              set(t === 'auto' || t === 'off' ? { theme: t, from: '', to: '' } : { theme: t, ...suggestDates(t) })
            }}
          >
            <option value="auto">Auto (by date)</option>
            <option value="off">Off (normal Sini Mart look)</option>
            {Object.entries(THEMES).map(([k, t]) => (
              <option key={k} value={k}>
                {t.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Promo line on the welcome screen (optional)" hint="Example: Raya hamper from RM 49.90">
          <input
            className="input"
            maxLength={70}
            value={cfg.promo}
            onChange={(e) => setCfg({ ...cfg, promo: e.target.value })}
            onBlur={() => set({ promo: cfg.promo })}
          />
        </Field>
      </div>
      {manual && (
        <div className="grid2" style={{ marginTop: 8 }}>
          <Field label="Show from" hint="Leave both empty to show it all the time">
            <input
              className="input"
              type="date"
              value={cfg.from || ''}
              max={cfg.to || undefined}
              onChange={(e) => set({ from: e.target.value })}
            />
          </Field>
          <Field label="Show until" hint="Outside these dates the normal Sini Mart look is used">
            <input
              className="input"
              type="date"
              value={cfg.to || ''}
              min={cfg.from || undefined}
              onChange={(e) => set({ to: e.target.value })}
            />
          </Field>
        </div>
      )}
    </div>
  )
}
