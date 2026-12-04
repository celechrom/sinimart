// Back Office screens: promotions, suppliers, bulk pricing, customer credit, expiry, void log
import { useMemo, useState } from 'react'
import { matchOrder } from './sorted'
import { CreditHistory } from './TicketLog'
import { Plus, Trash2, Download, Send, Copy, AlertTriangle, TrendingUp, CalendarClock, Percent, PackageX, Sparkles } from 'lucide-react'
import { money, r2, uid, fmtDT, fmtDate, isoDay, toCsv, downloadFile, addDays, MAX_PRICE } from './lib'
import { Modal, Field, SwitchRow, toast, askConfirm } from './ui'
import { priceOf, storeName, nameCase, ALL, addStock } from './model'
import { useStore } from './store'
import { promoState, balanceOf, addCredit, batchesLeft, daysTo, recordPrice, roundPrice, logAudit } from './retail'
import { normText } from './ocr/parse'
import { askReason, bigMoneyOk } from './ManagerPin'
import { aiReady } from './ai'
import { suggestClearance } from './AiAssistant'

const Toolbar = ({ children }) => <div className="toolbar">{children}</div>
const STATE = { active: ['Active', 'badge green'], scheduled: ['Scheduled', 'badge'], ended: ['Ended', 'badge gray'], off: ['Off', 'badge gray'], 'not today': ['Not today', 'badge amber'] }
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// ---------------- Promotions ----------------
export function Promotions({ db, setDb }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [edit, setEdit] = useState(null)
  const desc = (p) => p.type === 'multibuy' ? `${p.qty} for ${m(p.price)}` : p.type === 'price' ? `Promo price ${m(p.price)}` : `${p.percent}% off`
  const scope = (p) => [p.itemIds?.length ? `${p.itemIds.length} item${p.itemIds.length > 1 ? 's' : ''}` : '', p.categoryIds?.length ? p.categoryIds.map((c) => db.categories.find((x) => x.id === c)?.name).join(', ') : ''].filter(Boolean).join(' + ') || '—'
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => setEdit({ id: null, name: '', type: 'multibuy', qty: 2, price: '', percent: 10, itemIds: [], categoryIds: [], start: isoDay(new Date()), end: '', days: [], storeIds: [], memberOnly: false, active: true })}><Plus size={16} />ADD PROMOTION</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Promotion</th><th>Deal</th><th className="hide-sm">Applies to</th><th className="hide-sm">Dates</th><th>Status</th></tr></thead>
        <tbody>{(db.promotions || []).map((p) => { const st = promoState(p); return (
          <tr key={p.id} className="click" onClick={() => setEdit(structuredClone(p))}><td><b style={{ fontWeight: 600 }}>{p.name}</b>{p.memberOnly && <span className="badge" style={{ marginLeft: 6 }}>members</span>}</td><td>{desc(p)}</td><td className="hide-sm muted">{scope(p)}</td>
            <td className="hide-sm small">{p.start ? fmtDate(p.start) : 'now'} – {p.end ? fmtDate(p.end) : 'no end'}{p.days?.length ? ` · ${p.days.map((d) => DAYS[d]).join(' ')}` : ''}</td><td><span className={STATE[st][1]}>{STATE[st][0]}</span></td></tr>) })}
          {!(db.promotions || []).length && <tr><td colSpan={5} className="muted">No promotions yet. Example: "MILO 2 FOR RM40", "WEEKEND 10% OFF SNACKS", "MEMBER PRICE".</td></tr>}</tbody></table></div>
      <div className="muted small">Promotions apply automatically at the POS. If two could apply to one item, the customer gets the better one.</div>
      {edit && <PromoModal db={db} p={edit} onClose={() => setEdit(null)} onSave={(p) => { setDb((d) => { d.promotions = d.promotions || []; const i = d.promotions.findIndex((x) => x.id === p.id); if (i >= 0) d.promotions[i] = p; else d.promotions.push({ ...p, id: uid('pr_') }); for (const id of p.itemIds) { d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== id); d.tagQueue.push({ id, at: Date.now() }) } return d }); setEdit(null); toast('Promotion saved') }}
        onDelete={async () => { if (await askConfirm(`Delete ${edit.name}?`)) { setDb((d) => { d.promotions = d.promotions.filter((x) => x.id !== edit.id); return d }); setEdit(null) } }} />}
    </>
  )
}
function PromoModal({ db, p: init, onClose, onSave, onDelete }) {
  const [p, setP] = useState(init)
  const [q, setQ] = useState('')
  const items = db.items.filter((i) => !i.parentId)
  const matches = q ? items.filter((i) => i.name.toLowerCase().includes(q.toLowerCase()) && !p.itemIds.includes(i.id)).sort(matchOrder(q)).slice(0, 6) : []
  // M8: say what is missing, and stop deals that give stock away
  const qn = Number(p.qty), pr = Number(p.price), pc = Number(p.percent)
  const why = !p.name.trim() ? 'Type the name' : !(p.itemIds.length || p.categoryIds.length) ? 'Add items or tick a category' : p.type === 'multibuy' && !(Number.isInteger(qn) && qn >= 2 && qn <= 100) ? 'Buy 2 to 100 items' : p.type !== 'percent' && !(pr > 0) ? 'Type the price' : p.type !== 'percent' && pr > 99999 ? 'Price too high' : p.type === 'percent' && !(pc >= 1 && pc <= 90) ? 'Percent off from 1 to 90' : p.end && p.start && p.end < p.start ? 'The end date is before the start' : ''
  const valid = !why
  // items in the deal and what each would sell for
  const inDeal = db.items.filter((i) => !i.hasVariants && i.price != null && (p.itemIds.includes(i.id) || p.itemIds.includes(i.parentId) || p.categoryIds.includes(i.categoryId) || p.categoryIds.includes(db.items.find((x) => x.id === i.parentId)?.categoryId)))
  const each = (i) => p.type === 'multibuy' ? pr / (qn || 1) : p.type === 'price' ? pr : i.price * (1 - pc / 100)
  const belowCost = valid ? inDeal.filter((i) => i.cost > 0 && each(i) < i.cost) : []
  // Low (round 4): a "deal" that costs more than the normal price
  const dearer = valid && p.type !== 'percent' ? inDeal.filter((i) => i.price > 0 && each(i) > i.price + 0.004) : []
  const save = async () => {
    if (!valid) return
    if (dearer.length && !(await askConfirm(<><b>{dearer.length} item{dearer.length === 1 ? '' : 's'} would cost more in this deal</b><p>e.g. {dearer[0].name}: normal {m(dearer[0].price)}, in the deal {m(each(dearer[0]))} each.</p><p>Save anyway?</p></>, { ok: 'SAVE ANYWAY' }))) return
    if (belowCost.length) {
      const w = belowCost.sort((a, b) => (b.cost - each(b)) - (a.cost - each(a)))[0]
      if (!(await askConfirm(<><b>{belowCost.length} item{belowCost.length === 1 ? '' : 's'} would sell below cost</b><p>e.g. {w.name}: cost {m(w.cost)}, in this deal {m(each(w))} each — a loss of {m(w.cost - each(w))} on every one.</p><p>Save anyway?</p></>, { ok: 'SAVE ANYWAY' }))) return
    }
    onSave({ ...p, name: nameCase(db, p.name.trim()), qty: Number(p.qty), price: p.type === 'percent' ? null : r2(Number(p.price)), percent: Number(p.percent) })
  }
  const m = (n) => money(n, db.settings)
  return (
    <Modal wide title={p.id ? 'Edit promotion' : 'New promotion'} onClose={onClose} footer={<>
      {p.id && <button className="btn danger" onClick={onDelete}><Trash2 size={16} />Delete</button>}<div style={{ flex: 1 }} />
      {why && <span className="why">{why}</span>}<button className="btn primary" disabled={!valid} onClick={save}>SAVE</button></>}>
      {dearer.length > 0 && <div className="rv-warn">{dearer.length} item{dearer.length === 1 ? '' : 's'} would cost more in this deal than at the normal price.</div>}
      {belowCost.length > 0 && <div className="rv-warn red">{belowCost.length} item{belowCost.length === 1 ? '' : 's'} in this deal would sell below cost.</div>}
      <Field label="Name (shown on receipt & price tags)"><input autoFocus className="input caps" value={p.name} onChange={(e) => setP({ ...p, name: nameCase(db, e.target.value) })} placeholder="e.g. MILO 2 FOR RM40" /></Field>
      <Field label="Deal"><div className="seg" style={{ alignSelf: 'flex-start' }}>{[['multibuy', 'Buy X for RM'], ['price', 'Promo price'], ['percent', '% off']].map(([k, l]) => <button key={k} className={p.type === k ? 'on' : ''} onClick={() => setP({ ...p, type: k })}>{l}</button>)}</div></Field>
      <div className="grid2">
        {p.type === 'multibuy' && <Field label="Buy how many (items can be mixed)"><input className="input" type="number" min="2" value={p.qty} onChange={(e) => setP({ ...p, qty: e.target.value })} /></Field>}
        {p.type !== 'percent' && <Field label={p.type === 'multibuy' ? `For (${db.settings.currency}, total)` : `Promo price (${db.settings.currency} each)`}><input className="input" type="number" step="0.01" value={p.price ?? ''} onChange={(e) => setP({ ...p, price: e.target.value })} /></Field>}
        {p.type === 'percent' && <Field label="Percent off"><input className="input" type="number" min="1" max="99" value={p.percent} onChange={(e) => setP({ ...p, percent: e.target.value })} /></Field>}
      </div>
      <Field label="Items">
        <input className="input" placeholder="Search items to add" value={q} onChange={(e) => setQ(e.target.value)} />
        {matches.map((i) => <div key={i.id} className="list-item" onClick={() => { setP({ ...p, itemIds: [...p.itemIds, i.id] }); setQ('') }}><span className="grow">{i.name}</span><Plus size={16} /></div>)}
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>{p.itemIds.map((id) => <span key={id} className="badge" style={{ cursor: 'pointer' }} onClick={() => setP({ ...p, itemIds: p.itemIds.filter((x) => x !== id) })}>{db.items.find((i) => i.id === id)?.name} ✕</span>)}</div>
      </Field>
      <Field label="Or whole categories">{db.categories.map((c) => <label key={c.id} className="check" style={{ display: 'inline-flex', marginRight: 14 }}><input type="checkbox" checked={p.categoryIds.includes(c.id)} onChange={(e) => setP({ ...p, categoryIds: e.target.checked ? [...p.categoryIds, c.id] : p.categoryIds.filter((x) => x !== c.id) })} />{c.name}</label>)}</Field>
      <div className="grid2">
        <Field label="Start"><input className="input" type="date" value={p.start || ''} onChange={(e) => setP({ ...p, start: e.target.value })} /></Field>
        <Field label="End (empty = no end)" error={p.end && p.start && p.end < p.start ? 'Must be on or after the start' : ''}><input className="input" type="date" min={p.start || undefined} value={p.end || ''} onChange={(e) => setP({ ...p, end: e.target.value })} /></Field>
      </div>
      <Field label="Only on these days (none = every day)"><div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>{DAYS.map((d, i) => <button key={d} className={'btn sm' + (p.days.includes(i) ? ' primary' : '')} onClick={() => setP({ ...p, days: p.days.includes(i) ? p.days.filter((x) => x !== i) : [...p.days, i] })}>{d}</button>)}</div></Field>
      <Field label="Shops (none = all shops)">{db.stores.map((st) => <label key={st.id} className="check" style={{ display: 'inline-flex', marginRight: 14 }}><input type="checkbox" checked={p.storeIds.includes(st.id)} onChange={(e) => setP({ ...p, storeIds: e.target.checked ? [...p.storeIds, st.id] : p.storeIds.filter((x) => x !== st.id) })} />{st.name}</label>)}</Field>
      <SwitchRow label="Members only" hint="Applies only when a customer is added to the ticket (member price)" checked={p.memberOnly} onChange={(v) => setP({ ...p, memberOnly: v })} />
      <SwitchRow label="Active" checked={p.active !== false} onChange={(v) => setP({ ...p, active: v })} />
    </Modal>
  )
}

// ---------------- Suppliers ----------------
export function Suppliers({ db, setDb, goPO }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [edit, setEdit] = useState(null)
  const stats = (sp) => {
    const n = normText(sp.name)
    const pos = db.purchaseOrders.filter((p) => normText(p.supplier) === n)
    const inv = db.receivings.filter((r) => r.status === 'accepted' && normText(r.supplier) === n)
    const spent = pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + (l.received || 0) * l.cost, 0), 0) + inv.filter((r) => !r.poId).reduce((a, r) => a + r.rows.filter((x) => x.include).reduce((x, y) => x + (y.amount || 0), 0), 0)
    const items = db.items.filter((i) => i.supplierId === sp.id).length
    const last = Math.max(0, ...pos.map((p) => p.createdAt), ...inv.map((r) => r.acceptedAt || 0))
    return { orders: pos.length + inv.length, spent: r2(spent), items, last }
  }
  const wa = (phone) => 'https://wa.me/' + String(phone || '').replace(/\D/g, '').replace(/^0/, '60')
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => setEdit({ id: null, name: '', contact: '', phone: '', email: '', address: '', terms: '', note: '' })}><Plus size={16} />ADD SUPPLIER</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Supplier</th><th className="hide-sm">Contact</th><th className="num">Items</th><th className="num hide-sm">Orders</th><th className="num">Purchases</th><th className="hide-sm">Last order</th><th /></tr></thead>
        <tbody>{db.suppliers.map((sp) => { const st = stats(sp); return (
          <tr key={sp.id} className="click" onClick={() => setEdit({ ...sp })}><td><b style={{ fontWeight: 600 }}>{sp.name}</b>{sp.terms && <div className="small muted">{sp.terms}</div>}</td><td className="hide-sm small">{[sp.contact, sp.phone].filter(Boolean).join(' · ') || '—'}</td>
            <td className="num">{st.items}</td><td className="num hide-sm">{st.orders}</td><td className="num">{m(st.spent)}</td><td className="hide-sm small">{st.last ? fmtDate(st.last) : '—'}</td>
            <td className="right" onClick={(e) => e.stopPropagation()}>{sp.phone && <a className="btn sm" href={wa(sp.phone)} target="_blank" rel="noopener"><Send size={13} />WhatsApp</a>} <button className="btn sm" onClick={() => goPO?.(sp)}>New PO</button></td></tr>) })}
          {!db.suppliers.length && <tr><td colSpan={7} className="muted">No suppliers yet — they are also added automatically from scanned invoices and purchase orders.</td></tr>}</tbody></table></div>
      {edit && <Modal title={edit.id ? 'Edit supplier' : 'Add supplier'} onClose={() => setEdit(null)} footer={<>
        {edit.id && <button className="btn danger" onClick={async () => { if (await askConfirm(`Delete ${edit.name}?`)) { setDb((d) => { d.suppliers = d.suppliers.filter((x) => x.id !== edit.id); d.items.forEach((i) => { if (i.supplierId === edit.id) i.supplierId = null }); return d }); setEdit(null) } }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} /><button className="btn primary" disabled={!edit.name.trim()} onClick={() => { setDb((d) => { if (edit.id) Object.assign(d.suppliers.find((x) => x.id === edit.id), edit); else d.suppliers.push({ ...edit, id: uid('sp_') }); return d }); setEdit(null); toast('Supplier saved') }}>SAVE</button></>}>
        <Field label="Company name"><input autoFocus className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Contact person"><input className="input" value={edit.contact} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></Field>
          <Field label="Phone / WhatsApp"><input className="input" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
          <Field label="Email"><input className="input" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
          <Field label="Payment terms"><input className="input" value={edit.terms} onChange={(e) => setEdit({ ...edit, terms: e.target.value })} placeholder="e.g. COD, 30 days" /></Field>
        </div>
        <Field label="Address"><textarea className="input" rows={2} value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
        <Field label="Notes"><input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
      </Modal>}
    </>
  )
}

// ---------------- Bulk pricing + cost-increase alerts ----------------
export function BulkPricing({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [cat, setCat] = useState('all'), [sup, setSup] = useState('all'), [q, setQ] = useState('')
  const [method, setMethod] = useState('percent'), [val, setVal] = useState(5), [rnd, setRnd] = useState(s.priceRounding || '0.10')
  const [target, setTarget] = useState(storeId === ALL ? 'base' : storeId)
  const [picked, setPicked] = useState({})
  const alerts = (db.priceAlerts || []).filter((a) => db.items.some((i) => i.id === a.id))
  const items = db.items.filter((i) => !i.hasVariants && i.price != null && (cat === 'all' || i.categoryId === cat || db.items.find((p) => p.id === i.parentId)?.categoryId === cat) && (sup === 'all' || i.supplierId === sup) && (!q || i.name.toLowerCase().includes(q.toLowerCase())))
  const cur = (i) => (target === 'base' ? i.price : priceOf(i, target))
  // H6: the number is checked first; a price never becomes 0, negative, NaN or endless
  const v = Number(val)
  const valErr = val === '' || !isFinite(v) ? 'Type a number' : method === 'percent' ? (v < -90 || v > 500 ? 'Between -90 and +500 %' : '') : method === 'amount' ? (Math.abs(v) > 1000 ? `At most ${s.currency} 1,000 up or down` : '') : method === 'margin' ? (v < 0 || v >= 90 ? 'Margin from 0 to 89 %' : '') : (v <= 0 ? 'More than 0' : v > MAX_PRICE ? 'Too big' : '')
  const newPrice = (i) => {
    const p = cur(i)
    const n = method === 'percent' ? p * (1 + v / 100) : method === 'amount' ? p + v : method === 'margin' ? (i.cost ? i.cost / (1 - v / 100) : p) : v
    const out = roundPrice(n, rnd)
    return isFinite(out) && out > 0 && out <= MAX_PRICE ? r2(out) : null
  }
  const all = valErr ? [] : items.map((i) => ({ i, old: cur(i), now: newPrice(i) }))
  const bad = all.filter((r) => r.now == null)
  const rows = all.filter((r) => r.now != null && Math.abs(r.now - r.old) > 0.004)
  const sel = rows.filter((r) => picked[r.i.id] !== false)
  const below = sel.filter((r) => r.i.cost > 0 && r.now < r.i.cost)
  const drop = sel.filter((r) => r.now < r.old).sort((a, b) => (b.old - b.now) / b.old - (a.old - a.now) / a.old)[0]
  const last = db.lastBulkPrice
  const confirmApply = async () => {
    const msg = <><b>Change {sel.length} price{sel.length === 1 ? '' : 's'}?</b>
      {below.length > 0 && <p style={{ color: 'var(--danger)' }}>{below.length} item{below.length === 1 ? '' : 's'} would sell below cost (e.g. {below[0].i.name}: cost {m(below[0].i.cost)}, new price {m(below[0].now)}).</p>}
      {drop && <p>Biggest drop: {drop.i.name} {m(drop.old)} → {m(drop.now)} ({Math.round((1 - drop.now / drop.old) * 100)}% less).</p>}
      <p className="muted small">You can undo this change straight after.</p></>
    if (await askConfirm(msg, { ok: below.length ? 'CHANGE ANYWAY' : 'CHANGE PRICES' })) apply(sel, 'Bulk update')
  }
  const undo = async () => {
    if (!last) return
    if (!(await askConfirm(<><b>Undo the last bulk change?</b><p>{last.list.length} price{last.list.length === 1 ? '' : 's'} from {fmtDT(last.at)} go back. Prices changed again since then are left alone.</p></>, { ok: 'UNDO' }))) return
    let n = 0
    setDb((d) => {
      const b = d.lastBulkPrice; if (!b) return d
      for (const x of b.list) {
        const it = d.items.find((y) => y.id === x.id); if (!it) continue
        const nowP = x.storeId ? it.priceBy?.[x.storeId] : it.price
        if (Math.abs((nowP ?? -1) - x.now) > 0.004) continue
        if (x.storeId) { it.priceBy = it.priceBy || {}; if (x.old == null) delete it.priceBy[x.storeId]; else it.priceBy[x.storeId] = x.old } else it.price = x.old
        recordPrice(d, { itemId: it.id, field: 'price', old: x.now, value: x.old ?? it.price, by: user.id, source: 'Undo bulk update', ...(x.storeId ? { storeId: x.storeId } : {}) }); n++
      }
      logAudit(d, { type: 'bulk_price_undo', employeeId: user.id, detail: `${n} of ${b.list.length} prices put back`, amount: 0 })
      delete d.lastBulkPrice
      return d
    })
    toast(`Undone — ${n} price${n === 1 ? '' : 's'} put back`)
  }
  const apply = (list, source) => {
    setDb((d) => {
      if (source !== 'alert') d.lastBulkPrice = { at: Date.now(), by: user.id, list: list.map(({ i, now }) => { const it = d.items.find((x) => x.id === i.id); const sid = target === 'base' ? null : target; return { id: i.id, now, storeId: sid, old: sid ? (it?.priceBy?.[sid] ?? null) : it?.price } }) }
      if (source !== 'alert') logAudit(d, { type: 'bulk_price', employeeId: user.id, detail: `${list.length} prices (${target === 'base' ? 'all shops' : storeName(d, target)})`, amount: 0 })
      for (const { i, now } of list) {
        const it = d.items.find((x) => x.id === i.id); if (!it) continue
        if (target === 'base' || source === 'alert') { recordPrice(d, { itemId: it.id, field: 'price', old: it.price, value: now, by: user.id, source }); it.price = now }
        else { it.priceBy = it.priceBy || {}; recordPrice(d, { itemId: it.id, field: 'price', old: priceOf(it, target), value: now, by: user.id, source, storeId: target }); it.priceBy[target] = now }
        if (source === 'alert') d.priceAlerts = (d.priceAlerts || []).filter((a) => a.id !== it.id)
      }
      return d
    })
    toast(`${list.length} price${list.length > 1 ? 's' : ''} updated — new tags are in Price tags → "Prices changed"`)
  }
  return (
    <>
      {alerts.length > 0 && <div className="card card-pad" style={{ borderLeft: '4px solid var(--warn)' }}>
        <h4><TrendingUp size={16} color="var(--warn)" /> Cost went up on {alerts.length} item{alerts.length > 1 ? 's' : ''}</h4>
        <table className="tbl"><thead><tr><th>Item</th><th className="num">Old cost</th><th className="num">New cost</th><th className="num">Price</th><th className="num">Margin now</th><th className="num">Suggested</th><th /></tr></thead>
          <tbody>{alerts.map((a) => { const it = db.items.find((i) => i.id === a.id); return (
            <tr key={a.id}><td>{it?.name}</td><td className="num">{m(a.oldCost)}</td><td className="num" style={{ color: 'var(--danger)' }}>{m(a.newCost)}</td><td className="num">{m(it?.price)}</td><td className="num">{it?.price ? Math.round((1 - a.newCost / it.price) * 100) : 0}%</td><td className="num"><b>{m(a.suggested)}</b></td>
              <td className="right"><button className="btn sm primary" onClick={() => apply([{ i: it, now: a.suggested }], 'alert')}>Use</button> <button className="btn sm ghost" onClick={() => setDb((d) => { d.priceAlerts = d.priceAlerts.filter((x) => x.id !== a.id); return d })}>Keep price</button></td></tr>) })}</tbody></table>
        <div className="small muted">Suggested prices keep at least your target margin of {s.targetMargin}% (Settings).</div>
      </div>}
      <div className="card card-pad">
        <h4>Change many prices at once</h4>
        <div className="toolbar">
          <select aria-label="Category" className="input" value={cat} onChange={(e) => setCat(e.target.value)}><option value="all">All categories</option>{db.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select aria-label="Supplier" className="input" value={sup} onChange={(e) => setSup(e.target.value)}><option value="all">All suppliers</option>{db.suppliers.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <input className="input" placeholder="Name contains…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Which price to change" className="input" value={target} onChange={(e) => setTarget(e.target.value)}><option value="base">Normal price (all shops)</option>{db.stores.map((x) => <option key={x.id} value={x.id}>Shop price: {x.name}</option>)}</select>
        </div>
        <div className="toolbar">
          <div className="seg">{[['percent', '+/- %'], ['amount', `+/- ${s.currency}`], ['margin', 'Target margin %'], ['set', 'Set price']].map(([k, l]) => <button key={k} className={method === k ? 'on' : ''} onClick={() => setMethod(k)}>{l}</button>)}</div>
          <input className="input" style={{ width: 100 }} type="number" step="0.01" aria-label="Change by" aria-invalid={!!valErr} value={val} onChange={(e) => setVal(e.target.value)} />
          <select aria-label="Rounding" className="input" value={rnd} onChange={(e) => setRnd(e.target.value)}><option value="none">No rounding</option><option value="0.05">Round up to 0.05</option><option value="0.10">Round up to 0.10</option><option value="0.50">Round up to 0.50</option><option value=".90">End in .90</option><option value=".99">End in .99</option></select>
          <div style={{ flex: 1 }} />{(valErr || !sel.length) && <span className="why">{valErr || 'No price would change'}</span>}<button className="btn primary" disabled={!!valErr || !sel.length} onClick={confirmApply}>APPLY TO {sel.length}</button>
        </div>
        {valErr && <div className="field-err" style={{ marginBottom: 8 }}>{valErr}</div>}
        {bad.length > 0 && <div className="rv-warn red">{bad.length} item{bad.length === 1 ? '' : 's'} would drop to {s.currency} 0 or less — left out.</div>}
        {below.length > 0 && <div className="rv-warn">{below.length} ticked item{below.length === 1 ? '' : 's'} would sell below cost.</div>}
        {last && <div className="row small" style={{ marginBottom: 8 }}><span className="muted">Last bulk change: {last.list.length} price{last.list.length === 1 ? '' : 's'}, {fmtDT(last.at)}</span><button className="btn sm ghost" onClick={undo}>Undo it</button></div>}
        <div className="tbl-wrap" style={{ maxHeight: 420 }}><table className="tbl"><thead><tr><th style={{ width: 30 }} /><th>Item</th><th className="num">Cost</th><th className="num">Now</th><th className="num">New</th><th className="num">New margin</th></tr></thead>
          <tbody>{rows.slice(0, 300).map(({ i, old, now }) => <tr key={i.id}><td><input aria-label={'Include ' + i.name} type="checkbox" checked={picked[i.id] !== false} onChange={(e) => setPicked({ ...picked, [i.id]: e.target.checked })} style={{ accentColor: 'var(--brand)' }} /></td><td>{i.name}</td><td className="num">{m(i.cost)}</td><td className="num">{m(old)}</td><td className="num"><b style={{ color: now > old ? 'var(--ok)' : 'var(--danger)' }}>{m(now)}</b></td><td className="num">{now ? Math.round((1 - i.cost / now) * 100) : 0}%</td></tr>)}
            {!rows.length && <tr><td colSpan={6} className="muted">No price would change with these settings</td></tr>}</tbody></table></div>
      </div>
    </>
  )
}

// ---------------- Customer credit (hutang) ----------------
export function CreditAccounts({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [sel, setSel] = useState(null)
  const [pay, setPay] = useState('')
  const [method, setMethod] = useState(s.paymentTypes[0])
  const rows = db.customers.map((c) => {
    const bal = balanceOf(db, c.id)
    const tx = (db.creditTx || []).filter((t) => t.customerId === c.id)
    // age of the oldest unpaid charge (first-in-first-out)
    let paid = tx.filter((t) => t.type === 'payment').reduce((a, t) => a + t.amount, 0), oldest = null
    for (const t of tx.filter((x) => x.type === 'charge').sort((a, b) => a.at - b.at)) { if (paid >= t.amount) { paid -= t.amount; continue } oldest = t.at; break }
    return { c, bal, last: Math.max(0, ...tx.map((t) => t.at)), days: oldest ? Math.floor((Date.now() - oldest) / 86400000) : 0 }
  }).filter((r) => r.bal !== 0 || r.c.creditLimit > 0).sort((a, b) => b.bal - a.bal)
  const total = r2(rows.reduce((a, r) => a + Math.max(0, r.bal), 0))
  const cust = sel && db.customers.find((c) => c.id === sel)
  const statement = (c) => {
    const L = [`*${s.storeName} — credit statement*`, c.name, `As of ${fmtDT(Date.now())}`, '']
    for (const t of (db.creditTx || []).filter((x) => x.customerId === c.id).sort((a, b) => a.at - b.at).slice(-25)) L.push(`${fmtDate(t.at)}  ${t.type === 'payment' ? 'Payment' : t.amount < 0 ? 'Refund' : 'Purchase'}${t.receiptNo ? ' #' + t.receiptNo : ''}  ${t.type === 'payment' ? '-' : ''}${m(Math.abs(t.amount))}`)
    L.push('', `*Balance owed: ${m(balanceOf(db, c.id))}*`, 'Thank you!')
    return L.join('\n')
  }
  return (
    <>
      <div className="card kpis">
        <div className="kpi"><div className="l">Total owed to you</div><div className="v">{m(total)}</div></div>
        <div className="kpi"><div className="l">Customers owing</div><div className="v">{rows.filter((r) => r.bal > 0).length}</div></div>
        <div className="kpi"><div className="l">Owing more than 30 days</div><div className="v" style={{ color: 'var(--danger)' }}>{rows.filter((r) => r.bal > 0 && r.days > 30).length}</div></div>
      </div>
      <Toolbar><div className="muted small grow">Set a credit limit on a customer (Customers → edit) to allow "Credit (hutang)" at the POS.</div>
        <button className="btn" onClick={() => downloadFile('credit-balances.csv', toCsv([['Customer', 'Phone', 'Limit', 'Owed', 'Oldest unpaid (days)'], ...rows.map((r) => [r.c.name, r.c.phone, r.c.creditLimit, r.bal, r.days])]))}><Download size={16} />Export</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Customer</th><th className="hide-sm">Phone</th><th className="num">Limit</th><th className="num">Owes / prepaid</th><th className="num">Oldest unpaid</th><th className="hide-sm">Last activity</th></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.c.id} className="click" onClick={() => { setSel(r.c.id); setPay(String(Math.max(0, r.bal))) }}><td>{r.c.name}</td><td className="hide-sm">{r.c.phone || '—'}</td><td className="num">{m(r.c.creditLimit)}</td><td className="num"><b style={{ color: r.bal > 0 ? 'var(--danger)' : r.bal < 0 ? 'var(--ok)' : undefined }}>{m(Math.abs(r.bal))}</b><div className="small muted">{r.bal > 0 ? 'owes' : r.bal < 0 ? 'prepaid' : 'settled'}</div></td><td className="num" style={{ color: r.days > 30 ? 'var(--danger)' : undefined }}>{r.bal > 0 ? `${r.days} days` : '—'}</td><td className="hide-sm small">{r.last ? fmtDT(r.last) : '—'}</td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="muted">No credit accounts yet</td></tr>}</tbody></table></div>
      {cust && <Modal wide title={`${cust.name} — credit`} onClose={() => setSel(null)}>
        <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}><div className="grow">{(() => { const b = balanceOf(db, cust.id); return <><div className="small muted">{b < 0 ? 'Prepaid balance' : 'Owes'}</div><b style={{ fontSize: 24, color: b < 0 ? 'var(--ok)' : undefined }}>{m(Math.abs(b))}</b></> })()}<div className="small muted">Limit {m(cust.creditLimit)}</div></div>
          <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(statement(cust)); toast('Statement copied') } catch { toast('Copy blocked') } }}><Copy size={16} />Copy statement</button>
          {cust.phone && <a className="btn" href={'https://wa.me/' + cust.phone.replace(/\D/g, '').replace(/^0/, '60') + '?text=' + encodeURIComponent(statement(cust))} target="_blank" rel="noopener"><Send size={16} />WhatsApp</a>}</div>
        <div className="row" style={{ flexWrap: 'wrap', marginBottom: 14 }}>
          <input className="input" style={{ width: 130 }} type="number" step="0.01" aria-label="Amount" value={pay} onChange={(e) => setPay(e.target.value)} />
          <select aria-label="Payment method" className="input" style={{ width: 'auto' }} value={method} onChange={(e) => setMethod(e.target.value)}>{s.paymentTypes.map((t) => <option key={t}>{t}</option>)}</select>
          <button className="btn primary" disabled={!(Number(pay) > 0) || Number(pay) > 10000} onClick={async () => {
            const v = r2(Number(pay)), bal = balanceOf(db, cust.id)
            if (!(await askConfirm(<><b>Record {m(v)} paid by {cust.name}?</b><p>By {method}. {bal - v < 0 ? `Prepaid after this: ${m(v - bal)}.` : `Still owed after this: ${m(bal - v)}.`}</p></>, { ok: 'YES, PAID' }))) return
            const by = await bigMoneyOk(db, user, v, 'This payment of ' + m(v), { customerId: cust.id }); if (!by) return
            setDb((d) => { addCredit(d, { customerId: cust.id, type: 'payment', amount: v, method, storeId: storeId === ALL ? null : storeId, employeeId: user.id, ...(by.id !== user.id ? { approvedBy: by.id } : {}) }); logAudit(d, { type: 'topup', employeeId: user.id, detail: `${cust.name}: ${method} (Back Office)`, amount: v }); return d }); toast('Payment recorded'); setPay('') }}>RECORD PAYMENT</button>
          <button className="btn ghost" disabled={!Number(pay)} onClick={async () => {
            // an adjustment always says why, and big ones need a manager
            const v = r2(Number(pay)); if (!v) return
            const why = await askReason({ title: `Adjust ${cust.name}'s balance by ${m(v)}`, why: v < 0 ? 'A minus amount writes off money owed. Why?' : 'This adds to what the customer owes. Why?', options: ['Write-off (bad debt)', 'Wrong entry corrected', 'Goodwill / discount', 'Opening balance'] })
            if (!why) return
            const by = await bigMoneyOk(db, user, v, 'This adjustment of ' + m(v)); if (!by) return
            setDb((d) => { addCredit(d, { customerId: cust.id, type: 'adjust', amount: v, storeId: null, employeeId: user.id, note: 'Adjustment: ' + why }); logAudit(d, { type: 'credit_adjust', employeeId: user.id, detail: `${cust.name} ${m(v)} — ${why}${by.id !== user.id ? ' (approved by ' + by.name + ')' : ''}`, amount: v }); return d })
            toast('Balance adjusted'); setPay('') }}>Adjust</button>
          <span className="small muted">Adjust: use a minus amount to write off.</span>
        </div>
        <div className="muted small" style={{ marginBottom: 6 }}>Tap a purchase to see who put each item on the ticket and when (staff only — not in the customer's statement).</div>
        <CreditHistory db={db} customerId={cust.id} limit={200} />
      </Modal>}
    </>
  )
}

// ---------------- Expiry dates ----------------
export function Expiry({ db, setDb, user, cloud }) {
  const [aiPct, setAiPct] = useState(null)
  const [aiBusy, setAiBusy] = useState(false)
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [days, setDays] = useState(s.expiryWarnDays || 30)
  const shops = storeId === ALL ? db.stores : db.stores.filter((x) => x.id === storeId)
  const rows = useMemo(() => {
    const out = []
    for (const it of db.items.filter((i) => i.trackExpiry || (db.batches || []).some((b) => b.itemId === i.id))) for (const st of shops) for (const b of batchesLeft(db, it.id, st.id)) { const d = daysTo(b.expiry); if (d <= days) out.push({ it, st, b, d }) }
    return out.sort((a, b) => a.d - b.d)
  }, [db, days, storeId]) // eslint-disable-line
  const writeOff = async (r) => {
    if (!(await askConfirm(`Write off ${r.b.left} × ${r.it.name} at ${r.st.name} as expired?`))) return
    setDb((d) => { const it = d.items.find((i) => i.id === r.it.id); addStock(it, r.st.id, -r.b.left); d.stockMoves.push({ id: uid('m_'), date: Date.now(), itemId: it.id, storeId: r.st.id, qty: -r.b.left, reason: 'Expired', note: 'Expiry ' + r.b.expiry, by: user.id }); return d })
    toast('Written off')
  }
  const clearance = (r, pct = 30) => {
    setDb((d) => { d.promotions = d.promotions || []; d.promotions.push({ id: uid('pr_'), name: nameCase(d, `CLEARANCE ${r.it.name}`).slice(0, 40), type: 'percent', percent: pct, itemIds: [r.it.id], categoryIds: [], start: isoDay(new Date()), end: r.b.expiry, days: [], storeIds: [r.st.id], memberOnly: false, active: true }); d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== r.it.id); d.tagQueue.push({ id: r.it.id, at: Date.now() }); return d })
    toast(`${pct}% clearance promotion created until the expiry date`)
  }
  return (
    <>
      <Toolbar>
        <span className="muted small">Show items expiring within</span>
        <select aria-label="Expiring within" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 30, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</select>
        <button className="btn" disabled={aiBusy || !rows.length || !aiReady(cloud)} onClick={async () => { setAiBusy(true); try { setAiPct(await suggestClearance(db, cloud, rows.filter((r) => r.d >= 0).map((r) => ({ ...r, price: priceOf(r.it, r.st.id) || 0 })))) } catch (e) { toast(e.message) } finally { setAiBusy(false) } }}><Sparkles size={16} />{aiBusy ? 'Thinking…' : 'SUGGEST CLEARANCE (AI)'}</button>
        <div style={{ flex: 1 }} /><span className="muted small">Turn on "Track expiry dates" on an item; staff then enter the expiry date when receiving it.</span>
      </Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Item</th>{storeId === ALL && <th>Shop</th>}<th>Expiry</th><th className="num">Left (est.)</th><th className="num">Value</th><th /></tr></thead>
        <tbody>{rows.map((r) => <tr key={r.b.id + r.st.id}><td>{r.it.name}</td>{storeId === ALL && <td>{r.st.name}</td>}
          <td><CalendarClock size={13} /> {fmtDate(r.b.expiry)} <span className={'badge ' + (r.d < 0 ? 'red' : r.d <= 7 ? 'amber' : '')}>{r.d < 0 ? `expired ${-r.d}d ago` : r.d === 0 ? 'today' : `in ${r.d}d`}</span></td>
          <td className="num">{r.b.left}</td><td className="num">{m(r.b.left * (priceOf(r.it, r.st.id) || 0))}</td>
          <td className="right">{r.d >= 0 && aiPct?.[r.b.id + r.st.id] && <span className="small muted" title={aiPct[r.b.id + r.st.id].reason || ''}>AI: {aiPct[r.b.id + r.st.id].reason} </span>}{r.d >= 0 && <button className="btn sm" onClick={() => clearance(r, Math.round(aiPct?.[r.b.id + r.st.id]?.percent ?? 30) || 30)}><Percent size={13} />{aiPct?.[r.b.id + r.st.id] ? `${Math.round(aiPct[r.b.id + r.st.id].percent)}% off` : 'Clearance'}</button>} <button className="btn sm danger" onClick={() => writeOff(r)}><PackageX size={13} />Write off</button></td></tr>)}
          {!rows.length && <tr><td colSpan={6} className="muted">Nothing expiring in the next {days} days</td></tr>}</tbody></table></div>
      <div className="muted small">"Left" assumes the oldest expiry is sold first. Use a stock count if shelves differ.</div>
    </>
  )
}

// ---------------- Void & audit log ----------------
const AUDIT = { float_differs: 'Shift opened with a different float', shift_off: 'Shift closed with cash off', no_shift_sale: 'Sale with no shift open', void_item: 'Item removed', void_qty: 'Quantity reduced', clear_ticket: 'Ticket cleared', delete_ticket: 'Saved ticket deleted', price_override: 'Price changed in sale', no_sale: 'Drawer opened (no sale)', refund: 'Refund', return_no_receipt: 'Return without receipt', reprint: 'Receipt reprinted', credit_adjust: 'Credit adjusted', training_on: 'Training mode on', training_off: 'Training mode off', change_shop: 'Till moved to another shop', clear_sales: 'Sales data cleared', topup: 'Top up / payment received', topup_reverse: 'Top up reversed', bulk_price: 'Bulk price change', bulk_price_undo: 'Bulk price change undone', points_edit: 'Points changed by hand', limit_edit: 'Credit limit changed', below_zero: 'Sold below zero stock', big_discount: 'Big discount', payout: 'Cash paid out', voucher_sold: 'Gift vouchers sold', voucher_issued: 'Free vouchers created', voucher_void: 'Voucher cancelled', transfer_short: 'Transfer arrived short' }
export function AuditLog({ db }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [type, setType] = useState('all'), [emp, setEmp] = useState('all'), [days, setDays] = useState(7)
  const since = addDays(new Date(), -days).getTime()
  const list = (db.auditLog || []).filter((e) => e.type !== 'voucher_sold' && e.at >= since && (storeId === ALL || !e.storeId || e.storeId === storeId) && (type === 'all' || e.type === type) && (emp === 'all' || e.employeeId === emp)).sort((a, b) => b.at - a.at)
  const byEmp = {}
  // money lost or given back: price rises and removed return lines are not losses (L17)
  const lossOf = (e) => (['refund', 'return_no_receipt', 'big_discount'].includes(e.type) ? Math.abs(e.amount || 0) : ['void_item', 'void_qty', 'clear_ticket', 'delete_ticket', 'price_override'].includes(e.type) ? Math.max(0, e.amount || 0) : 0)
  for (const e of list) { byEmp[e.employeeId] ??= { n: 0, amt: 0 }; byEmp[e.employeeId].n++; byEmp[e.employeeId].amt += lossOf(e) }
  const name = (id) => db.employees.find((x) => x.id === id)?.name || '—'
  return (
    <>
      <Toolbar>
        <select aria-label="Period" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30, 90].map((d) => <option key={d} value={d}>Last {d} day{d > 1 ? 's' : ''}</option>)}</select>
        <select aria-label="Event type" className="input" value={type} onChange={(e) => setType(e.target.value)}><option value="all">All events</option>{Object.entries(AUDIT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select aria-label="Employee" className="input" value={emp} onChange={(e) => setEmp(e.target.value)}><option value="all">All employees</option>{db.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={() => downloadFile('void-log.csv', toCsv([['Time', 'Shop', 'Employee', 'Event', 'Detail', 'Amount'], ...list.map((e) => [fmtDT(e.at), storeName(db, e.storeId), name(e.employeeId), AUDIT[e.type] || e.type, e.detail, e.amount])]))}><Download size={16} />Export</button>
      </Toolbar>
      {Object.keys(byEmp).length > 0 && <div className="card kpis">{Object.entries(byEmp).sort((a, b) => b[1].amt - a[1].amt).slice(0, 5).map(([id, x]) => <div key={id} className="kpi"><div className="l">{name(id)}</div><div className="v">{x.n}</div><div className="small muted">{m(x.amt)} lost or given back</div></div>)}</div>}
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Time</th>{storeId === ALL && <th className="hide-sm">Shop</th>}<th>Employee</th><th>Event</th><th>Detail</th><th className="num">Amount</th></tr></thead>
        <tbody>{list.slice(0, 500).map((e) => <tr key={e.id}><td className="small">{fmtDT(e.at)}</td>{storeId === ALL && <td className="hide-sm small">{storeName(db, e.storeId)}</td>}<td>{name(e.employeeId)}</td><td><span className={'badge ' + (['void_item', 'clear_ticket', 'delete_ticket', 'no_sale', 'return_no_receipt'].includes(e.type) ? 'amber' : 'gray')}>{AUDIT[e.type] || e.type}</span></td><td className="small">{e.detail}{e.ticket ? <span className="muted"> · {e.ticket}</span> : ''}</td><td className="num">{e.amount ? m(Math.abs(e.amount)) : ''}</td></tr>)}
          {!list.length && <tr><td colSpan={6} className="muted"><AlertTriangle size={13} /> Nothing logged in this period</td></tr>}</tbody></table></div>
    </>
  )
}
