import { useEffect, useMemo, useRef, useState } from 'react'
import { Menu, Search, X, UserPlus, UserCheck, MoreVertical, Trash2, Percent, Minus, Plus, ScanBarcode, ShoppingCart, Tag, Undo2, GraduationCap, History } from 'lucide-react'
import { calcTicket, money, r2, uid } from './lib'
import { Modal, Field, initials, toast, askConfirm } from './ui'
import Payment from './Payment'
import { viewItems, can } from './model'
import { useStore } from './store'
import { useImage } from './images'
import { unitsOf, findCode, fmtQty, lowLevel, logAudit, balanceOf, promoPriceFor, addCredit, isCash } from './retail'
import { cdsSend } from './cds'
import { openDrawer as kickDrawer } from './printer'
import { codesOf, isBundle, bundleAvail, levelsOf, levelPrice, notify } from './extras'
import { withLog, withLogs, TicketHistory, CreditHistory } from './TicketLog'

export const emptyTicket = () => ({ lines: [], discountIds: [], customerId: null, name: '', openId: null, pointsRedeemedPts: 0, priceLevelId: null, ageOk: false, log: [] })
// the ticket being rung up is kept on the device, so a lock, reload or crash doesn't lose it
const DRAFT = (storeId) => 'sinimart-draft-' + storeId
export function loadDraft(storeId) { try { const t = JSON.parse(localStorage.getItem(DRAFT(storeId)) || 'null'); return t?.lines ? { ...emptyTicket(), ...t } : null } catch { return null } }
export function saveDraft(storeId, t) { try { if (!t || (!t.lines.length && !t.customerId && !t.openId)) localStorage.removeItem(DRAFT(storeId)); else localStorage.setItem(DRAFT(storeId), JSON.stringify(t)) } catch { /* */ } }

export default function POS({ db, setDb, user, openDrawer, completeSale, currentShift, goShift, training }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const [ticket, setTicket] = useState(() => loadDraft(storeId) || emptyTicket())
  useEffect(() => { saveDraft(storeId, ticket) }, [ticket, storeId])
  const [returnMode, setReturnMode] = useState(false)
  const levels = levelsOf(db)
  const level = levels.find((x) => x.id === ticket.priceLevelId) || null
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false)
  const [modal, setModal] = useState(null) // {type, ...}
  const [paying, setPaying] = useState(false)
  const [mobileTicket, setMobileTicket] = useState(false)
  const [menu, setMenu] = useState(false)

  const calcIn = { ...ticket, pointsRedeemed: r2((ticket.pointsRedeemedPts || 0) * s.pointValue) }
  const calc = useMemo(() => calcTicket(calcIn, db, { storeId }), [ticket, db, storeId]) // eslint-disable-line
  const customer = db.customers.find((c) => c.id === ticket.customerId)
  const catMap = Object.fromEntries(db.categories.map((c) => [c.id, c]))
  const audit = (type, detail, amount = 0) => setDb((d) => { logAudit(d, { type, storeId, employeeId: user.id, detail, amount: r2(amount), ticket: ticket.name || null }); return d })
  // customer-facing display follows the ticket
  useEffect(() => { cdsSend({ type: 'ticket', store: db.stores.find((x) => x.id === storeId)?.name, lines: calc.lines.map((l) => ({ name: l.name, qty: l.qty, gross: l.gross, promo: l.promo?.name, promoDiscount: l.promoDiscount })), subtotal: calc.subtotal, discount: calc.discountTotal, total: calc.total, customer: customer?.name, currency: s.currency }) }, [calc, customer, storeId]) // eslint-disable-line
  // items as this shop sees them (shop price + shop stock)
  const shopItems = useMemo(() => viewItems(db, storeId), [db, storeId])
  const discounts = db.discounts.filter((d) => !d.restricted || can(db, user, 'pos.restrictedDiscounts'))
  const myTickets = db.openTickets.filter((t) => (t.storeId || storeId) === storeId && (can(db, user, 'pos.allOpenTickets') || t.employeeId === user.id))

  const items = useMemo(() => {
    let list = shopItems.filter((i) => i.available !== false && !i.parentId)
    if (cat !== 'all' && cat !== 'discounts') list = list.filter((i) => i.categoryId === cat)
    if (q.trim()) {
      const t = q.toLowerCase()
      list = shopItems.filter((i) => !i.hasVariants && i.available !== false && (i.name.toLowerCase().includes(t) || (i.sku || '').toLowerCase().includes(t) || codesOf(i).some((c) => c.includes(t))))
    }
    return list
  }, [shopItems, cat, q])
  const kidsOf = (id) => shopItems.filter((i) => i.parentId === id && i.available !== false)
  const promoCache = useMemo(() => new Map(), [db.promotions, storeId]) // eslint-disable-line
  const promoOf = (it) => { if (!db.promotions?.length || it.price == null) return null; if (!promoCache.has(it.id)) promoCache.set(it.id, promoPriceFor(db, it, storeId, it.price)); return promoCache.get(it.id) }

  // ----- ticket ops -----
  const inTicket = (id) => ticket.lines.filter((l) => l.itemId === id).reduce((a, l) => a + l.qty * (l.unitQty || 1), 0)
  const catOf = (item) => db.categories.find((c) => c.id === (item.parentId ? db.items.find((x) => x.id === item.parentId)?.categoryId : item.categoryId))
  const needsAge = (item) => !!(item.ageCheck || catOf(item)?.ageCheck || (item.parentId && db.items.find((x) => x.id === item.parentId)?.ageCheck))
  const ageOk = useRef(ticket.ageOk)
  ageOk.current = ticket.ageOk
  // unit: null = piece, or a carton/pack unit { id, name, qty, price }; price null = normal (or price-level) price
  const addLine = async (item, qty = 1, price = null, unit = null) => {
    if (needsAge(item) && !ageOk.current) {
      const ok = await askConfirm(<><b style={{ fontSize: 18 }}>Age check: {item.name}</b><p>Is the customer <b>18 or older</b>? Ask to see their IC if you are not sure.</p></>, { ok: 'YES, 18 OR OLDER', cancel: 'NO — DON\'T SELL' })
      if (!ok) { audit('age_refused', item.name); toast('Not added — customer under 18'); return }
      ageOk.current = true
      setTicket((t) => withLog({ ...t, ageOk: true }, user, { type: 'age', name: item.name }))
    }
    const ret = returnMode
    if (ret) setReturnMode(false)
    const lp = !unit && price == null ? levelPrice(item, ticket.priceLevelId) : null
    const p = price ?? lp ?? item.price
    const uq = unit?.qty || 1
    const sign = ret ? -1 : 1
    const need = qty * uq * sign
    if (!ret && item.trackStock && item.stock - inTicket(item.id) - need < 0 && s.blockNegativeStock) { toast(`${item.name} is out of stock at this shop`); return }
    if (!ret && isBundle(item)) { const av = bundleAvail(db, item, storeId); if (av != null && av - inTicket(item.id) - need < 0) { if (s.blockNegativeStock) { toast(`${item.name}: not enough items inside in stock`); return } toast(`${item.name}: only ${Math.max(0, av)} can be made from stock`) } }
    setTicket((t0) => {
      // ticket history: who started the ticket, who added what, when
      const t = t0.lines.length || t0.log?.length ? t0 : withLog(t0, user, { type: 'create' })
      const same = t.lines.find((l) => l.itemId === item.id && (l.unitId || null) === (unit?.id || null) && l.price === p && item.soldBy !== 'weight' && !(l.discountIds || []).length && !l.returnOf && (l.qty < 0) === ret)
      if (same) return withLog({ ...t, lines: t.lines.map((l) => (l === same ? { ...l, qty: r2(l.qty + qty * sign) } : l)) }, user, { type: ret ? 'return' : 'add', name: same.name, qty: qty * sign, price: p })
      const line = { key: uid(), itemId: item.id, name: unit ? `${item.name} (${unit.name} ${uq})` : item.name, price: p, qty: qty * sign, discountIds: [], taxIds: item.taxIds || [], cost: r2((item.cost || 0) * uq), addedBy: user.id, addedAt: Date.now() }
      if (unit) Object.assign(line, { unitId: unit.id, unitName: unit.name, unitQty: uq })
      if (lp != null) Object.assign(line, { levelId: ticket.priceLevelId, levelName: level?.name })
      if (price != null && !unit) line.variable = true
      if (ret) Object.assign(line, { noPromo: true })
      return withLog({ ...t, lines: [...t.lines, line] }, user, { type: ret ? 'return' : 'add', name: line.name, qty: line.qty, price: p })
    })
    if (!ret && item.trackStock && item.stock - inTicket(item.id) - need < 0) toast(`${item.name}: only ${fmtQty(item, item.stock)} in stock at this shop`)
  }
  // price level change (customer or manual): re-price lines that use the normal / level price
  const applyLevel = (levelId) => setTicket((t) => withLog({ ...t, priceLevelId: levelId, lines: t.lines.map((l) => {
    if (l.unitId || l.variable || l.manualPrice || l.returnOf) return l
    const it = shopItems.find((i) => i.id === l.itemId); if (!it) return l
    const lp = levelPrice(it, levelId)
    const lv = levels.find((x) => x.id === levelId)
    return { ...l, price: lp ?? it.price, levelId: lp != null ? levelId : null, levelName: lp != null ? lv?.name : null }
  }) }, user, { type: 'level', name: levels.find((x) => x.id === levelId)?.name || null }))
  const sellUnits = (item) => unitsOf(item).filter((u) => u.id === 'base' || (u.price != null && u.price !== ''))
  const tapItem = (item, unit) => {
    if (item.hasVariants) return setModal({ type: 'variant', item })
    if (unit) return addLine(item, 1, Number(unit.price), unit)
    if (sellUnits(item).length > 1 && item.soldBy !== 'weight') return setModal({ type: 'unit', item })
    if (item.price == null) return setModal({ type: 'price', item })
    if (item.soldBy === 'weight') return setModal({ type: 'weight', item })
    addLine(item)
  }
  const updateLine = (key, patch, events = []) => setTicket((t) => withLogs({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }, user, events))
  const removeLine = (key) => { const l = ticket.lines.find((x) => x.key === key); if (l) audit('void_item', `${l.name} x${l.qty}`, l.price * l.qty); setTicket((t) => withLog({ ...t, lines: t.lines.filter((x) => x.key !== key) }, user, { type: 'remove', name: l?.name, qty: l?.qty })) }
  const toggleTicketDiscount = (id) => setTicket((t) => withLog({ ...t, discountIds: t.discountIds.includes(id) ? t.discountIds.filter((x) => x !== id) : [...t.discountIds, id] }, user, { type: 'discount', name: db.discounts.find((d) => d.id === id)?.name, on: !t.discountIds.includes(id) }))

  // ----- barcode scanner (keyboard wedge) -----
  const buf = useRef({ s: '', t: 0 })
  useEffect(() => {
    const onKey = (e) => {
      if (paying || modal) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const now = Date.now()
      if (now - buf.current.t > 80) buf.current.s = ''
      buf.current.t = now
      if (e.key === 'Enter') {
        const code = buf.current.s; buf.current.s = ''
        if (code.length >= 3) scan(code)
      } else if (e.key.length === 1) buf.current.s += e.key
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  const scan = (code) => {
    const c = code.trim()
    // weight-embedded barcode: 2 + 5-digit PLU + 5-digit weight(g) + check
    const hit = findCode(shopItems, c)
    if (hit?.unit) { tapItem(hit.item, hit.unit); return true }
    let it = hit?.item
    if (!it && /^2\d{12}$/.test(c)) {
      const plu = c.slice(1, 6)
      const w = Number(c.slice(7, 12)) / 1000
      it = shopItems.find((i) => i.barcode && i.barcode.startsWith('2' + plu))
      if (it && w > 0) { addLine(it, w); toast(`Added ${it.name} ${w}kg`); return true }
    }
    if (it) { tapItem(it); return true }
    toast('Item not found: ' + c)
    return false
  }
  const onSearchKey = (e) => {
    if (e.key === 'Enter' && q.trim()) {
      if (items.length === 1) { tapItem(items[0]); setQ('') }
      else if (scan(q)) setQ('')
    }
  }

  // ----- open tickets -----
  const saveTicket = (name) => {
    const nm = name || 'Ticket ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    const started = ticket.log?.find((e) => e.type === 'create')
    const rec = { storeId, id: ticket.openId || uid('ot_'), name: nm, lines: ticket.lines, discountIds: ticket.discountIds, customerId: ticket.customerId, pointsRedeemedPts: 0, createdAt: started?.at || Date.now(), employeeId: started?.by || user.id, priceLevelId: ticket.priceLevelId || null, ageOk: !!ticket.ageOk, log: withLog(ticket, user, { type: 'save', name: nm }).log, updatedAt: Date.now(), updatedBy: user.id }
    setDb((d) => { d.openTickets = d.openTickets.filter((t) => t.id !== rec.id); d.openTickets.push(rec); return d })
    setTicket(emptyTicket()); setModal(null); toast('Ticket saved')
  }
  const openTicket = async (t) => {
    if (ticket.lines.length && !ticket.openId) { if (!(await askConfirm('Current ticket will be cleared. Continue?'))) return }
    setTicket(withLog({ ...emptyTicket(), lines: t.lines, discountIds: t.discountIds || [], customerId: t.customerId, name: t.name, openId: t.id, priceLevelId: t.priceLevelId || null, ageOk: !!t.ageOk, log: t.log || [] }, user, { type: 'open', name: t.name })); setModal(null)
  }

  useEffect(() => { window.__smBusy = paying; return () => { window.__smBusy = false } }, [paying])
  const startCharge = () => {
    if (!ticket.lines.length) return
    if (s.requireShift && !currentShift && !training) { toast('Open a shift before taking payments'); goShift(); return }
    setPaying(true)
  }

  if (paying) {
    return <Payment db={db} calc={calc} ticket={ticket} customer={customer} canCredit={can(db, user, 'pos.credit')} training={training} onBack={() => setPaying(false)}
      onComplete={(p) => completeSale({ ticket, calc, ...p })}
      onNewSale={() => { setPaying(false); setTicket(emptyTicket()); setMobileTicket(false) }} />
  }

  const ticketCats = [{ id: 'all', name: 'All items' }, ...db.categories, { id: 'discounts', name: 'Discounts' }]
  const lowCount = (it) => it.trackStock && it.stock <= lowLevel(it, storeId)

  return (
    <>
      {training && <div className="training-bar"><GraduationCap size={16} />TRAINING MODE — sales are not saved, stock doesn't change</div>}
      <div className="topbar">
        <button className="iconbtn" onClick={openDrawer} aria-label="Menu"><Menu size={24} /></button>
        {searching ? (
          <>
            <input autoFocus className="search" placeholder="Search name, SKU or scan barcode…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} />
            <button className="iconbtn" onClick={() => { setSearching(false); setQ('') }}><X size={22} /></button>
          </>
        ) : (
          <>
            <div className="title">Sales</div>
            <button className="iconbtn" onClick={() => setSearching(true)} aria-label="Search"><Search size={22} /></button>
            <button className="iconbtn" onClick={() => setModal({ type: 'scan' })} aria-label="Scan"><ScanBarcode size={22} /></button>
          </>
        )}
        <div className="hide-sm" style={{ width: 380 - 120 }} />
      </div>
      <div className="pos">
        <div className="pos-left">
          {!q && (
            <div className="cattabs">
              {ticketCats.map((c) => (
                <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>{c.name}</button>
              ))}
            </div>
          )}
          <div className="pos-grid">
            {cat === 'discounts' && !q ? (
              discounts.map((d) => {
                const on = ticket.discountIds.includes(d.id)
                return (
                  <button key={d.id} className="tile" onClick={() => toggleTicketDiscount(d.id)} style={on ? { outline: '3px solid var(--brand)' } : null}>
                    <div className="swatch" style={{ background: '#5d6b79' }}><Tag size={34} /></div>
                    <div className="meta"><div className="n">{d.name}</div><div className="p">{d.type === 'percent' ? d.value + '%' : m(d.value)}{on ? ' · applied' : ''}</div></div>
                  </button>
                )
              })
            ) : items.length ? items.map((it) => (
              <button key={it.id} className="tile" onClick={() => tapItem(it)}>
                <TileArt item={it} color={it.color || catMap[it.categoryId]?.color || '#9e9e9e'} />
                {it.trackStock && !it.hasVariants && <span className={'stockpill' + (lowCount(it) ? ' low' : '')}>{it.stock}</span>}
                {isBundle(it) && <span className="stockpill">{bundleAvail(db, it, storeId) ?? '∞'} sets</span>}
                {it.hasVariants && <span className="stockpill">{kidsOf(it.id).length} options</span>}
                {promoOf(it) && <span className="promopill">{promoOf(it).multi ? promoOf(it).label : 'PROMO ' + m(promoOf(it).price)}</span>}
                {(it.units || []).some((u) => u.price != null && u.price !== '') && <span className="unitpill">CTN</span>}
                <div className="meta"><div className="n">{it.name}</div><div className="p">{it.hasVariants ? (() => { const ps = kidsOf(it.id).map((v) => v.price).filter((x) => x != null); return ps.length ? (Math.min(...ps) === Math.max(...ps) ? m(ps[0]) : 'from ' + m(Math.min(...ps))) : '' })() : it.price == null ? 'Variable' : m(it.price)}{it.soldBy === 'weight' ? '/kg' : ''}</div></div>
              </button>
            )) : <div className="empty" style={{ gridColumn: '1/-1' }}><Search size={36} />No items found</div>}
          </div>
        </div>

        <aside className={'ticket' + (mobileTicket ? ' open' : '')}>
          <div className="ticket-head">
            <div className="t">{ticket.name || 'Ticket'} {calc.qty > 0 && <span className="badge">{r2(calc.qty)}</span>}</div>
            <button className="iconbtn" title="Customer" onClick={() => setModal({ type: 'customer' })}>{customer ? <UserCheck size={22} color="var(--brand)" /> : <UserPlus size={22} />}</button>
            <div style={{ position: 'relative' }}>
              <button className="iconbtn" onClick={() => setMenu(!menu)}><MoreVertical size={22} /></button>
              {menu && (
                <div className="card" style={{ position: 'absolute', right: 0, top: 42, width: 220, zIndex: 10, padding: '6px 0' }} onMouseLeave={() => setMenu(false)}>
                  {[
                    ['Clear ticket', () => { if (ticket.lines.length) audit('clear_ticket', `${ticket.lines.length} items cleared`, calc.total); setTicket(emptyTicket()) }, !ticket.lines.length && !ticket.openId],
                    ['Open cash drawer (no sale)', () => { if (!training) kickDrawer(); audit('no_sale', 'Drawer opened without a sale'); notify(db, 'noSale', `🔓 Drawer opened without a sale at ${db.stores.find((x) => x.id === storeId)?.name} by ${user.name}`) }, !can(db, user, 'pos.noSale')],
                    ['Ticket history', () => setModal({ type: 'history' }), !ticket.log?.length],
                    ['Ticket discounts', () => setModal({ type: 'tdisc' }), false],
                    ...(levels.length ? [['Price level' + (level ? ': ' + level.name : ''), () => setModal({ type: 'level' }), !can(db, user, 'pos.priceLevels')]] : []),
                    [returnMode ? 'Cancel return' : 'Return an item (no receipt)', () => setReturnMode(!returnMode), !can(db, user, 'pos.refunds')],
                    ['Rename ticket', () => setModal({ type: 'save' }), !ticket.lines.length],
                    ['Delete open ticket', () => { setDb((d) => { d.openTickets = d.openTickets.filter((t) => t.id !== ticket.openId); logAudit(d, { type: 'delete_ticket', storeId, employeeId: user.id, detail: `${ticket.name}: ${ticket.lines.length} items`, amount: calc.total, ticket: ticket.name }); return d }); setTicket(emptyTicket()); toast('Open ticket deleted') }, !ticket.openId],
                    ['Close ticket view', () => setMobileTicket(false), false, 'show-sm'],
                  ].map(([l, fn, dis, cls]) => (
                    <button key={l} disabled={dis} className={'btn ghost block ' + (cls || '')} style={{ justifyContent: 'flex-start', textAlign: 'left', color: dis ? 'var(--muted)' : 'var(--text)', borderRadius: 0 }} onClick={() => { setMenu(false); fn() }}>{l}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {s.openTicketsEnabled && (
            <div className="ticket-actions">
              <button onClick={() => setModal({ type: 'open' })}>OPEN TICKETS {myTickets.length > 0 && <span className="badge">{myTickets.length}</span>}</button>
              {ticket.lines.length > 0 && <button onClick={() => (ticket.openId ? saveTicket(ticket.name) : setModal({ type: 'save' }))}>SAVE</button>}
            </div>
          )}
          {returnMode && <div className="ticket-cust" style={{ background: '#fdecea' }}><Undo2 size={18} color="var(--danger)" /><div style={{ flex: 1 }}><b>Return mode</b><div className="small muted">Scan or tap the item the customer is bringing back</div></div><button className="iconbtn" onClick={() => setReturnMode(false)}><X size={16} /></button></div>}
          {level && <div className="ticket-cust"><Tag size={18} color="var(--brand-700)" /><div style={{ flex: 1 }}><b>{level.name} prices</b></div>{can(db, user, 'pos.priceLevels') && <button className="iconbtn" onClick={() => applyLevel(null)}><X size={16} /></button>}</div>}
          {customer && (
            <div className="ticket-cust">
              <UserCheck size={18} color="var(--brand-700)" />
              <div style={{ flex: 1 }}><b>{customer.name}</b><div className="small muted">{customer.points} pts{ticket.pointsRedeemedPts ? ` · redeeming ${ticket.pointsRedeemedPts}` : ''}</div></div>
              <button className="iconbtn" onClick={() => { const hadLevel = customer?.priceLevelId && customer.priceLevelId === ticket.priceLevelId; setTicket((t) => withLog({ ...t, customerId: null, pointsRedeemedPts: 0 }, user, { type: 'customer_removed', name: customer?.name })); if (hadLevel) applyLevel(null) }}><X size={16} /></button>
            </div>
          )}
          <div className="ticket-lines">
            {calc.lines.length === 0 ? (
              <div className="empty"><ShoppingCart size={40} />Tap items or scan a barcode to add them</div>
            ) : calc.lines.map((l) => (
              <div key={l.key} className={'tline' + (l.qty < 0 ? ' ret' : '')} onClick={() => setModal({ type: 'line', key: l.key })}>
                <div className="nm">
                  {l.qty < 0 && <span className="badge red" style={{ marginRight: 4 }}>RETURN</span>}<b>{l.name}</b> <span className="x">x {Math.abs(l.qty)}</span>
                  {l.levelName && <div className="x">{l.levelName} price</div>}
                  {l.comment && <div className="x">{l.comment}</div>}
                  {l.promoDiscount > 0 && <div className="dsc">🏷 {l.promo?.name} -{m(l.promoDiscount)}</div>}
                  {l.lineDiscount - (l.promoDiscount || 0) > 0.004 && <div className="dsc">Discount -{m(l.lineDiscount - (l.promoDiscount || 0))}</div>}
                </div>
                <div className="tnum">{m(l.gross)}</div>
              </div>
            ))}
            {calc.lines.length > 0 && (
              <div style={{ padding: '8px 0' }}>
                {ticket.discountIds.map((id) => {
                  const d = db.discounts.find((x) => x.id === id)
                  return d && <div className="tsum" key={id}><span style={{ color: 'var(--brand-700)' }}><Percent size={12} /> {d.name}</span><button className="btn sm ghost" onClick={() => toggleTicketDiscount(id)}>remove</button></div>
                })}
                {calc.discountTotal > 0 && <div className="tsum"><span>Discounts</span><span className="tnum">-{m(calc.discountTotal)}</span></div>}
                {calc.taxBreak.map((t) => <div className="tsum" key={t.id}><span>{t.name}{t.inclusive ? ' (included)' : ''}</span><span className="tnum">{m(t.amount)}</span></div>)}
              </div>
            )}
          </div>
          <div className="tsum total"><span>{calc.total < 0 ? 'To give back' : 'Total'}</span><span className="tnum">{m(Math.abs(calc.total))}</span></div>
          <button className="charge" disabled={!calc.lines.length} onClick={startCharge}>{calc.total < 0 ? 'REFUND DIFFERENCE' : 'CHARGE'}<small>{m(Math.abs(calc.total))}</small></button>
        </aside>
      </div>
      <button className="btn primary mobile-ticket-btn" style={{ padding: 16, display: mobileTicket ? 'none' : undefined }} onClick={() => setMobileTicket(true)}>
        <ShoppingCart size={20} /> Ticket ({r2(calc.qty)}) · {m(calc.total)}
      </button>

      {modal?.type === 'unit' && (
        <Modal title={modal.item.name} onClose={() => setModal(null)}>
          <div className="var-grid">{sellUnits(modal.item).map((u) => (
            <button key={u.id} className="var-btn" onClick={() => { setModal(null); if (u.id === 'base') { if (modal.item.price == null) setModal({ type: 'price', item: modal.item }); else addLine(modal.item) } else addLine(modal.item, 1, Number(u.price), u) }}>
              <b>{u.name}{u.qty > 1 ? ` × ${u.qty}` : ''}</b><span>{u.price == null || u.price === '' ? 'Variable' : m(Number(u.price))}</span>
              {u.qty > 1 && modal.item.price ? <span className="small muted">{m(Number(u.price) / u.qty)} each · save {Math.max(0, Math.round((1 - Number(u.price) / (modal.item.price * u.qty)) * 100))}%</span> : null}
            </button>))}</div>
        </Modal>
      )}
      {modal?.type === 'variant' && (
        <Modal title={modal.item.name} onClose={() => setModal(null)}>
          <div className="var-grid">{kidsOf(modal.item.id).map((v) => (
            <button key={v.id} className="var-btn" onClick={() => { setModal(null); tapItem(v) }}>
              <b>{v.variantName}</b><span>{v.price == null ? 'Variable' : m(v.price)}</span>
              {v.trackStock && <span className={'small ' + (v.stock <= 0 ? 'neg' : 'muted')}>{v.stock} in stock</span>}
            </button>))}</div>
        </Modal>
      )}
      {modal?.type === 'price' && <PriceModal item={modal.item} s={s} onClose={() => setModal(null)} onOk={(p) => { addLine(modal.item, 1, p); setModal(null) }} />}
      {modal?.type === 'weight' && <WeightModal item={modal.item} s={s} onClose={() => setModal(null)} onOk={(w) => { addLine(modal.item, w); setModal(null) }} />}
      {modal?.type === 'scan' && <ScanModal onClose={() => setModal(null)} onScan={(c) => { if (scan(c)) setModal(null) }} />}
      {modal?.type === 'line' && (() => {
        const l = ticket.lines.find((x) => x.key === modal.key)
        return l && <LineModal line={l} db={db} user={user} onClose={() => setModal(null)} onSave={(p) => {
          if (Math.abs(p.qty) < Math.abs(l.qty)) audit('void_qty', `${l.name}: ${l.qty} → ${p.qty}`, (Math.abs(l.qty) - Math.abs(p.qty)) * l.price)
          if (p.price !== l.price) audit('price_override', `${l.name}: ${m(l.price)} → ${m(p.price)}`, (l.price - p.price) * p.qty)
          const ev = []
          if (p.qty !== l.qty) ev.push({ type: 'qty', name: l.name, from: l.qty, to: p.qty })
          if (p.price !== l.price) ev.push({ type: 'price', name: l.name, from: l.price, to: p.price })
          for (const id of p.discountIds) if (!(l.discountIds || []).includes(id)) ev.push({ type: 'line_discount', name: l.name, discount: db.discounts.find((d) => d.id === id)?.name, on: true })
          for (const id of l.discountIds || []) if (!p.discountIds.includes(id)) ev.push({ type: 'line_discount', name: l.name, discount: db.discounts.find((d) => d.id === id)?.name, on: false })
          if ((p.comment || '') !== (l.comment || '')) ev.push({ type: 'comment', name: l.name, text: p.comment })
          updateLine(l.key, { ...p, noPromo: p.price !== l.price ? true : l.noPromo, manualPrice: p.price !== l.price ? true : l.manualPrice }, ev); setModal(null) }} onRemove={() => { removeLine(l.key); setModal(null) }} />
      })()}
      {modal?.type === 'tdisc' && (
        <Modal title="Ticket discounts" onClose={() => setModal(null)}>
          {discounts.length === 0 && <div className="muted">No discounts yet. Add them in Back office → Discounts.</div>}
          {discounts.map((d) => (
            <label key={d.id} className="check"><input type="checkbox" checked={ticket.discountIds.includes(d.id)} onChange={() => toggleTicketDiscount(d.id)} />
              <span style={{ flex: 1 }}>{d.name}</span><span className="muted">{d.type === 'percent' ? d.value + '%' : m(d.value)}</span></label>
          ))}
        </Modal>
      )}
      {modal?.type === 'customer' && <CustomerModal db={db} setDb={setDb} ticket={ticket} setTicket={setTicket} user={user} storeId={storeId} applyLevel={applyLevel} onClose={() => setModal(null)} />}
      {modal?.type === 'history' && <Modal wide title={`Ticket history${ticket.name ? ' — ' + ticket.name : ''}`} onClose={() => setModal(null)}><TicketHistory db={db} log={ticket.log} /></Modal>}
      {modal?.type === 'level' && (
        <Modal title="Price level for this ticket" onClose={() => setModal(null)}>
          {[{ id: null, name: 'Normal prices' }, ...levels].map((lv) => <div key={lv.id || 'none'} className="list-item" onClick={() => { applyLevel(lv.id); setModal(null) }}><span className="grow"><b>{lv.name}</b></span>{(ticket.priceLevelId || null) === lv.id && <span className="badge green">in use</span>}</div>)}
          <div className="muted small" style={{ marginTop: 8 }}>Items without a price for the level keep their normal price.</div>
        </Modal>
      )}
      {modal?.type === 'save' && <SaveTicketModal s={s} initial={ticket.name} onClose={() => setModal(null)} onSave={saveTicket} />}
      {modal?.type === 'open' && (
        <Modal title="Open tickets" onClose={() => setModal(null)}>
          {myTickets.length === 0 && <div className="empty">No open tickets</div>}
          {[...myTickets].sort((a, b) => b.createdAt - a.createdAt).map((t) => {
            const c = calcTicket(t, db)
            const emp = db.employees.find((e) => e.id === t.employeeId)
            return (
              <div key={t.id} className="list-item" onClick={() => openTicket(t)}>
                <div style={{ flex: 1 }}><b>{t.name}</b><div className="small muted">{new Date(t.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {emp?.name} · {c.qty} items</div></div>
                <b className="tnum">{m(c.total)}</b>
              </div>
            )
          })}
        </Modal>
      )}
    </>
  )
}

function PriceModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  return (
    <Modal title={item.name} onClose={onClose} footer={<button className="btn primary" disabled={!(Number(v) > 0)} onClick={() => onOk(r2(Number(v)))}>ADD</button>}>
      <Field label={`Price (${s.currency})`}><input autoFocus className="input" type="number" inputMode="decimal" step="0.01" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && Number(v) > 0 && onOk(r2(Number(v)))} /></Field>
    </Modal>
  )
}
function WeightModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  const w = Number(v)
  return (
    <Modal title={item.name} onClose={onClose} footer={<button className="btn primary" disabled={!(w > 0)} onClick={() => onOk(r2(w * 1000) / 1000)}>ADD</button>}>
      <Field label="Weight (kg)"><input autoFocus className="input" type="number" inputMode="decimal" step="0.001" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && w > 0 && onOk(w)} /></Field>
      <div className="muted">{money(item.price, s)}/kg · Amount: <b>{money(r2(w * item.price), s)}</b></div>
    </Modal>
  )
}
function ScanModal({ onClose, onScan }) {
  const [v, setV] = useState('')
  return (
    <Modal title="Scan or enter barcode" onClose={onClose} footer={<button className="btn primary" onClick={() => { onScan(v); setV('') }}>ADD</button>}>
      <Field label="Barcode / SKU"><input autoFocus className="input" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { onScan(v); setV('') } }} /></Field>
      <div className="muted small">A USB/Bluetooth barcode scanner works anywhere on the sales screen — just scan. Weight-embedded barcodes (starting with 2) are supported.</div>
    </Modal>
  )
}

function LineModal({ line, db, user, onClose, onSave, onRemove }) {
  const neg = line.qty < 0
  const [qty, setQty] = useState(String(Math.abs(line.qty)))
  const [price, setPrice] = useState(String(line.price))
  const [disc, setDisc] = useState(line.discountIds || [])
  const [comment, setComment] = useState(line.comment || '')
  const canPrice = can(db, user, 'pos.changePrice')
  const q = Number(qty)
  const save = () => q > 0 && onSave({ qty: (neg ? -1 : 1) * r2(q * 1000) / 1000, price: canPrice && !line.returnOf ? r2(Number(price) || 0) : line.price, discountIds: disc, comment })
  return (
    <Modal title={line.name} onClose={onClose}
      footer={<><button className="btn danger" onClick={onRemove}><Trash2 size={16} />Remove</button><div style={{ flex: 1 }} /><button className="btn primary" onClick={save}>SAVE</button></>}>
      <Field label={neg ? 'Quantity returned' : 'Quantity'}>
        <div className="qty-ctl">
          <button onClick={() => setQty(String(Math.max(0, r2(q - 1))))}><Minus size={18} /></button>
          <input value={qty} inputMode="decimal" onChange={(e) => setQty(e.target.value)} />
          <button onClick={() => setQty(String(line.returnOf ? Math.min(line.maxQty || Infinity, r2(q + 1)) : r2(q + 1)))}><Plus size={18} /></button>
        </div>
      </Field>
      {neg && <div className="rv-warn" style={{ marginBottom: 10 }}><Undo2 size={16} />Returned item — goes back into stock when the sale is completed</div>}
      <Field label={'Price' + (canPrice ? '' : ' (not allowed for your role)')}><input className="input" type="number" step="0.01" disabled={!canPrice || !!line.returnOf} value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
      <Field label="Comment"><input className="input" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Optional note" /></Field>
      <Field label="Discounts">
        {db.discounts.map((d) => (
          <label key={d.id} className="check"><input type="checkbox" checked={disc.includes(d.id)} onChange={() => setDisc(disc.includes(d.id) ? disc.filter((x) => x !== d.id) : [...disc, d.id])} />
            <span style={{ flex: 1 }}>{d.name}</span><span className="muted">{d.type === 'percent' ? d.value + '%' : money(d.value, db.settings)}</span></label>
        ))}
      </Field>
    </Modal>
  )
}

function SaveTicketModal({ s, initial, onClose, onSave }) {
  const [name, setName] = useState(initial || '')
  return (
    <Modal title="Save ticket" onClose={onClose} footer={<button className="btn primary" onClick={() => onSave(name.trim())}>SAVE</button>}>
      <Field label="Name"><input autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Counter 1, Mr Lee" onKeyDown={(e) => e.key === 'Enter' && onSave(name.trim())} /></Field>
      {s.predefinedTickets?.length > 0 && <>
        <div className="muted small" style={{ marginBottom: 8 }}>Predefined tickets</div>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {s.predefinedTickets.map((p) => <button key={p} className="btn sm" onClick={() => onSave(p)}>{p}</button>)}
        </div>
      </>}
    </Modal>
  )
}

function CustomerModal({ db, setDb, ticket, setTicket, onClose, user, storeId, applyLevel }) {
  const [hist, setHist] = useState(false)
  const pick = (c) => { setTicket((t) => withLog({ ...t, customerId: c.id, pointsRedeemedPts: 0 }, user, { type: 'customer', name: c.name })); if (c.priceLevelId) applyLevel(c.priceLevelId); else if (ticket.priceLevelId && db.customers.find((x) => x.id === ticket.customerId)?.priceLevelId === ticket.priceLevelId) applyLevel(null); onClose() }
  const [pay, setPay] = useState(null)
  const s = db.settings
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', email: '' })
  const cur = db.customers.find((c) => c.id === ticket.customerId)
  const [redeem, setRedeem] = useState(String(ticket.pointsRedeemedPts || ''))
  const list = db.customers.filter((c) => !q || c.name.toLowerCase().includes(q.toLowerCase()) || (c.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '###'))
  if (cur && !adding) {
    const maxPts = cur.points
    return (
      <Modal title={cur.name} onClose={onClose} footer={<>
        <button className="btn danger" onClick={() => { const hadLevel = cur.priceLevelId && cur.priceLevelId === ticket.priceLevelId; setTicket((t) => withLog({ ...t, customerId: null, pointsRedeemedPts: 0 }, user, { type: 'customer_removed', name: cur.name })); if (hadLevel) applyLevel(null); onClose() }}>Remove from ticket</button>
        <div style={{ flex: 1 }} />
        <button className="btn primary" onClick={() => { const p = Math.max(0, Math.min(maxPts, Math.floor(Number(redeem) || 0))); setTicket((t) => (p === (t.pointsRedeemedPts || 0) ? t : withLog({ ...t, pointsRedeemedPts: p }, user, { type: 'points', pts: p }))); onClose() }}>DONE</button></>}>
        <div className="grid2">
          <Field label="Phone"><div>{cur.phone || '-'}</div></Field>
          <Field label="Points"><div><b>{cur.points}</b> <span className="muted small">≈ {money(cur.points * s.pointValue, s)}</span></div></Field>
          <Field label="Visits"><div>{cur.visits}</div></Field>
          <Field label="Total spent"><div>{money(cur.spent, s)}</div></Field>
        </div>
        {(s.creditEnabled !== false || balanceOf(db, cur.id) !== 0) && (() => { const bal = balanceOf(db, cur.id); return (
          <div className="card card-pad" style={{ background: 'var(--brand-50)', marginBottom: 14 }}>
            <div className="row"><div className="grow"><div className="small muted">{bal < 0 ? 'Prepaid balance (can be spent)' : 'Credit (hutang) owed'}</div><b style={{ fontSize: 20, color: bal < 0 ? 'var(--ok)' : undefined }}>{money(Math.abs(bal), s)}</b>
              <div className="small muted">{cur.creditLimit > 0 ? 'Credit limit ' + money(cur.creditLimit, s) : 'No credit limit — can only spend prepaid money'}</div></div>
              <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                {can(db, user, 'pos.credit') && !pay && <button className="btn" onClick={() => setPay({ amount: bal > 0 ? String(bal) : '', type: s.paymentTypes[0] })}>{bal > 0 ? 'Receive payment' : 'Top up'}</button>}
                {(db.creditTx || []).some((t) => t.customerId === cur.id) && <button className="btn ghost" onClick={() => setHist(!hist)}><History size={16} />{hist ? 'Hide history' : 'Hutang history'}</button>}
              </div></div>
            {hist && <div style={{ marginTop: 10, maxHeight: 420, overflow: 'auto' }}><div className="muted small" style={{ marginBottom: 6 }}>Tap a purchase to see who added each item and when. Staff only — the customer doesn't see this.</div><CreditHistory db={db} customerId={cur.id} /></div>}
            {pay && <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <input className="input" style={{ width: 120 }} type="number" step="0.01" autoFocus placeholder="Amount" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} />
              <select className="input" style={{ width: 'auto' }} value={pay.type} onChange={(e) => setPay({ ...pay, type: e.target.value })}>{s.paymentTypes.filter((t) => !/credit|hutang/i.test(t)).map((t) => <option key={t}>{t}</option>)}</select>
              <button className="btn primary" disabled={!(Number(pay.amount) > 0)} onClick={() => {
                const amt = r2(Number(pay.amount))
                setDb((d) => {
                  addCredit(d, { customerId: cur.id, type: 'payment', amount: amt, method: pay.type, storeId, employeeId: user.id, note: bal > 0 ? '' : 'Top up' })
                  // cash goes into this shop's open shift as a pay-in
                  const sh = d.shifts.find((x) => !x.closedAt && x.storeId === storeId)
                  if (sh && isCash(pay.type)) sh.moves.push({ id: uid(), kind: 'in', amount: amt, note: (bal > 0 ? 'Credit repayment: ' : 'Prepaid top up: ') + cur.name, at: Date.now(), by: user.id })
                  return d
                })
                setPay(null); toast(`${money(amt, s)} received`)
              }}>SAVE</button></div>}
          </div>) })()}
        {s.loyaltyEnabled && (
          <Field label={`Redeem points (1 pt = ${money(s.pointValue, s)})`}>
            <div className="row"><input className="input grow" type="number" min="0" max={maxPts} value={redeem} onChange={(e) => setRedeem(e.target.value)} /><button className="btn" onClick={() => setRedeem(String(maxPts))}>Max</button></div>
          </Field>
        )}
      </Modal>
    )
  }
  if (adding) {
    return (
      <Modal title="New customer" onClose={onClose} footer={<button className="btn primary" disabled={!f.name.trim()} onClick={() => {
        const c = { id: uid('cu_'), ...f, name: f.name.trim(), points: 0, visits: 0, spent: 0, note: '', createdAt: Date.now() }
        setDb((d) => { d.customers.push(c); return d }); pick(c); toast('Customer added')
      }}>SAVE</button>}>
        <Field label="Name"><input autoFocus className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Phone"><input className="input" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        <Field label="Email"><input className="input" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
      </Modal>
    )
  }
  return (
    <Modal title="Add customer to ticket" onClose={onClose} footer={<button className="btn primary" onClick={() => { setAdding(true); setF({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' }) }}><Plus size={16} />NEW CUSTOMER</button>}>
      <input autoFocus className="input" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
      <div style={{ marginTop: 8 }}>
        {list.slice(0, 50).map((c) => (
          <div key={c.id} className="list-item" onClick={() => pick(c)}>
            <div className="dot" style={{ width: 36, height: 36, background: 'var(--brand-100)', color: 'var(--brand-700)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 13 }}>{initials(c.name)}</div>
            <div style={{ flex: 1 }}><b>{c.name}</b><div className="small muted">{c.phone || c.email || '—'}</div></div>
            {balanceOf(db, c.id) > 0 && <span className="badge red">owes {money(balanceOf(db, c.id), s)}</span>}
            {balanceOf(db, c.id) < 0 && <span className="badge green">prepaid {money(-balanceOf(db, c.id), s)}</span>}
            {c.priceLevelId && <span className="badge">{(db.settings.priceLevels || []).find((x) => x.id === c.priceLevelId)?.name}</span>}
            <span className="badge">{c.points} pts</span>
          </div>
        ))}
        {!list.length && <div className="empty">No customers match</div>}
      </div>
    </Modal>
  )
}



function TileArt({ item, color }) {
  const img = useImage(item.image)
  if (img) return <div className="photo" style={{ backgroundImage: `url(${img})` }} />
  return <div className="swatch" style={{ background: color }}>{initials(item.name)}</div>
}
