// Per-device hardware settings: receipt printer, cash drawer, customer display
import { useState } from 'react'
import { Tag, Printer, MonitorSmartphone, Usb, Cable, Smartphone, Wallet, Languages } from 'lucide-react'
import { Field, SwitchRow, toast } from './ui'
import { printerCfg, savePrinterCfg, connectPrinter, sendBytes, testBytes, openDrawer, isNativeApp, labelCfg, saveLabelCfg, connectLabelPrinter, pairedPrinters, scanBle, testLabel, labelLog, probeLabelPrinter } from './printer'
import { openCdsWindow, cdsSend, hasNativeDisplay } from './cds'
import { LangToggle } from './LangToggle'
import { getItemLayout, setItemLayout } from './SalePages'
import { isIOS } from './IosHint'

function LabelPrinterSettings({ native }) {
  const [c, setC] = useState(labelCfg())
  const [paired, setPaired] = useState(() => pairedPrinters())
  const [scanning, setScanning] = useState(false)
  const [log, setLog] = useState('')
  const [checking, setChecking] = useState(false)
  const check = async () => { setChecking(true); setLog(''); const l = await probeLabelPrinter(c.address); setChecking(false); setLog(l) }
  const findNearby = async () => { setScanning(true); const f = await scanBle(); setScanning(false); setPaired((cur) => { const m = new Map(cur.map((x) => [x.address, x])); f.forEach((x) => m.set(x.address, x)); return [...m.values()] }); toast(f.length ? f.length + ' nearby device(s) found — pick the one marked classic if there are two' : 'Nothing found. Switch the printer on and stay close.') }
  const set = (p) => { const n = { ...c, ...p }; setC(n); saveLabelCfg(n) }
  const modes = [['browser', 'Print dialog'], ['receipt', 'Same printer as receipts'], ...(native ? [['app', 'Another Bluetooth printer']] : []), ['serial', 'Serial / Bluetooth (PC)'], ['usb', 'USB (PC)']]
  const test = async () => { setLog(''); try { await testLabel(); toast('Test label sent'); if (c.mode === 'app') setLog(labelLog()) } catch (e) { toast('Label printer: ' + (e.message || e)); if (c.mode === 'app') setLog(labelLog()) } }
  return (
    <>
      <h4 style={{ marginTop: 22 }}><Tag size={16} /> Label printer for price tags <span className="muted small">(this device)</span></h4>
      <div className="small muted" style={{ marginBottom: 8 }}>Separate from the receipt printer. Price tags and barcode stickers are sent here when you press PRINT on the Price tags page.</div>
      <Field label="Print price tags with">
        <div className="seg" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>{modes.map(([k, l]) => <button key={k} className={c.mode === k ? 'on' : ''} onClick={() => set({ mode: k })}>{l}</button>)}</div>
      </Field>
      {c.mode === 'app' && <>
        <Field label="Paired Bluetooth printer">
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <select aria-label="Paired Bluetooth printer" className="input" style={{ minWidth: 220 }} value={c.address} onChange={(e) => { const o = paired.find((x) => x.address === e.target.value); set({ address: e.target.value, name: o?.name || '' }) }}>
              <option value="">— choose the label printer —</option>
              {paired.map((x) => <option key={x.address} value={x.address}>{(x.name || x.address) + (x.kind && x.kind !== 'paired' ? ' · ' + x.kind : '') + ' · ' + x.address.slice(-5)}</option>)}
            </select>
            <button className="btn" onClick={() => setPaired(pairedPrinters())}>Refresh list</button>
            <button className="btn" disabled={scanning} onClick={findNearby}>{scanning ? 'Searching (10 s)…' : 'Find nearby printers'}</button>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>{paired.length ? 'Pick your label printer from the phone\'s paired devices.' : 'No paired devices found. Turn the printer on, pair it in the phone\'s Bluetooth settings (PIN is often 0000 or 1234), then press Refresh list. The Sini Mart app also needs the Bluetooth permission.'}</div>
        </Field>
      </>}
      {c.mode === 'usb' && <button className="btn" onClick={async () => { try { await connectLabelPrinter(); toast('USB label printer chosen') } catch (e) { toast(e.message || String(e)) } }}><Usb size={16} />Choose USB label printer</button>}
      {c.mode === 'serial' && <><button className="btn" onClick={async () => { try { await connectLabelPrinter(); toast('Label printer port chosen') } catch (e) { toast(e.message || String(e)) } }}><Cable size={16} />Choose printer port</button>
        <Field label="Baud rate"><select className="input" style={{ width: 160 }} value={c.baud || 9600} onChange={(e) => set({ baud: Number(e.target.value) })}>{[9600, 19200, 38400, 115200].map((b) => <option key={b}>{b}</option>)}</select></Field></>}
      {c.mode !== 'browser' && <>
        <div className="grid2" style={{ marginTop: 12 }}>
          <Field label="Printer language"><select className="input" value={c.lang} onChange={(e) => set({ lang: e.target.value })}><option value="tspl">TSPL — Xprinter, TSC, Gprinter, most label printers</option><option value="escpos">ESC/POS image — Phomemo, small thermal printers</option></select></Field>
          <Field label="Print quality (dpi)"><select className="input" value={c.dpi} onChange={(e) => set({ dpi: Number(e.target.value) })}><option value={203}>203 dpi (standard)</option><option value={300}>300 dpi (sharper)</option><option value={600}>600 dpi (finest)</option></select></Field>
          <Field label="Darkness"><select className="input" value={c.density} onChange={(e) => set({ density: Number(e.target.value) })}>{[4, 6, 8, 10, 12, 15].map((n) => <option key={n} value={n}>{n}{n === 8 ? ' (normal)' : ''}</option>)}</select></Field>
        </div>
        {c.lang === 'tspl' && <Field label="Gap between labels"><select className="input" style={{ width: 160 }} value={c.gap} onChange={(e) => set({ gap: Number(e.target.value) })}>{[2, 3, 4].map((n) => <option key={n} value={n}>{n} mm</option>)}</select></Field>}
        {c.lang === 'escpos' && <SwitchRow label="Feed to the next label after printing" hint="Turn off if the printer skips a label each time" checked={c.formFeed} onChange={(v) => set({ formFeed: v })} />}
        <div className="row" style={{ marginTop: 12, gap: 8, flexWrap: 'wrap' }}><button className="btn" disabled={c.mode === 'app' && !c.address} onClick={test}><Printer size={16} />Print a test label</button>
          {c.mode === 'app' && <button className="btn" disabled={!c.address || checking} onClick={check}>{checking ? 'Checking…' : 'Check connection'}</button>}</div>
        {c.mode === 'app' && log && <div style={{ marginTop: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}><b className="small">What happened</b><button className="btn sm" onClick={() => { try { navigator.clipboard.writeText(log); toast('Copied — paste it to Claude') } catch { toast('Select the text and copy it') } }}>Copy</button></div>
          <pre className="small" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: 'var(--bg-2, #f4f4f5)', padding: 10, borderRadius: 8, maxHeight: 260, overflow: 'auto', userSelect: 'text' }}>{log}</pre>
        </div>}
        <div className="small muted" style={{ marginTop: 6 }}>Pick the dpi your printer is built for (printed on its label or spec sheet — often 203, many are 300). If a label comes out too small, raise it; too big or cut off, lower it. Not sure of the language? Try TSPL first; if the test label comes out blank or as junk characters, switch to ESC/POS. Set the label size on the Price tags page to match the roll.</div>
      </>}
    </>
  )
}

export function DeviceSettings({ db, pos }) {
  const [c, setC] = useState(printerCfg())
  const set = (p) => { const n = { ...c, ...p }; setC(n); savePrinterCfg(n) }
  const native = isNativeApp()
  const [layout, setLayout] = useState(getItemLayout())
  const test = async () => { try { await sendBytes(testBytes(c.width)); toast('Test page sent') } catch (e) { toast('Printer: ' + (e.message || e)) } }
  return (
    <div>
      {pos && <>
        <h4><Languages size={16} /> Language on this POS</h4>
        <div style={{ marginBottom: 18 }}><LangToggle /></div>
        <h4>Items on the sales screen</h4>
        <div className="seg" style={{ marginBottom: 6 }}>{[['grid', 'Tiles (pictures)'], ['list', 'List (names & prices)']].map(([k, l]) => <button key={k} className={layout === k ? 'on' : ''} onClick={() => { setItemLayout(k); setLayout(k) }}>{l}</button>)}</div>
        <div className="small muted" style={{ marginBottom: 18 }}>List suits small screens (Sunmi V3 Plus) and long item names. Favourite pages always show tiles.</div>
      </>}
      <h4><Printer size={16} /> Receipt printer & cash drawer <span className="muted small">(this device)</span></h4>
      {isIOS() && <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}><Smartphone size={16} />iPhone / iPad: receipts print through AirPrint (the print dialog) — choose <b>&nbsp;Automatic&nbsp;</b> or <b>&nbsp;Print dialog</b>. USB / Bluetooth receipt printers and cash drawers can't be used from Safari; use an Android till for those.</div>}
      {native && <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}><Smartphone size={16} />Running in the Sini Mart Android app — a USB printer plugged in, or the built-in Sunmi / iMin printer, is used automatically.</div>}
      {!native && !isIOS() && /Android/i.test(navigator.userAgent) && <div className="rv-warn" style={{ background: 'var(--brand-50)', color: 'var(--brand-700)' }}><Smartphone size={16} />You are in a browser, and Android browsers can't use this printer. On the iMin / Sunmi, open the Sini Mart Android app (SiniMart.apk) instead: it prints to a USB or built-in printer by itself (allow USB access the first time Android asks).</div>}
      <Field label="Print with">
        <div className="seg" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
          {[['auto', native ? 'Built-in printer' : 'Automatic'], ['usb', 'USB printer'], ['serial', 'Serial / Bluetooth (PC)'], ['browser', 'Print dialog']].map(([k, l]) => <button key={k} className={c.mode === k ? 'on' : ''} onClick={() => set({ mode: k })}>{l}</button>)}
        </div>
      </Field>
      {c.mode === 'usb' && <button className="btn" onClick={async () => { try { await connectPrinter('usb'); toast('USB printer connected') } catch (e) { toast(e.message || String(e)) } }}><Usb size={16} />Choose USB printer</button>}
      {c.mode === 'serial' && <><button className="btn" onClick={async () => { try { await connectPrinter('serial'); toast('Printer port chosen') } catch (e) { toast(e.message || String(e)) } }}><Cable size={16} />Choose printer port</button>
        <Field label="Baud rate"><select className="input" style={{ width: 160 }} value={c.baud || 9600} onChange={(e) => set({ baud: Number(e.target.value) })}>{[9600, 19200, 38400, 115200].map((b) => <option key={b}>{b}</option>)}</select></Field></>}
      <div className="grid2" style={{ marginTop: 12 }}>
        <Field label="Paper width"><select className="input" value={c.width} onChange={(e) => set({ width: Number(e.target.value) })}><option value={48}>80 mm (48 characters)</option><option value={42}>80 mm (42 characters)</option><option value={32}>58 mm (32 characters)</option></select></Field>
        <Field label="Copies per receipt"><select className="input" value={c.copies} onChange={(e) => set({ copies: Number(e.target.value) })}>{[1, 2].map((n) => <option key={n}>{n}</option>)}</select></Field>
      </div>
      <SwitchRow label="Print receipt automatically after each sale" checked={c.autoPrint} onChange={(v) => set({ autoPrint: v })} />
      <SwitchRow label="Open cash drawer on cash payments" hint="The drawer must be plugged into the receipt printer" checked={c.drawerOnCash} onChange={(v) => set({ drawerOnCash: v })} />
      <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn" disabled={c.mode === 'browser' || (c.mode === 'auto' && !native)} onClick={test}><Printer size={16} />Test print</button>
        <button className="btn" disabled={c.mode === 'browser' || (c.mode === 'auto' && !native)} onClick={() => openDrawer()}><Wallet size={16} />Test cash drawer</button>
        {native && window.SiniMartNative?.openSettings && <button className="btn" onClick={() => window.SiniMartNative.openSettings()}><Smartphone size={16} />App settings (printer, POS / Back Office)</button>}
      </div>
      <LabelPrinterSettings native={native} />
      <h4 style={{ marginTop: 22 }}><MonitorSmartphone size={16} /> Customer display</h4>
      {native ? <div className="small">{hasNativeDisplay() ? 'Second screen found — the customer display opens on it automatically.' : 'No second screen on this device.'}</div>
        : <><div className="small muted" style={{ marginBottom: 8 }}>PC with a second monitor: open the display, then drag or full-screen it on the customer monitor. Android POS with a second screen: use the Sini Mart Android app — it opens there automatically.</div>
          <button className="btn" onClick={async () => { await openCdsWindow(); setTimeout(() => cdsSend({ type: 'idle', store: db.stores?.[0]?.name }), 800) }}><MonitorSmartphone size={16} />Open customer display</button></>}
    </div>
  )
}
