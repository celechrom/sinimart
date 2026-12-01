// Per-device hardware settings: receipt printer, cash drawer, customer display
import { useState } from 'react'
import { Printer, MonitorSmartphone, Usb, Cable, Smartphone, Wallet, Languages } from 'lucide-react'
import { Field, SwitchRow, toast } from './ui'
import { printerCfg, savePrinterCfg, connectPrinter, sendBytes, testBytes, openDrawer, isNativeApp } from './printer'
import { openCdsWindow, cdsSend, hasNativeDisplay } from './cds'
import { LangToggle } from './LangToggle'
import { getItemLayout, setItemLayout } from './SalePages'
import { isIOS } from './IosHint'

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
      <h4 style={{ marginTop: 22 }}><MonitorSmartphone size={16} /> Customer display</h4>
      {native ? <div className="small">{hasNativeDisplay() ? 'Second screen found — the customer display opens on it automatically.' : 'No second screen on this device.'}</div>
        : <><div className="small muted" style={{ marginBottom: 8 }}>PC with a second monitor: open the display, then drag or full-screen it on the customer monitor. Android POS with a second screen: use the Sini Mart Android app — it opens there automatically.</div>
          <button className="btn" onClick={async () => { await openCdsWindow(); setTimeout(() => cdsSend({ type: 'idle', store: db.stores?.[0]?.name }), 800) }}><MonitorSmartphone size={16} />Open customer display</button></>}
    </div>
  )
}
