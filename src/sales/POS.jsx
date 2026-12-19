import { useEffect, useMemo, useRef, useState } from 'react'
import { useMore } from '../core/more'
import {
  Menu,
  Search,
  X,
  UserPlus,
  UserCheck,
  MoreVertical,
  Trash2,
  Percent,
  Minus,
  Plus,
  ScanBarcode,
  ShoppingCart,
  Tag,
  Undo2,
  GraduationCap,
  History,
  Pencil,
  Check,
  ChevronLeft,
  ChevronDown,
  ChevronUp,
  Layers,
  MessageSquare,
  Rows3,
  Columns3,
  Settings2,
} from 'lucide-react'
import {
  money,
  r2,
  uid,
  MAX_PRICE,
  BIG_AMOUNT,
  phoneOk,
  phoneMsg,
  emailOk,
  TILE_COLORS,
  rightNow,
} from '../core/format'
import { calcTicket, isVariableDisc, discValue, discLabel, costPctOf } from './ticket'
import { Modal, Field, initials, toast, askConfirm, rowButton } from '../core/ui'
import Payment from './Payment'
import { viewItems, can, roleOf } from '../core/model'
import { useStore } from '../core/store'
import { useImage } from '../core/images'
import { logAudit } from '../core/audit'
import { balanceOf } from '../customers/credit'
import { findCode } from '../items/catalog'
import { unitsOf, fmtQty } from '../items/units'
import { promoPriceFor } from './promotions'
import { lowLevel } from '../stock/stockRules'
import { cdsSend } from './cds'
import { openDrawer as kickDrawer } from '../devices/printer'
import { notify } from '../core/alerts'
import { levelsOf, levelPrice } from '../items/catalog'
import { isBundle, bundleAvail } from '../stock/stockRules'
import { latestDb, setPaymentOpen } from '../core/live'
import { withLog, withLogs, TicketHistory, CreditHistory, addedNote } from './TicketLog'
import { archiveTicket } from './ticketArchive'
import { paidOf, unionPayments } from './ticketPayments'
import { PartPayModal } from './PartPayModal'
import { PastTickets } from './PastTickets'
import { TilePicker, getItemLayout, getLastTab, setLastTab } from './SalePages'
import { pagesFor, shelfSize, resizeTiles, NEW_SHELF, MIN_COLS, MAX_COLS, MIN_ROWS, MAX_ROWS } from './shelf'
import { printBill } from '../devices/printer'
import { ScanButton } from '../devices/Scanner'
import { askReason, askManagerPin, isManagerUser, bigMoneyOk, bigLimit } from '../staff/ManagerPin'
import { uniqueName, clip, TICKET_NAME_MAX, NAME_MAX, cashOk } from '../core/valid'
import { readJson, writeJson, readText, writeText, forget } from '../core/device'
import { searchItems } from '../items/catalog'
import { isCashPay } from '../money/payKinds'
import { reverseCreditPayment, receiveCreditPayment, mustOpenShift, ownerWithoutShift } from '../money/money'
import { openShiftOf } from '../core/shifts'

export const emptyTicket = () => ({
  lines: [],
  discountIds: [],
  discountVals: {},
  customerId: null,
  name: '',
  openId: null,
  pointsRedeemedPts: 0,
  priceLevelId: null,
  ageOk: false,
  log: [],
  payments: [],
})
// the ticket being rung up is kept on the device, so a lock, reload or crash doesn't lose it
const DRAFT = (storeId) => 'sinimart-draft-' + storeId
export function loadDraft(storeId) {
  try {
    const { paidAs, ...t } = readJson(DRAFT(storeId), {})
    // already paid (the app closed on the "Sale complete" screen): never offer it for payment again.
    // If the receipt did not reach the device, the ticket stays so it can be rung up.
    if (!t.lines || (paidAs && latestDb()?.receipts.some((r) => r.id === paidAs))) return null
    return { ...emptyTicket(), ...t }
  } catch {
    return null
  }
}
export function saveDraft(storeId, t) {
  if (!t || (!t.lines.length && !t.customerId && !t.openId)) forget(DRAFT(storeId))
  else writeJson(DRAFT(storeId), t)
}

export default function POS({
  db,
  setDb,
  user,
  openDrawer,
  completeSale,
  completePartPayment,
  currentShift,
  goShift,
  training,
}) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  // Low: the customer (and their points) stay with the person who added them — after
  // Lock / switch user the next person starts without someone else's customer on the ticket
  const [ticket, setTicket] = useState(() => {
    const t = { ...(loadDraft(storeId) || emptyTicket()) }
    // a half-finished no-receipt return belongs to whoever started it — it is not handed to the next user
    if (t.lines.some((l) => l.qty < 0 && !l.returnOf && l.addedBy && l.addedBy !== user.id)) {
      delete t.returnReason
      delete t.returnApprovedBy
      t.lines = t.lines.filter((l) => !(l.qty < 0 && !l.returnOf && l.addedBy && l.addedBy !== user.id))
    }
    if (t.customerId && t.custBy && t.custBy !== user.id)
      return { ...t, customerId: null, pointsRedeemedPts: 0, custBy: null }
    return t
  })
  useEffect(() => {
    saveDraft(storeId, ticket)
  }, [ticket, storeId])
  const [returnMode, setReturnMode] = useState(false)
  const narrow = useNarrow()
  // swipe a ticket line to the left to remove it
  const [swipe, setSwipe] = useState(null)
  const drag = useRef(null),
    dragged = useRef(false)
  const levels = levelsOf(db)
  const level = levels.find((x) => x.id === ticket.priceLevelId) || null
  // front page = the chosen shelf; everything else (all items, categories, discounts) lives behind search
  const [shelfId, setShelfIdRaw] = useState(() => getLastTab().replace(/^pg:/, ''))
  const setShelfId = (id) => {
    setShelfIdRaw(id)
    setLastTab(id)
  }
  const [cat, setCat] = useState('all') // category chip while searching
  const [editing, setEditing] = useState(false)
  const [selSlot, setSelSlot] = useState(null)
  const [shelfMenu, setShelfMenu] = useState(false)
  const itemLayout = getItemLayout()
  const [q, setQ] = useState('')
  const [searching, setSearching] = useState(false) // false | 'type' (keyboard up) | 'browse' (opened from a category tile)
  const openSearch = (c = 'all', type = true) => {
    setCat(c)
    setQ('')
    setSearching(type ? 'type' : 'browse')
    setEditing(false)
    setSelSlot(null)
    setShelfMenu(false)
  }
  const closeSearch = () => {
    setSearching(false)
    setQ('')
    setCat('all')
  }
  const [modal, setModal] = useState(null) // {type, ...}
  const [paying, setPaying] = useState(false)
  const [part, setPart] = useState(null) // an amount being paid on a saved ticket (not the whole balance)
  const [mobileTicket, setMobileTicket] = useState(false)
  const [menu, setMenu] = useState(false)
  const [showAdder, setShowAdderS] = useState(() => readText('sinimart-show-adder') === '1')
  const setShowAdder = (v) => {
    setShowAdderS(v)
    writeText('sinimart-show-adder', v ? '1' : '0')
  }
  useEffect(() => {
    if (!menu && !shelfMenu) return
    const k = (e) => {
      if (e.key === 'Escape') {
        setMenu(false)
        setShelfMenu(false)
      }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [menu, shelfMenu])
  useEffect(() => {
    if (modal) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- a pop-up closes the menus under it
      setMenu(false)
      setShelfMenu(false)
    }
  }, [modal])

  const calcIn = { ...ticket, pointsRedeemed: r2((ticket.pointsRedeemedPts || 0) * s.pointValue) }
  const calc = useMemo(() => calcTicket(calcIn, db, { storeId }), [ticket, db, storeId]) // eslint-disable-line
  const customer = db.customers.find((c) => c.id === ticket.customerId)
  const catMap = Object.fromEntries(db.categories.map((c) => [c.id, c]))
  const audit = (type, detail, amount = 0) =>
    setDb((d) => {
      logAudit(d, { type, storeId, employeeId: user.id, detail, amount: r2(amount), ticket: ticket.name || null })
      return d
    })
  // customer-facing display follows the ticket
  // not while paying: Payment drives the display then (amount, QR, thank-you + change), and a sale being saved
  // or a cloud sync must not put the paid items back on screen
  useEffect(() => {
    if (paying) return
    cdsSend({
      type: 'ticket',
      store: db.stores.find((x) => x.id === storeId)?.name,
      lines: calc.lines.map((l) => ({
        name: l.name,
        qty: l.qty,
        gross: l.gross,
        promo: l.promo?.name,
        promoDiscount: l.promoDiscount,
      })),
      subtotal: calc.subtotal,
      discount: calc.discountTotal,
      total: calc.total,
      customer: customer?.name,
      currency: s.currency,
    })
  }, [calc, customer, storeId, paying]) // eslint-disable-line
  // items as this shop sees them (shop price + shop stock)
  const shopItems = useMemo(() => viewItems(db, storeId), [db, storeId])
  const discounts = db.discounts.filter((d) => !d.restricted || can(db, user, 'pos.restrictedDiscounts'))
  // every saved ticket of this shop is visible to every staff member (hutang tickets, a colleague's open tables…)
  // the category chips take at most two rows; when some do not fit, MORE shows them all (a phone has room for few)
  const catBox = useRef(null)
  const [allCats, setAllCats] = useState(false)
  const [catsCut, setCatsCut] = useState(false)
  useEffect(() => {
    const el = catBox.current
    if (!el) return
    const check = () => setCatsCut(!allCats && el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  })
  const myTickets = db.openTickets.filter((t) => (t.storeId || storeId) === storeId)

  const items = useMemo(() => {
    let list = shopItems.filter((i) => i.available !== false && !i.parentId)
    if (cat !== 'all' && cat !== 'discounts' && db.categories.some((c) => c.id === cat))
      list = list.filter((i) => i.categoryId === cat)
    if (q.trim()) {
      const t = q.toLowerCase()
      list = searchItems(
        shopItems.filter((i) => !i.hasVariants && i.available !== false),
        t,
      )
    }
    return list
  }, [shopItems, cat, q, db.categories])
  const [shownItems, moreItems] = useMore(items, [cat, q, storeId, searching ? 1 : 0].join('|'))
  const kidsOf = (id) => shopItems.filter((i) => i.parentId === id && i.available !== false)
  const promoCache = useMemo(() => new Map(), [db.promotions, storeId]) // eslint-disable-line
  const promoOf = (it) => {
    if (!db.promotions?.length || it.price == null) return null
    // eslint-disable-next-line react-hooks/immutability -- a promotion price is worked out once per item, when its tile is first drawn
    if (!promoCache.has(it.id)) promoCache.set(it.id, promoPriceFor(db, it, storeId, it.price))
    return promoCache.get(it.id)
  }

  // Ticket ops
  const inTicket = (id) => ticket.lines.filter((l) => l.itemId === id).reduce((a, l) => a + l.qty * (l.unitQty || 1), 0)
  const catOf = (item) =>
    db.categories.find(
      (c) => c.id === (item.parentId ? db.items.find((x) => x.id === item.parentId)?.categoryId : item.categoryId),
    )
  const needsAge = (item) =>
    !!(
      item.ageCheck ||
      catOf(item)?.ageCheck ||
      (item.parentId && db.items.find((x) => x.id === item.parentId)?.ageCheck)
    )
  const ageOk = useRef(ticket.ageOk)
  // eslint-disable-next-line react-hooks/refs -- addLine waits for the age question and must then see the newest answer
  ageOk.current = ticket.ageOk
  // unit: null = piece, or a carton/pack unit { id, name, qty, price }; price null = normal (or price-level) price
  const addLine = async (item, qty = 1, price = null, unit = null) => {
    if (needsAge(item) && !ageOk.current) {
      const ok = await askConfirm(
        <>
          <b style={{ fontSize: 18 }}>Age check: {item.name}</b>
          <p>
            Is the customer <b>18 or older</b>? Ask to see their IC if you are not sure.
          </p>
        </>,
        { ok: 'YES, 18 OR OLDER', cancel: "NO — DON'T SELL" },
      )
      if (!ok) {
        audit('age_refused', item.name)
        toast('Not added — customer under 18')
        return
      }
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
    // selling below zero — warn, ask a manager, or not allowed (Settings)
    const neg = s.negStockMode || (s.blockNegativeStock ? 'block' : 'warn')
    const short = !ret && item.trackStock && item.stock - inTicket(item.id) - need < 0
    if (short && neg === 'block') {
      toast(`${item.name} is out of stock at this shop`)
      return
    }
    if (short && neg === 'pin' && !isManagerUser(db, user)) {
      const by = await askManagerPin({
        db,
        title: 'Not enough stock',
        why: `${item.name}: the system shows ${fmtQty(item, Math.max(0, item.stock - inTicket(item.id)))} at this shop. A manager approves selling it anyway.`,
      })
      if (!by) return
      audit('below_zero', `${item.name} (approved by ${by.name})`)
    }
    if (!ret && isBundle(item)) {
      const av = bundleAvail(db, item, storeId)
      if (av != null && av - inTicket(item.id) - need < 0) {
        if (neg === 'block') {
          toast(`${item.name}: not enough items inside in stock`)
          return
        }
        toast(`${item.name}: only ${Math.max(0, av)} can be made from stock`)
      }
    }
    setTicket((t0) => {
      // ticket history: who started the ticket, who added what, when
      const t = t0.lines.length || t0.log?.length ? t0 : withLog(t0, user, { type: 'create' })
      const same = t.lines.find(
        (l) =>
          l.itemId === item.id &&
          (l.unitId || null) === (unit?.id || null) &&
          l.price === p &&
          item.soldBy !== 'weight' &&
          !(l.discountIds || []).length &&
          !l.returnOf &&
          l.qty < 0 === ret,
      )
      if (same && Math.abs(r2(same.qty + qty * sign)) > MAX_QTY) {
        toast(`At most ${MAX_QTY.toLocaleString()} of one item on a ticket`)
        return t
      }
      if (same)
        return withLog(
          { ...t, lines: t.lines.map((l) => (l === same ? { ...l, qty: r2(l.qty + qty * sign) } : l)) },
          user,
          { type: ret ? 'return' : 'add', key: same.key, name: same.name, qty: qty * sign, price: p },
        )
      const line = {
        key: uid(),
        itemId: item.id,
        name: unit ? `${item.name} (${unit.name}${uq > 1 && Number.isInteger(uq) ? ' ' + uq : ''})` : item.name,
        price: p,
        qty: qty * sign,
        discountIds: [],
        taxIds: item.taxIds || [],
        cost: r2((item.cost || 0) * uq),
        ...(costPctOf(item.costPct) ? { costPct: costPctOf(item.costPct) } : {}),
        addedBy: user.id,
        addedAt: Date.now(),
      }
      if (unit) Object.assign(line, { unitId: unit.id, unitName: unit.name, unitQty: uq })
      if (lp != null) Object.assign(line, { levelId: ticket.priceLevelId, levelName: level?.name })
      if (price != null && !unit) line.variable = true
      if (ret) Object.assign(line, { noPromo: true })
      return withLog({ ...t, lines: [...t.lines, line] }, user, {
        type: ret ? 'return' : 'add',
        key: line.key,
        name: line.name,
        qty: line.qty,
        price: p,
      })
    })
    if (!ret && item.trackStock && item.stock - inTicket(item.id) - need < 0)
      toast(
        item.stock - inTicket(item.id) <= 0
          ? `${item.name}: out of stock at this shop`
          : `${item.name}: only ${fmtQty(item, Math.max(0, item.stock - inTicket(item.id)))} left at this shop`,
      )
  }
  // price level change (customer or manual): re-price lines that use the normal / level price
  const applyLevel = (levelId) =>
    setTicket((t) =>
      withLog(
        {
          ...t,
          priceLevelId: levelId,
          lines: t.lines.map((l) => {
            if (l.unitId || l.variable || l.manualPrice || l.returnOf) return l
            const it = shopItems.find((i) => i.id === l.itemId)
            if (!it) return l
            const lp = levelPrice(it, levelId)
            const lv = levels.find((x) => x.id === levelId)
            return {
              ...l,
              price: lp ?? it.price,
              levelId: lp != null ? levelId : null,
              levelName: lp != null ? lv?.name : null,
            }
          }),
        },
        user,
        { type: 'level', name: levels.find((x) => x.id === levelId)?.name || null },
      ),
    )
  const sellUnits = (item) => unitsOf(item).filter((u) => u.id === 'base' || (u.price != null && u.price !== ''))
  const tapItem = (item, unit) => {
    if (item.hasVariants) return setModal({ type: 'variant', item })
    if (unit) return addLine(item, 1, Number(unit.price), unit)
    if (sellUnits(item).length > 1 && item.soldBy !== 'weight') return setModal({ type: 'unit', item })
    if (item.price == null) return setModal({ type: 'price', item })
    if (item.soldBy === 'weight') return setModal({ type: 'weight', item })
    addLine(item)
  }
  const updateLine = (key, patch, events = []) =>
    setTicket((t) =>
      withLogs({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }, user, events),
    )
  const blockVoid = (l) => {
    const saved =
      ticket.openId && db.openTickets.find((t) => t.id === ticket.openId)?.lines.some((x) => x.key === l.key)
    if (partPaidLock()) return true
    if (saved && !can(db, user, 'pos.voidSaved')) {
      toast('This item was saved on the ticket — a manager must remove it')
      return true
    }
    return false
  }
  const removeLine = (key) => {
    const l = ticket.lines.find((x) => x.key === key)
    if (l) audit('void_item', `${l.name} x${l.qty}`, l.price * l.qty)
    setTicket((t) =>
      withLog({ ...t, lines: t.lines.filter((x) => x.key !== key) }, user, {
        type: 'remove',
        key,
        name: l?.name,
        qty: l?.qty,
      }),
    )
  }
  // a discount with no value in Back Office carries the value the cashier typed (ticket.discountVals)
  const discName = (d, vals) => (isVariableDisc(d) ? `${d.name} (${discLabel(d, vals, m)})` : d?.name)
  const toggleTicketDiscount = (id, val) =>
    setTicket((t) => {
      const d = db.discounts.find((x) => x.id === id)
      const on = t.discountIds.includes(id)
      const vals = { ...(t.discountVals || {}) }
      if (on) delete vals[id]
      else if (val !== undefined) vals[id] = val
      return withLog(
        { ...t, discountIds: on ? t.discountIds.filter((x) => x !== id) : [...t.discountIds, id], discountVals: vals },
        user,
        { type: 'discount', name: discName(d, on ? t.discountVals : vals), on: !on },
      )
    })
  const setTicketDiscVal = (id, val) =>
    setTicket((t) => {
      const vals = { ...(t.discountVals || {}), [id]: val }
      return withLog({ ...t, discountVals: vals }, user, {
        type: 'discount',
        name: discName(
          db.discounts.find((x) => x.id === id),
          vals,
        ),
        on: true,
      })
    })

  // Barcode scanner (keyboard wedge)
  const buf = useRef({ s: '', t: 0 })
  useEffect(() => {
    const onKey = (e) => {
      if (paying || modal) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      // when the key was pressed, not when this till got round to it: a busy moment (saving the last sale) must not cut a scan in two
      const now = e.timeStamp || Date.now()
      if (now - buf.current.t > 80) buf.current.s = ''
      buf.current.t = now
      if (e.key === 'Enter') {
        const code = buf.current.s
        buf.current.s = ''
        // the Enter that ends a scan must not also press what has the focus (the tile just tapped would be added again, a
        // ticket line would open). This listener runs first (capture), so it can stop the Enter before anything else sees it.
        if (code.length >= 3) {
          e.preventDefault()
          e.stopPropagation()
          // eslint-disable-next-line react-hooks/immutability -- scan is declared below and exists by the time a key is pressed
          scan(code)
        }
      } else if (e.key.length === 1) buf.current.s += e.key
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
  const scan = (code) => {
    const c = code.trim()
    // weight-embedded barcode: 2 + 5-digit PLU + 5-digit weight(g) + check
    const hit = findCode(shopItems, c)
    if (hit?.unit) {
      tapItem(hit.item, hit.unit)
      return true
    }
    let it = hit?.item
    if (!it && /^2\d{12}$/.test(c)) {
      const plu = c.slice(1, 6)
      const w = Number(c.slice(7, 12)) / 1000
      it = shopItems.find((i) => i.barcode && i.barcode.startsWith('2' + plu))
      if (it && w > 0) {
        addLine(it, w)
        toast(`Added ${it.name} ${w}kg`)
        return true
      }
    }
    if (it) {
      tapItem(it)
      return true
    }
    // member card or phone number → put the customer on the ticket
    const dg = c.replace(/\D/g, '')
    const cust = db.customers.find(
      (x) =>
        (x.code && x.code === c) ||
        (dg.length >= 9 && (x.phone || '').replace(/\D/g, '').replace(/^6?0/, '') === dg.replace(/^6?0/, '')),
    )
    if (cust) {
      setTicket((t) =>
        withLog({ ...t, customerId: cust.id, pointsRedeemedPts: 0, custBy: user.id }, user, {
          type: 'customer',
          name: cust.name,
        }),
      )
      if (cust.priceLevelId) applyLevel(cust.priceLevelId)
      toast('Customer: ' + cust.name)
      return true
    }
    toast('Item not found: ' + c)
    return false
  }
  const onSearchKey = (e) => {
    if (e.key === 'Enter' && q.trim()) {
      if (items.length === 1) {
        tapItem(items[0])
        setQ('')
      } else if (scan(q)) setQ('')
    }
  }

  // Open tickets
  // the saved-ticket record for what is on the screen (what SAVE keeps); payments already taken are never dropped
  const ticketRec = (name, comment = ticket.comment || '') => {
    // two parked tickets never share a name: "COUNTER 1" taken → "COUNTER 1 (2)"
    const nm = uniqueName(
      clip(
        name || 'Ticket ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
        TICKET_NAME_MAX,
      ),
      db.openTickets.filter((t) => t.id !== ticket.openId && (t.storeId || storeId) === storeId).map((t) => t.name),
    )
    const started = ticket.log?.find((e) => e.type === 'create')
    const payments = unionPayments(db.openTickets.find((t) => t.id === ticket.openId)?.payments, ticket.payments)
    return {
      storeId,
      id: ticket.openId || uid('ot_'),
      name: nm,
      comment,
      lines: ticket.lines,
      discountIds: ticket.discountIds,
      discountVals: ticket.discountVals || {},
      customerId: ticket.customerId,
      pointsRedeemedPts: 0,
      createdAt: started?.at || Date.now(),
      employeeId: started?.by || user.id,
      priceLevelId: ticket.priceLevelId || null,
      ageOk: !!ticket.ageOk,
      payments,
      log: withLog(ticket, user, { type: 'save', name: nm }).log,
      updatedAt: Date.now(),
      updatedBy: user.id,
    }
  }
  // money already paid on a saved ticket: its total can never go below that
  const paidNow = () =>
    paidOf({ payments: unionPayments(db.openTickets.find((t) => t.id === ticket.openId)?.payments, ticket.payments) })
  const belowPaid = () => {
    const paid = paidNow()
    if (paid > 0 && calc.total < paid - 0.0001) {
      toast(`The ticket total ${m(calc.total)} is below the ${m(paid)} already paid on it`)
      return true
    }
    return false
  }
  const isOwner = roleOf(db, user).fixed
  // a part-paid ticket cannot be cleared, deleted or have items removed by anyone but the owner
  const partPaidLock = () => {
    const paid = paidNow()
    if (paid > 0 && !isOwner) {
      toast(`${m(paid)} is already paid on this ticket — only the owner can take items off, clear or delete it`)
      return true
    }
    return false
  }
  const saveTicket = (name, comment = ticket.comment || '') => {
    if (belowPaid()) return
    const rec = ticketRec(name, comment)
    setDb((d) => {
      const old = d.openTickets.find((t) => t.id === rec.id)
      if (old) archiveTicket(d, old, 'replaced', { by: user.id, storeId })
      d.openTickets = d.openTickets.filter((t) => t.id !== rec.id)
      d.openTickets.push(rec)
      archiveTicket(d, rec, 'save', { by: user.id, storeId })
      return d
    })
    setTicket(emptyTicket())
    setModal(null)
    toast('Ticket saved')
  }
  const openTicket = async (t) => {
    if (ticket.lines.length && !ticket.openId) {
      if (!(await askConfirm('Current ticket will be cleared. Continue?'))) return
    }
    setTicket(
      withLog(
        {
          ...emptyTicket(),
          lines: t.lines,
          discountIds: t.discountIds || [],
          discountVals: t.discountVals || {},
          customerId: t.customerId,
          custBy: user.id,
          name: t.name,
          comment: t.comment || '',
          openId: t.id,
          payments: t.payments || [],
          priceLevelId: t.priceLevelId || null,
          ageOk: !!t.ageOk,
          log: t.log || [],
        },
        user,
        { type: 'open', name: t.name },
      ),
    )
    setModal(null)
  }

  useEffect(() => {
    setPaymentOpen(paying)
    return () => setPaymentOpen(false)
  }, [paying])
  const startCharge = async () => {
    if (!ticket.lines.length) return
    if (belowPaid()) return
    if (mustOpenShift(db, user, currentShift, training)) {
      toast('Open a shift before taking payments')
      goShift()
      return
    }
    let t = ticket
    // returns without a receipt: a reason always, and a manager's PIN above the limit
    const noRec = ticket.lines.filter((l) => l.qty < 0 && !l.returnOf)
    if (noRec.length && !ticket.returnReason) {
      const value = r2(noRec.reduce((a, l) => a + Math.abs(l.price * l.qty), 0))
      const reason = await askReason({
        title: 'Return without a receipt',
        why: `${noRec.length} item${noRec.length === 1 ? '' : 's'} worth ${m(value)} coming back. Why?`,
        options: ['Faulty / damaged', 'Expired', 'Wrong item bought', 'Changed mind'],
      })
      if (!reason) return
      const limit = Number(s.returnPinAbove ?? 50)
      let by = user
      if (value > limit && !isManagerUser(db, user)) {
        by = await askManagerPin({
          db,
          title: 'Manager approval',
          why: `Returns without a receipt above ${m(limit)} need a manager.`,
        })
        if (!by) return
      }
      // above the money limit (with earlier returns this shift) only the owner approves
      const big = await bigMoneyOk(db, user, value, `A return without a receipt of ${m(value)}`, {
        storeId,
        owner: true,
        out: true,
      })
      if (!big) return
      if (big.id !== user.id) by = big
      // faulty or expired items are kept apart (Stock & valuation → Damaged), never back on the shelf
      const damaged = /faulty|damaged|expired|rosak|luput/i.test(reason)
      t = {
        ...t,
        returnReason: reason,
        returnApprovedBy: by.id,
        lines: t.lines.map((l) => (l.qty < 0 && !l.returnOf ? { ...l, damaged } : l)),
      }
    }
    // big manual discounts (more than the set % of the bill, more than the money limit, or 100 %)
    // need a manager; they are written in the Void log and the owner is told
    const plain = calcTicket(
      { ...calcIn, discountIds: [], lines: t.lines.map((l) => ({ ...l, discountIds: [] })) },
      db,
      { storeId },
    )
    const manual = r2(plain.total - calc.total)
    if (manual > 0.004 && !(t.discountOk >= manual - 0.004)) {
      const used = [
        ...(t.discountIds || []).map((id) => [id, t.discountVals]),
        ...t.lines.flatMap((l) => (l.discountIds || []).map((id) => [id, l.discountVals])),
      ]
      const free = used.some(([id, vals]) => {
        const d = db.discounts.find((x) => x.id === id)
        return d && d.type === 'percent' && Number(discValue(d, vals)) >= 100
      })
      const pct = plain.total > 0 ? Math.round((manual / plain.total) * 100) : 100
      const pctLim = Number(s.discountPinPct ?? 20)
      if (free || pct > pctLim || manual > bigLimit(db)) {
        let by = user
        if (!isManagerUser(db, user)) {
          by = await askManagerPin({
            db,
            title: 'Manager approval',
            why: `Discount of ${m(manual)} (${pct}% of ${m(plain.total)}). Discounts above ${pctLim}% or ${m(bigLimit(db))} need a manager.`,
          })
          if (!by) return
        }
        t = { ...t, discountOk: manual, discountBy: by.id, discountPct: pct }
      }
    }
    if (t !== ticket) setTicket(t)
    setPaying(true)
  }

  if (paying) {
    const paid = paidNow()
    const done = () => {
      setPaying(false)
      setPart(null)
      setTicket(emptyTicket())
      setMobileTicket(false)
    }
    if (part) {
      return (
        <Payment
          db={db}
          calc={{ ...calc, total: part }}
          ticket={ticket}
          customer={customer}
          training={training}
          part={{ balanceAfter: r2(calc.total - paid - part) }}
          onBack={() => {
            setPaying(false)
            setPart(null)
          }}
          onComplete={(p) =>
            completePartPayment({
              rec: ticketRec(ticket.name),
              payments: p.payments,
              rounding: p.rounding,
              change: p.change,
            })
          }
          onNewSale={done}
        />
      )
    }
    return (
      <Payment
        db={db}
        calc={calc}
        ticket={ticket}
        customer={customer}
        training={training}
        prior={paid}
        onBack={() => setPaying(false)}
        onComplete={(p) => {
          const receipt = completeSale({
            ticket: {
              ...ticket,
              payments: unionPayments(db.openTickets.find((t) => t.id === ticket.openId)?.payments, ticket.payments),
            },
            calc,
            ...p,
          })
          saveDraft(storeId, receipt.training ? null : { ...ticket, paidAs: receipt.id })
          return receipt
        }}
        onNewSale={done}
      />
    )
  }

  // Shelves (the front page)
  // Each shelf is a grid of cols × rows squares that always fills the screen.
  // Squares hold an item, a category (opens search on it) or a discount.
  const shelves = pagesFor(db, storeId)
  const shelf = shelves.find((p) => p.id === shelfId) || shelves[0] || null
  const { cols, rows } = shelf ? shelfSize(shelf) : { cols: 4, rows: 5 }
  const canLayout = can(db, user, 'pos.layout')
  const editShelf = (id, fn) =>
    setDb((d) => {
      const p = (d.salePages || []).find((x) => x.id === id)
      if (p) {
        if (!p.cols || !p.rows) Object.assign(p, shelfSize(p))
        fn(p, d)
        p.updatedAt = Date.now()
      }
      return d
    })
  const newShelf = (name) => {
    const id = uid('pg_')
    setDb((d) => {
      d.salePages = d.salePages || []
      d.salePages.push({
        id,
        name: name.trim().toUpperCase(),
        storeId: null,
        order: Math.max(0, ...d.salePages.map((x) => x.order || 0)) + 1,
        ...NEW_SHELF,
        tiles: {},
      })
      return d
    })
    setShelfId(id)
    setEditing(true)
    setSelSlot(null)
  }
  // fill every empty square at once instead of two taps per item
  const fillShelf = (how) => {
    if (!how || !shelf) return
    let picks = []
    if (how === 'best') {
      const since = rightNow() - 30 * 86400000,
        n = {}
      for (const r of db.receipts)
        if (r.date >= since && r.type === 'sale' && r.storeId === storeId)
          for (const l of r.lines) if (l.qty > 0 && l.itemId) n[l.itemId] = (n[l.itemId] || 0) + l.qty
      const byParent = (id) => db.items.find((x) => x.id === id)?.parentId || id
      const tot = {}
      for (const [id, q] of Object.entries(n)) tot[byParent(id)] = (tot[byParent(id)] || 0) + q
      picks = Object.entries(tot)
        .sort((a, b) => b[1] - a[1])
        .map(([id]) => ({ kind: 'item', id }))
        .filter((t) => db.items.some((x) => x.id === t.id && !x.parentId))
      if (!picks.length) {
        toast('No sales in the last 30 days yet — fill by category instead')
        return
      }
    } else if (how === 'cats') picks = db.categories.map((c) => ({ kind: 'category', id: c.id }))
    else if (how.startsWith('cat:')) {
      const cid = how.slice(4)
      picks = db.items
        .filter((x) => !x.parentId && x.categoryId === cid && x.available !== false)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((x) => ({ kind: 'item', id: x.id }))
    }
    const have = new Set(Object.values(shelf.tiles || {}).map((t) => t.kind + ':' + t.id))
    picks = picks.filter((t) => !have.has(t.kind + ':' + t.id))
    const free = Array.from({ length: cols * rows }, (_, i) => i).filter((i) => !shelf.tiles?.[i])
    const n = Math.min(free.length, picks.length)
    if (!n) {
      toast(
        free.length
          ? 'Those are all on the shelf already'
          : 'No empty squares — make the shelf bigger in Shelf settings',
      )
      return
    }
    editShelf(shelf.id, (p) => {
      p.tiles = { ...p.tiles }
      for (let k = 0; k < n; k++) p.tiles[free[k]] = picks[k]
    })
    toast(`${n} tile${n === 1 ? '' : 's'} added${picks.length > n ? ` (${picks.length - n} more did not fit)` : ''}`)
  }
  const doneEditing = () => {
    if (shelf && !shelf.name.trim())
      editShelf(shelf.id, (p) => {
        p.name = 'FAVOURITES'
      })
    setEditing(false)
    setSelSlot(null)
  }
  const resize = (dc, dr) => {
    const to = {
      cols: Math.min(MAX_COLS, Math.max(MIN_COLS, cols + dc)),
      rows: Math.min(MAX_ROWS, Math.max(MIN_ROWS, rows + dr)),
    }
    if (to.cols === cols && to.rows === rows) return
    const tiles = resizeTiles(shelf.tiles, { cols, rows }, to)
    if (!tiles) {
      toast('Not enough squares — remove some tiles first')
      return
    }
    editShelf(shelf.id, (p) => {
      p.cols = to.cols
      p.rows = to.rows
      p.tiles = tiles
    })
    setSelSlot(null)
  }
  const moveShelf = (dir) =>
    setDb((d) => {
      const list = pagesFor(d, storeId)
      const k = list.findIndex((x) => x.id === shelf.id),
        j = k + dir
      if (k >= 0 && j >= 0 && j < list.length) {
        const a = d.salePages.find((x) => x.id === list[k].id),
          b = d.salePages.find((x) => x.id === list[j].id)
        const o = a.order || 0
        a.order = b.order || 0
        b.order = o
        if (a.order === b.order) a.order += dir
      }
      return d
    })
  const slotTap = (i) => {
    const t = shelf.tiles?.[i]
    if (selSlot != null && selSlot !== i) {
      editShelf(shelf.id, (p) => {
        const a = p.tiles[selSlot],
          b = p.tiles[i]
        p.tiles = { ...p.tiles }
        if (b) p.tiles[selSlot] = b
        else delete p.tiles[selSlot]
        p.tiles[i] = a
      })
      setSelSlot(null)
      return
    }
    if (selSlot === i) {
      setSelSlot(null)
      return
    }
    if (t) setSelSlot(i)
    else setModal({ type: 'tilepick', slot: i })
  }
  const shelfTile = (t, i) => {
    if (t.kind === 'item') {
      const it = shopItems.find((x) => x.id === t.id)
      return it ? (
        itemTile(it, i, editing ? () => slotTap(i) : null)
      ) : (
        <button key={i} className="tile slot-empty" onClick={() => editing && slotTap(i)}>
          <span className="muted small">deleted item</span>
        </button>
      )
    }
    if (t.kind === 'category') {
      const c = db.categories.find((x) => x.id === t.id)
      if (!c)
        return editing ? (
          <button key={i} className="tile slot-empty" onClick={() => slotTap(i)}>
            <span className="muted small">deleted category</span>
          </button>
        ) : (
          <div key={i} className="tile slot-blank" />
        )
      return (
        <button
          key={i}
          className="tile"
          style={{ '--c': c.color || '#757575' }}
          onClick={() => (editing ? slotTap(i) : openSearch(c.id, false))}
        >
          <div className="swatch" style={{ background: c.color || '#757575' }}>
            <Layers size={30} />
          </div>
          <div className="meta">
            <div className="n">{c.name}</div>
            <div className="p">Category</div>
          </div>
        </button>
      )
    }
    const d = db.discounts.find((x) => x.id === t.id)
    if (!d)
      return editing ? (
        <button key={i} className="tile slot-empty" onClick={() => slotTap(i)}>
          <span className="muted small">deleted discount</span>
        </button>
      ) : (
        <div key={i} className="tile slot-blank" />
      )
    const on = ticket.discountIds.includes(d.id)
    return (
      <button
        key={i}
        className="tile"
        aria-pressed={on}
        onClick={() => (editing ? slotTap(i) : discountTap(d))}
        style={{ '--c': '#5d6b79', ...(on ? { outline: '3px solid var(--brand)' } : null) }}
      >
        <div className="swatch" style={{ background: '#5d6b79' }}>
          <Tag size={30} />
        </div>
        <div className="meta">
          <div className="n">{d.name}</div>
          <div className="p">
            {discLabel(d, on ? ticket.discountVals : null, m)}
            {on ? ' · applied' : ''}
          </div>
        </div>
      </button>
    )
  }
  const discountTap = (d, back = null) => {
    const on = ticket.discountIds.includes(d.id)
    if (!on && !ticket.lines.some((l) => l.qty > 0)) {
      toast('Add the items first, then the discount')
      return
    }
    // no value set in Back Office → the cashier types it now
    if (!on && isVariableDisc(d)) {
      setModal({ type: 'dval', d, back })
      return
    }
    toggleTicketDiscount(d.id)
  }
  const browseCats = [{ id: 'all', name: 'All items' }, ...db.categories, { id: 'discounts', name: 'Discounts' }]
  const lowCount = (it) => it.trackStock && it.stock <= lowLevel(it, storeId)
  // tiles are told apart by colour: the item's, its category's, or one picked from its name
  const tileColor = (it) =>
    it.color ||
    catMap[it.categoryId]?.color ||
    TILE_COLORS[[...String(it.name)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7) % TILE_COLORS.length]
  const priceText = (it) =>
    (it.hasVariants
      ? (() => {
          const ps = kidsOf(it.id)
            .map((v) => v.price)
            .filter((x) => x != null)
          return ps.length ? (Math.min(...ps) === Math.max(...ps) ? m(ps[0]) : 'from ' + m(Math.min(...ps))) : ''
        })()
      : it.price == null
        ? 'Variable'
        : m(it.price)) + (it.soldBy === 'weight' ? '/kg' : '')
  const itemTile = (it, key, onTap) => (
    <button
      key={key}
      className={'tile' + (promoOf(it) ? ' has-promo' : '')}
      style={{ '--c': tileColor(it) }}
      aria-label={`${it.name}, ${priceText(it)}`}
      onClick={onTap || (() => tapItem(it))}
    >
      <TileArt item={it} color={tileColor(it)} />
      {it.trackStock && !it.hasVariants && (
        <span className={'stockpill' + (it.stock <= 0 ? ' out' : lowCount(it) ? ' low' : '')}>
          {it.stock <= 0 ? 'OUT' : it.stock}
        </span>
      )}
      {isBundle(it) && <span className="stockpill">{bundleAvail(db, it, storeId) ?? '∞'} sets</span>}
      {it.hasVariants && <span className="stockpill">{kidsOf(it.id).length} options</span>}
      {promoOf(it) && (
        <span className="promopill">{promoOf(it).multi ? promoOf(it).label : 'PROMO ' + m(promoOf(it).price)}</span>
      )}
      {(it.units || []).some((u) => u.price != null && u.price !== '') && <span className="unitpill">PACKS</span>}
      <div className="meta">
        <div className="n">{it.name}</div>
        <div className="p">{priceText(it)}</div>
      </div>
    </button>
  )
  const itemRow = (it) => (
    <button key={it.id} className="irow" aria-label={`${it.name}, ${priceText(it)}`} onClick={() => tapItem(it)}>
      <span className="dot" style={{ width: 10, height: 10, background: tileColor(it) }} />
      <span className="grow">
        {it.name}
        {promoOf(it) && (
          <span className="badge" style={{ marginLeft: 6 }}>
            {promoOf(it).multi ? promoOf(it).label : 'PROMO ' + m(promoOf(it).price)}
          </span>
        )}
        {it.hasVariants && <span className="muted small"> · {kidsOf(it.id).length} options</span>}
      </span>
      {it.trackStock && !it.hasVariants && (
        <span className={'small ' + (lowCount(it) ? 'neg' : 'muted')}>{it.stock}</span>
      )}
      <b className="tnum">{priceText(it)}</b>
    </button>
  )

  return (
    <>
      {ownerWithoutShift(db, user, currentShift, training) && (
        <button type="button" className="noshift-bar" onClick={goShift}>
          No shift open — owner sales today are not in a shift's cash count. <u>Open a shift</u>
        </button>
      )}
      {training && (
        <div className="training-bar">
          <GraduationCap size={16} />
          TRAINING MODE — sales are not saved, stock doesn't change
        </div>
      )}
      <header className="topbar">
        <button className="iconbtn" onClick={openDrawer} aria-label="Menu">
          <Menu size={24} />
        </button>
        {searching ? (
          <>
            <input
              autoFocus={searching === 'type'}
              className="search"
              aria-label="Search items"
              placeholder="Search name, SKU or scan barcode…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onSearchKey}
              onFocus={() => setSearching('type')}
            />
            <ScanButton
              className="iconbtn"
              title="Scan a barcode with the camera"
              onCode={(c) => {
                if (!scan(c)) setQ(c)
              }}
            />
            <button className="iconbtn" aria-label="Close search" title="Back to the shelves" onClick={closeSearch}>
              <X size={22} />
            </button>
          </>
        ) : null}
        <h1 className={searching ? 'sr-only' : 'title'}>Sales</h1>
        <div className="hide-sm" style={{ width: 380 - 120 }} />
      </header>
      <main className="pos">
        <div className="pos-left">
          {searching ? (
            <>
              {!q && (
                <div className="cattabs-row">
                  <div className={'cattabs' + (allCats ? ' all' : '')} ref={catBox} id="till-cats">
                    {browseCats.map((c) => (
                      <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => setCat(c.id)}>
                        {c.name}
                      </button>
                    ))}
                  </div>
                  {(catsCut || allCats) && (
                    <button
                      className="cat-more"
                      aria-expanded={allCats}
                      aria-controls="till-cats"
                      onClick={() => setAllCats(!allCats)}
                    >
                      {allCats ? 'FEWER' : 'MORE'}
                    </button>
                  )}
                </div>
              )}
              <div className={'pos-grid' + (itemLayout === 'list' && (q || cat !== 'discounts') ? ' as-list' : '')}>
                {cat === 'discounts' && !q ? (
                  !discounts.length ? (
                    <div className="empty" style={{ gridColumn: '1/-1' }}>
                      <Tag size={36} />
                      No discounts yet{can(db, user, 'bo.items') ? ' — add them in Back Office → Discounts' : ''}
                    </div>
                  ) : (
                    discounts.map((d) => {
                      const on = ticket.discountIds.includes(d.id)
                      return (
                        <button
                          key={d.id}
                          className="tile"
                          aria-pressed={on}
                          onClick={() => discountTap(d)}
                          style={on ? { outline: '3px solid var(--brand)' } : null}
                        >
                          <div className="swatch" style={{ background: '#5d6b79' }}>
                            <Tag size={34} />
                          </div>
                          <div className="meta">
                            <div className="n">{d.name}</div>
                            <div className="p">
                              {discLabel(d, on ? ticket.discountVals : null, m)}
                              {on ? ' · applied' : ''}
                            </div>
                          </div>
                        </button>
                      )
                    })
                  )
                ) : items.length ? (
                  [...shownItems.map((it) => (itemLayout === 'list' ? itemRow(it) : itemTile(it, it.id))), moreItems]
                ) : (
                  <div className="empty" style={{ gridColumn: '1/-1' }}>
                    <Search size={36} />
                    {!db.items.length
                      ? `No items yet${can(db, user, 'bo.items') ? ' — add them in Back Office → Item list' : ''}`
                      : q
                        ? `No items match "${q}"`
                        : 'No items in this category'}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="shelfbar">
                <div className="shelfpick">
                  <button
                    className="shelfname"
                    aria-haspopup="menu"
                    aria-expanded={shelfMenu}
                    aria-label={shelf ? 'Shelf: ' + shelf.name : 'Shelves'}
                    disabled={!shelves.length && !canLayout}
                    onClick={() => setShelfMenu(!shelfMenu)}
                  >
                    <span className="nm">{shelf ? shelf.name : 'Shelves'}</span>
                    <ChevronDown size={18} />
                  </button>
                  {shelfMenu && (
                    <>
                      <div className="shelfmenu-back" onClick={() => setShelfMenu(false)} />
                      <div className="shelfmenu card" role="menu">
                        {shelves.map((p) => (
                          <button
                            key={p.id}
                            role="menuitem"
                            className={p.id === shelf?.id ? 'on' : ''}
                            onClick={() => {
                              setShelfId(p.id)
                              setShelfMenu(false)
                              setEditing(false)
                              setSelSlot(null)
                            }}
                          >
                            <span className="grow">{p.name}</span>
                            {p.storeId && <span className="muted small">this shop only</span>}
                          </button>
                        ))}
                        {canLayout && (
                          <button
                            role="menuitem"
                            className="add"
                            onClick={() => {
                              setShelfMenu(false)
                              setModal({ type: 'newpage' })
                            }}
                          >
                            <Plus size={16} /> New shelf
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
                {canLayout && shelf && !editing && (
                  <button
                    className="iconbtn"
                    aria-label="Edit shelf"
                    title="Edit shelf"
                    onClick={() => {
                      setEditing(true)
                      setSelSlot(null)
                    }}
                  >
                    <Pencil size={18} />
                  </button>
                )}
                <span className="sep" />
                <button
                  className="iconbtn"
                  onClick={() => setModal({ type: 'scan' })}
                  aria-label="Scan"
                  title="Scan a barcode with the camera"
                >
                  <ScanBarcode size={22} />
                </button>
                <button
                  className="iconbtn search-btn"
                  onClick={() => openSearch('all', true)}
                  aria-label="Search"
                  title="Find any item, category or discount"
                >
                  <Search size={22} />
                </button>
              </div>
              {shelf && editing && (
                <div className="page-edit">
                  <button className="btn sm" onClick={() => setModal({ type: 'shelfset' })}>
                    <Settings2 size={14} />
                    Shelf settings
                  </button>
                  <select
                    className="input sm"
                    aria-label="Fill empty squares"
                    value=""
                    onChange={(e) => {
                      fillShelf(e.target.value)
                      e.target.value = ''
                    }}
                  >
                    <option value="">Fill empty squares…</option>
                    <option value="best">Best sellers (last 30 days)</option>
                    {db.categories.map((c) => (
                      <option key={c.id} value={'cat:' + c.id}>
                        Category: {c.name}
                      </option>
                    ))}
                    <option value="cats">One tile per category</option>
                  </select>
                  {selSlot != null && (
                    <button
                      className="btn sm"
                      onClick={() => {
                        editShelf(shelf.id, (p) => {
                          p.tiles = { ...p.tiles }
                          delete p.tiles[selSlot]
                        })
                        setSelSlot(null)
                      }}
                    >
                      <X size={14} />
                      Remove tile
                    </button>
                  )}
                  <span className="grow" />
                  <button className="btn sm primary" onClick={doneEditing}>
                    <Check size={14} />
                    Done
                  </button>
                  <span className="small muted hint">
                    {selSlot != null
                      ? 'Tap another square to move the tile there'
                      : 'Tap + to add · tap a tile, then another square, to move it'}
                  </span>
                </div>
              )}
              <div className="shelf-area">
                {shelf && (editing || Object.keys(shelf.tiles || {}).length) ? (
                  narrow && !editing && cols > 3 ? (
                    // phone: the shelf's tiles in order, 3 to a row, scrolling
                    <div className="shelf shelf-compact">
                      {Object.keys(shelf.tiles || {})
                        .map(Number)
                        .sort((a, b) => a - b)
                        .map((i) => shelfTile(shelf.tiles[i], i))}
                    </div>
                  ) : (
                    <div
                      className={'shelf' + (editing ? ' editing' : '')}
                      style={{
                        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                        gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
                      }}
                    >
                      {Array.from({ length: cols * rows }, (_, i) => {
                        const t = shelf.tiles?.[i]
                        const el = t ? (
                          shelfTile(t, i)
                        ) : editing ? (
                          <button
                            key={i}
                            className="tile slot-empty"
                            aria-label="Empty square"
                            onClick={() => slotTap(i)}
                          >
                            <Plus size={22} />
                          </button>
                        ) : (
                          <div key={i} className="tile slot-blank" />
                        )
                        return editing && selSlot === i ? (
                          <div key={i} className="slot-sel">
                            {el}
                          </div>
                        ) : (
                          el
                        )
                      })}
                    </div>
                  )
                ) : (
                  <div className="shelf-empty">
                    {shelf ? (
                      <p>
                        {canLayout ? 'Put your most sold items on this shelf for fast access.' : 'This shelf is empty.'}
                      </p>
                    ) : (
                      <p>{canLayout ? 'Add a shelf with your most sold items for fast access.' : 'No shelves yet.'}</p>
                    )}
                    {canLayout ? (
                      shelf ? (
                        <button
                          className="btn primary big"
                          onClick={() => {
                            setEditing(true)
                            setSelSlot(null)
                          }}
                        >
                          EDIT SHELF
                        </button>
                      ) : (
                        <button className="btn primary big" onClick={() => setModal({ type: 'newpage' })}>
                          ADD A SHELF
                        </button>
                      )
                    ) : null}
                    {!db.items.length ? (
                      <p className="small">
                        <b>No items yet.</b> Add them in Menu → Item list.
                      </p>
                    ) : (
                      <p className="small muted">Use search to find any item, or scan a barcode.</p>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        <aside className={'ticket' + (mobileTicket ? ' open' : '')}>
          <div className="ticket-head">
            <button
              className="iconbtn show-sm"
              aria-label="Back to items"
              title="Back to items"
              onClick={() => setMobileTicket(false)}
            >
              <ChevronLeft size={24} />
            </button>
            <div className="t">
              {ticket.name || 'Ticket'}{' '}
              {(() => {
                const u = (l) => (Number.isInteger(l.qty) ? Math.abs(l.qty) : 1)
                const now = calc.lines.filter((l) => l.qty > 0).reduce((x, l) => x + u(l), 0),
                  back = calc.lines.filter((l) => l.qty < 0).reduce((x, l) => x + u(l), 0)
                return now || back ? (
                  <span
                    className="badge"
                    title={back ? `${now} new, ${back} coming back` : `${now} item${now === 1 ? '' : 's'}`}
                  >
                    {back ? `${now} · ${back} back` : now}
                  </span>
                ) : null
              })()}
              {ticket.comment && (
                <div className="small muted" style={{ fontWeight: 400 }}>
                  <MessageSquare size={11} /> {ticket.comment}
                </div>
              )}
            </div>
            <button
              className="iconbtn"
              title="Customer"
              aria-label={customer ? 'Customer: ' + customer.name : 'Add customer'}
              onClick={() => setModal({ type: 'customer' })}
            >
              {customer ? <UserCheck size={22} color="var(--brand)" /> : <UserPlus size={22} />}
            </button>
            <div style={{ position: 'relative' }}>
              <button className="iconbtn" aria-label="Ticket menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
                <MoreVertical size={22} />
              </button>
              {menu && (
                <div
                  className="card"
                  style={{ position: 'absolute', right: 0, top: 42, width: 220, zIndex: 10, padding: '6px 0' }}
                  onMouseLeave={() => setMenu(false)}
                >
                  {[
                    [
                      'Pay part of ticket',
                      () => {
                        if (mustOpenShift(db, user, currentShift, training)) {
                          toast('Open a shift before taking payments')
                          goShift()
                          return
                        }
                        if (!ticket.openId) {
                          toast('Save the ticket first (SAVE), then pay part of it')
                          return
                        }
                        setModal({ type: 'part' })
                      },
                      !ticket.openId ||
                        !calc.lines.length ||
                        calc.total <= 0 ||
                        calc.lines.some((l) => l.qty < 0) ||
                        training,
                    ],
                    [
                      'Clear ticket',
                      async () => {
                        if (partPaidLock()) return
                        if (
                          ticket.lines.length &&
                          !(await askConfirm(
                            `Clear the ticket? ${ticket.lines.length} item${ticket.lines.length > 1 ? 's' : ''}${customer ? ' and the customer' : ''} will be removed.`,
                            { ok: 'Clear ticket' },
                          ))
                        )
                          return
                        if (ticket.lines.length)
                          audit(
                            'clear_ticket',
                            `${ticket.lines.length} item${ticket.lines.length === 1 ? '' : 's'} cleared`,
                            r2(ticket.lines.filter((l) => l.qty > 0).reduce((a, l) => a + l.price * l.qty, 0)),
                          )
                        if (ticket.lines.length)
                          setDb((d) => {
                            archiveTicket(d, { ...ticket, storeId }, 'clear', { by: user.id, storeId })
                            return d
                          })
                        setTicket(emptyTicket())
                      },
                      !ticket.lines.length && !ticket.openId,
                    ],
                    [
                      'Open cash drawer (no sale)',
                      async () => {
                        const why = await askReason({
                          title: 'Open the drawer without a sale',
                          why: 'This is logged and the owner is told.',
                          options: ['Give change', 'Count / check cash', 'Wrong payment fixed'],
                        })
                        if (!why) return
                        if (!training) kickDrawer()
                        toast(training ? 'Training: drawer not opened' : 'Drawer opened')
                        audit('no_sale', 'Drawer opened without a sale: ' + why)
                        notify(
                          db,
                          'noSale',
                          `🔓 Drawer opened without a sale at ${db.stores.find((x) => x.id === storeId)?.name} by ${user.name} (${why})`,
                        )
                      },
                      !can(db, user, 'pos.noSale'),
                    ],
                    ['Ticket history', () => setModal({ type: 'history' }), !ticket.log?.length],
                    [
                      showAdder ? 'Hide who added each item' : 'Show who added each item',
                      () => setShowAdder(!showAdder),
                      !ticket.lines.length,
                    ],
                    ['Ticket discounts', () => setModal({ type: 'tdisc' }), false],
                    ...(levels.length
                      ? [
                          [
                            'Price level' + (level ? ': ' + level.name : ''),
                            () => setModal({ type: 'level' }),
                            !can(db, user, 'pos.priceLevels'),
                          ],
                        ]
                      : []),
                    [
                      returnMode ? 'Cancel return' : 'Return an item (no receipt)',
                      () => setReturnMode(!returnMode),
                      !can(db, user, 'pos.refunds'),
                    ],
                    ['Edit ticket (name, comment)', () => setModal({ type: 'edit' }), !ticket.lines.length],
                    ['Print bill', () => printBill(db, { ticket, calc, storeId, user }), !ticket.lines.length],
                    [
                      'Delete open ticket',
                      () => {
                        if (partPaidLock()) return
                        const paidKept = paidNow()
                        setDb((d) => {
                          const saved = d.openTickets.find((t) => t.id === ticket.openId),
                            shown = { ...ticket, storeId }
                          archiveTicket(d, saved || shown, 'delete', { by: user.id, storeId })
                          if (saved && JSON.stringify(saved.lines) !== JSON.stringify(ticket.lines))
                            archiveTicket(d, shown, 'delete', { by: user.id, storeId })
                          d.openTickets = d.openTickets.filter((t) => t.id !== ticket.openId)
                          logAudit(d, {
                            type: 'delete_ticket',
                            storeId,
                            employeeId: user.id,
                            detail:
                              `${ticket.name}: ${ticket.lines.length} item${ticket.lines.length === 1 ? '' : 's'}` +
                              (paidKept > 0 ? ` — ${m(paidKept)} already paid on it (pay it back with Pay out)` : ''),
                            amount: calc.total,
                            ticket: ticket.name,
                          })
                          return d
                        })
                        setTicket(emptyTicket())
                        toast('Open ticket deleted')
                      },
                      !ticket.openId,
                    ],
                    ['Close ticket view', () => setMobileTicket(false), false, 'show-sm'],
                  ].map(([l, fn, dis, cls]) => (
                    <button
                      key={l}
                      disabled={dis}
                      className={'btn ghost block ' + (cls || '')}
                      style={{
                        justifyContent: 'flex-start',
                        textAlign: 'left',
                        color: dis ? 'var(--muted)' : 'var(--text)',
                        borderRadius: 0,
                      }}
                      onClick={() => {
                        setMenu(false)
                        fn()
                      }}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {s.openTicketsEnabled && (
            <div className="ticket-actions">
              <button onClick={() => setModal({ type: 'open' })}>
                OPEN TICKETS {myTickets.length > 0 && <span className="badge">{myTickets.length}</span>}
              </button>
              {ticket.lines.length > 0 && (
                <button onClick={() => (ticket.openId ? saveTicket(ticket.name) : setModal({ type: 'save' }))}>
                  SAVE
                </button>
              )}
            </div>
          )}
          {returnMode && (
            <div className="ticket-cust" style={{ background: 'var(--danger-bg)' }}>
              <Undo2 size={18} color="var(--danger)" />
              <div style={{ flex: 1 }}>
                <b>Return mode</b>
                <div className="small muted">Scan or tap the item the customer is bringing back</div>
              </div>
              <button className="iconbtn" aria-label="Cancel return mode" onClick={() => setReturnMode(false)}>
                <X size={16} />
              </button>
            </div>
          )}
          {level && (
            <div className="ticket-cust">
              <Tag size={18} color="var(--brand-700)" />
              <div style={{ flex: 1 }}>
                <b>{level.name} prices</b>
              </div>
              {can(db, user, 'pos.priceLevels') && (
                <button className="iconbtn" aria-label="Back to normal prices" onClick={() => applyLevel(null)}>
                  <X size={16} />
                </button>
              )}
            </div>
          )}
          {customer && (
            <div className="ticket-cust">
              <UserCheck size={18} color="var(--brand-700)" />
              <div style={{ flex: 1 }}>
                <b>{customer.name}</b>
                <div className="small muted">
                  {customer.points} pts
                  {ticket.pointsRedeemedPts
                    ? ` · redeeming ${Math.min(ticket.pointsRedeemedPts, Math.ceil((calc.pointsUsed || 0) / (Number(s.pointValue) || 0.01) - 1e-9))}`
                    : ''}
                </div>
              </div>
              <button
                className="iconbtn"
                aria-label="Remove customer"
                onClick={() => {
                  const hadLevel = customer?.priceLevelId && customer.priceLevelId === ticket.priceLevelId
                  setTicket((t) =>
                    withLog({ ...t, customerId: null, pointsRedeemedPts: 0 }, user, {
                      type: 'customer_removed',
                      name: customer?.name,
                    }),
                  )
                  if (hadLevel) applyLevel(null)
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
          <div className="ticket-lines">
            {calc.lines.length === 0 ? (
              <div className="empty">
                <ShoppingCart size={40} />
                Tap items or scan a barcode to add them
              </div>
            ) : (
              // eslint-disable-next-line react-hooks/refs -- a line being dragged follows the finger without the slide-back animation
              calc.lines.map((l) => (
                <div key={l.key} className="tline-wrap">
                  <button
                    className="tline-del"
                    tabIndex={-1}
                    onClick={() => {
                      setSwipe(null)
                      if (!blockVoid(l)) removeLine(l.key)
                    }}
                  >
                    <Trash2 size={18} />
                    Remove
                  </button>
                  <div
                    className={'tline' + (l.qty < 0 ? ' ret' : '')}
                    style={{
                      transform: `translateX(${swipe?.key === l.key ? swipe.dx : 0}px)`,
                      transition: drag.current?.key === l.key ? 'none' : 'transform .15s',
                    }}
                    onPointerDown={(e) => {
                      drag.current = {
                        key: l.key,
                        x: e.clientX,
                        y: e.clientY,
                        moved: false,
                        base: swipe?.key === l.key ? swipe.dx : 0,
                      }
                    }}
                    onPointerMove={(e) => {
                      const d = drag.current
                      if (!d || d.key !== l.key) return
                      const dx = e.clientX - d.x
                      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - d.y)) {
                        d.moved = true
                        setSwipe({ key: l.key, dx: Math.min(0, Math.max(-110, d.base + dx)) })
                      }
                    }}
                    onPointerUp={() => {
                      const d = drag.current
                      drag.current = null
                      if (d?.moved) {
                        dragged.current = true
                        setSwipe((sw) => (sw && sw.key === l.key && sw.dx < -45 ? { key: l.key, dx: -100 } : null))
                      }
                    }}
                    onPointerCancel={() => {
                      drag.current = null
                      setSwipe(null)
                    }}
                    {...rowButton(() => {
                      if (dragged.current) {
                        dragged.current = false
                        return
                      }
                      if (swipe) {
                        setSwipe(null)
                        return
                      }
                      setModal({ type: 'line', key: l.key })
                    })}
                  >
                    <div className="nm">
                      {l.qty < 0 && (
                        <span className="badge red" style={{ marginRight: 4 }}>
                          RETURN
                        </span>
                      )}
                      <b>{l.name}</b> <span className="x">x {Math.abs(l.qty)}</span>
                      {l.levelName && <div className="x">{l.levelName} price</div>}
                      {showAdder && addedNote(db, l) && <div className="added-by">Added by {addedNote(db, l)}</div>}
                      {l.comment && <div className="x">{l.comment}</div>}
                      {l.promoDiscount > 0 && (
                        <div className="dsc">
                          <Tag size={11} aria-hidden="true" /> {l.promo?.name} -{m(l.promoDiscount)}
                        </div>
                      )}
                      {l.lineDiscount - (l.promoDiscount || 0) > 0.004 && (
                        <div className="dsc">Discount -{m(l.lineDiscount - (l.promoDiscount || 0))}</div>
                      )}
                    </div>
                    <div className="tnum">{m(l.gross)}</div>
                  </div>
                </div>
              ))
            )}
            {calc.lines.length > 0 && (
              <div style={{ padding: '8px 0' }}>
                {ticket.discountIds.map((id) => {
                  const d = db.discounts.find((x) => x.id === id)
                  const vary = isVariableDisc(d)
                  return (
                    d && (
                      <div className="tsum" key={id}>
                        <span style={{ color: 'var(--brand-700)' }}>
                          <Percent size={12} /> {d.name}
                          {vary && (
                            <>
                              {' '}
                              <button
                                className="btn sm ghost"
                                title="Change the value"
                                onClick={() => setModal({ type: 'dval', d })}
                              >
                                {discLabel(d, ticket.discountVals, m)}
                              </button>
                            </>
                          )}
                        </span>
                        <button className="btn sm ghost" onClick={() => toggleTicketDiscount(id)}>
                          remove
                        </button>
                      </div>
                    )
                  )
                })}
                {calc.discountTotal > 0 && (
                  <div className="tsum">
                    <span>Discounts</span>
                    <span className="tnum">-{m(calc.discountTotal)}</span>
                  </div>
                )}
                {calc.taxBreak.map((t) => (
                  <div className="tsum" key={t.id}>
                    <span>
                      {t.name}
                      {t.inclusive ? ' (included)' : ''}
                    </span>
                    <span className="tnum">{m(t.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="tsum total">
            <span>{calc.total < 0 ? 'To give back' : 'Total'}</span>
            <span className="tnum">{m(Math.abs(calc.total))}</span>
          </div>
          {paidNow() > 0 && (
            <>
              <div className="tsum">
                <span>Paid already</span>
                <span className="tnum">-{m(paidNow())}</span>
              </div>
              <div className="tsum total">
                <span>Balance</span>
                <span className="tnum">{m(r2(calc.total - paidNow()))}</span>
              </div>
            </>
          )}
          <button className="charge" disabled={!calc.lines.length} onClick={startCharge}>
            {calc.total < 0 ? 'REFUND DIFFERENCE' : 'CHARGE'}
            <small>{m(Math.abs(paidNow() > 0 ? r2(calc.total - paidNow()) : calc.total))}</small>
          </button>
        </aside>
      </main>
      <button
        className="btn primary mobile-ticket-btn"
        style={{ padding: 16, display: mobileTicket ? 'none' : undefined }}
        onClick={() => setMobileTicket(true)}
      >
        <ShoppingCart size={20} /> Ticket ({r2(calc.qty)}) · {m(calc.total)}
      </button>

      {modal?.type === 'unit' && (
        <Modal title={modal.item.name} onClose={() => setModal(null)}>
          <div className="var-grid">
            {sellUnits(modal.item).map((u) => (
              <button
                key={u.id}
                className="var-btn"
                onClick={() => {
                  setModal(null)
                  if (u.id === 'base') {
                    if (modal.item.price == null) setModal({ type: 'price', item: modal.item })
                    else addLine(modal.item)
                  } else addLine(modal.item, 1, Number(u.price), u)
                }}
              >
                <b>
                  {u.name}
                  {u.qty !== 1 ? ` = ${u.qty} ${modal.item.unitName || 'PCS'}` : ''}
                </b>
                <span>{u.price == null || u.price === '' ? 'Variable' : m(Number(u.price))}</span>
                {u.qty > 1 && modal.item.price ? (
                  <span className="small muted">
                    {m(Number(u.price) / u.qty)} each · save{' '}
                    {Math.max(0, Math.round((1 - Number(u.price) / (modal.item.price * u.qty)) * 100))}%
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal?.type === 'variant' && (
        <Modal title={modal.item.name} onClose={() => setModal(null)}>
          <div className="var-grid">
            {kidsOf(modal.item.id).map((v) => (
              <button
                key={v.id}
                className="var-btn"
                onClick={() => {
                  setModal(null)
                  tapItem(v)
                }}
              >
                <b>{v.variantName}</b>
                <span>{v.price == null ? 'Variable' : m(v.price)}</span>
                {v.trackStock && (
                  <span className={'small ' + (v.stock <= 0 ? 'neg' : 'muted')}>{v.stock} in stock</span>
                )}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {modal?.type === 'price' && (
        <PriceModal
          item={modal.item}
          s={s}
          onClose={() => setModal(null)}
          onOk={(p) => {
            addLine(modal.item, 1, p)
            setModal(null)
          }}
        />
      )}
      {modal?.type === 'weight' && (
        <WeightModal
          item={modal.item}
          s={s}
          onClose={() => setModal(null)}
          onOk={(w) => {
            addLine(modal.item, w)
            setModal(null)
          }}
        />
      )}
      {modal?.type === 'scan' && (
        <ScanModal
          onClose={() => setModal(null)}
          onScan={(c) => {
            if (scan(c)) setModal(null)
          }}
        />
      )}
      {modal?.type === 'line' &&
        (() => {
          const l = ticket.lines.find((x) => x.key === modal.key)
          return (
            l && (
              <LineModal
                line={l}
                db={db}
                user={user}
                onClose={() => setModal(null)}
                onSave={(p) => {
                  if (Math.abs(p.qty) < Math.abs(l.qty))
                    audit('void_qty', `${l.name}: ${l.qty} → ${p.qty}`, (Math.abs(l.qty) - Math.abs(p.qty)) * l.price)
                  if (p.price !== l.price)
                    audit('price_override', `${l.name}: ${m(l.price)} → ${m(p.price)}`, (l.price - p.price) * p.qty)
                  const ev = []
                  if (p.qty !== l.qty) ev.push({ type: 'qty', key: l.key, name: l.name, from: l.qty, to: p.qty })
                  if (p.price !== l.price)
                    ev.push({ type: 'price', key: l.key, name: l.name, from: l.price, to: p.price })
                  for (const id of p.discountIds)
                    if (
                      !(l.discountIds || []).includes(id) ||
                      (p.discountVals?.[id] ?? null) !== (l.discountVals?.[id] ?? null)
                    )
                      ev.push({
                        type: 'line_discount',
                        key: l.key,
                        name: l.name,
                        discount: discName(
                          db.discounts.find((d) => d.id === id),
                          p.discountVals,
                        ),
                        on: true,
                      })
                  for (const id of l.discountIds || [])
                    if (!p.discountIds.includes(id))
                      ev.push({
                        type: 'line_discount',
                        key: l.key,
                        name: l.name,
                        discount: discName(
                          db.discounts.find((d) => d.id === id),
                          l.discountVals,
                        ),
                        on: false,
                      })
                  if ((p.comment || '') !== (l.comment || ''))
                    ev.push({ type: 'comment', key: l.key, name: l.name, text: p.comment })
                  updateLine(
                    l.key,
                    {
                      ...p,
                      noPromo: p.price !== l.price ? true : l.noPromo,
                      manualPrice: p.price !== l.price ? true : l.manualPrice,
                    },
                    ev,
                  )
                  setModal(null)
                }}
                onRemove={() => {
                  if (!blockVoid(l)) removeLine(l.key)
                  setModal(null)
                }}
              />
            )
          )
        })()}
      {modal?.type === 'tdisc' && (
        <Modal title="Ticket discounts" onClose={() => setModal(null)}>
          {discounts.length === 0 && (
            <div className="muted">No discounts yet. Add them in Back office → Discounts.</div>
          )}
          {discounts.map((d) => (
            <label key={d.id} className="check">
              <input
                type="checkbox"
                checked={ticket.discountIds.includes(d.id)}
                onChange={() => discountTap(d, 'tdisc')}
              />
              <span style={{ flex: 1 }}>{d.name}</span>
              <span className="muted">
                {discLabel(d, ticket.discountIds.includes(d.id) ? ticket.discountVals : null, m)}
              </span>
            </label>
          ))}
        </Modal>
      )}
      {modal?.type === 'dval' && (
        <DiscValueModal
          d={modal.d}
          s={s}
          initial={ticket.discountIds.includes(modal.d.id) ? ticket.discountVals?.[modal.d.id] : undefined}
          onClose={() => setModal(modal.back ? { type: modal.back } : null)}
          onOk={(v) => {
            if (ticket.discountIds.includes(modal.d.id)) setTicketDiscVal(modal.d.id, v)
            else toggleTicketDiscount(modal.d.id, v)
            setModal(modal.back ? { type: modal.back } : null)
          }}
        />
      )}
      {modal?.type === 'customer' && (
        <CustomerModal
          db={db}
          setDb={setDb}
          ticket={ticket}
          billNoPoints={calcTicket({ ...ticket, pointsRedeemed: 0 }, db, { storeId }).total}
          setTicket={setTicket}
          user={user}
          storeId={storeId}
          applyLevel={applyLevel}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'shelfset' && shelf && (
        <Modal
          title="Shelf settings"
          onClose={() => {
            if (!shelf.name.trim())
              editShelf(shelf.id, (p) => {
                p.name = 'FAVOURITES'
              })
            setModal(null)
          }}
          footer={
            <button
              className="btn primary"
              onClick={() => {
                if (!shelf.name.trim())
                  editShelf(shelf.id, (p) => {
                    p.name = 'FAVOURITES'
                  })
                setModal(null)
              }}
            >
              DONE
            </button>
          }
        >
          <Field label="Shelf name">
            <input
              className="input caps"
              style={{ borderColor: shelf.name.trim() ? undefined : 'var(--danger)' }}
              placeholder="Shelf name"
              value={shelf.name}
              onChange={(e) =>
                editShelf(shelf.id, (p) => {
                  p.name = e.target.value.toUpperCase()
                })
              }
            />
          </Field>
          <Field label="Show at">
            <select
              className="input"
              value={shelf.storeId || ''}
              onChange={(e) =>
                editShelf(shelf.id, (p) => {
                  p.storeId = e.target.value || null
                })
              }
            >
              <option value="">All shops</option>
              {db.stores.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} only
                </option>
              ))}
            </select>
          </Field>
          <div className="field">
            <label>Size — the shelf always fills the screen</label>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <span className="stepper">
                <Columns3 size={15} /> Across
                <button
                  className="btn sm"
                  aria-label="Fewer columns"
                  disabled={cols <= MIN_COLS}
                  onClick={() => resize(-1, 0)}
                >
                  <Minus size={14} />
                </button>
                <b className="tnum">{cols}</b>
                <button
                  className="btn sm"
                  aria-label="More columns"
                  disabled={cols >= MAX_COLS}
                  onClick={() => resize(1, 0)}
                >
                  <Plus size={14} />
                </button>
              </span>
              <span className="stepper">
                <Rows3 size={15} /> Down
                <button
                  className="btn sm"
                  aria-label="Fewer rows"
                  disabled={rows <= MIN_ROWS}
                  onClick={() => resize(0, -1)}
                >
                  <Minus size={14} />
                </button>
                <b className="tnum">{rows}</b>
                <button
                  className="btn sm"
                  aria-label="More rows"
                  disabled={rows >= MAX_ROWS}
                  onClick={() => resize(0, 1)}
                >
                  <Plus size={14} />
                </button>
              </span>
            </div>
            <div className="small muted" style={{ marginTop: 4 }}>
              {cols * rows} squares. Every till shows the same {cols} × {rows} grid, stretched to its screen.
            </div>
          </div>
          {shelves.length > 1 && (
            <div className="field">
              <label>Place in the shelf list</label>
              <div className="row" style={{ gap: 8 }}>
                <button
                  className="btn sm"
                  aria-label="Move shelf up the list"
                  disabled={shelves[0]?.id === shelf.id}
                  onClick={() => moveShelf(-1)}
                >
                  <ChevronUp size={14} />
                  Up
                </button>
                <button
                  className="btn sm"
                  aria-label="Move shelf down the list"
                  disabled={shelves[shelves.length - 1]?.id === shelf.id}
                  onClick={() => moveShelf(1)}
                >
                  <ChevronDown size={14} />
                  Down
                </button>
                <span className="small muted">
                  {shelves.findIndex((x) => x.id === shelf.id) + 1} of {shelves.length}
                </span>
              </div>
            </div>
          )}
          <button
            className="btn danger"
            style={{ marginTop: 6 }}
            onClick={async () => {
              if (
                await askConfirm(`Delete shelf ${shelf.name}? Items themselves are not deleted.`, {
                  ok: 'Delete shelf',
                })
              ) {
                setDb((d) => {
                  d.salePages = d.salePages.filter((x) => x.id !== shelf.id)
                  return d
                })
                setModal(null)
                setEditing(false)
                setSelSlot(null)
              }
            }}
          >
            <Trash2 size={14} />
            Delete this shelf
          </button>
        </Modal>
      )}
      {modal?.type === 'tilepick' && shelf && (
        <TilePicker
          db={db}
          items={shopItems}
          onClose={() => setModal(null)}
          onPick={(t) => {
            editShelf(shelf.id, (p) => {
              p.tiles = { ...(p.tiles || {}), [modal.slot]: t }
            })
            setModal(null)
          }}
        />
      )}
      {modal?.type === 'history' && (
        <Modal wide title={`Ticket history${ticket.name ? ' — ' + ticket.name : ''}`} onClose={() => setModal(null)}>
          <TicketHistory db={db} log={ticket.log} lines={ticket.lines} />
        </Modal>
      )}
      {modal?.type === 'level' && (
        <Modal title="Price level for this ticket" onClose={() => setModal(null)}>
          {[{ id: null, name: 'Normal prices' }, ...levels].map((lv) => (
            <div
              key={lv.id || 'none'}
              className="list-item"
              {...rowButton(() => {
                applyLevel(lv.id)
                setModal(null)
              })}
            >
              <span className="grow">
                <b>{lv.name}</b>
              </span>
              {(ticket.priceLevelId || null) === lv.id && <span className="badge green">in use</span>}
            </div>
          ))}
          <div className="muted small" style={{ marginTop: 8 }}>
            Items without a price for the level keep their normal price.
          </div>
        </Modal>
      )}
      {modal?.type === 'newpage' && (
        <NamePrompt
          title="New shelf"
          label="Shelf name"
          placeholder="e.g. FAVOURITES, DRINKS, CIGARETTES"
          onClose={() => setModal(null)}
          onOk={(n) => {
            setModal(null)
            newShelf(n)
          }}
        />
      )}
      {modal?.type === 'part' && (
        <PartPayModal
          balance={r2(calc.total - paidNow())}
          m={m}
          onClose={() => setModal(null)}
          onPay={(n) => {
            if (belowPaid()) return
            setModal(null)
            if (r2(calc.total - paidNow() - n) < Math.max(0.05, Number(s.cashRounding) || 0)) {
              toast('That is the whole balance — taking it as the final payment')
              startCharge()
              return
            }
            setPart(n)
            setPaying(true)
          }}
        />
      )}
      {modal?.type === 'save' && (
        <SaveTicketModal
          s={s}
          initial={ticket.name}
          initialComment={ticket.comment}
          onClose={() => setModal(null)}
          onSave={saveTicket}
        />
      )}
      {modal?.type === 'open' && (
        <OpenTicketsModal
          db={db}
          setDb={setDb}
          user={user}
          storeId={storeId}
          tickets={myTickets}
          currentId={ticket.openId}
          onOpen={openTicket}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.type === 'edit' && (
        <SaveTicketModal
          s={s}
          title="Edit ticket"
          initial={ticket.name}
          initialComment={ticket.comment}
          hidePredefined
          onClose={() => setModal(null)}
          onSave={(name, comment) => {
            setTicket((t) => withLog({ ...t, name, comment }, user, { type: 'edit', name, comment }))
            setModal(null)
          }}
        />
      )}
    </>
  )
}

function PriceModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  const n = Number(v)
  const why =
    v === '' ? '' : !(n > 0) ? 'Enter a price above 0' : n > MAX_PRICE ? `The most is ${money(MAX_PRICE, s)}` : ''
  const ok = async () => {
    if (!(n > 0) || n > MAX_PRICE) return
    if (
      n >= BIG_AMOUNT &&
      !(await askConfirm(`${item.name}: ${money(r2(n), s)} — is that right?`, { ok: 'Yes, correct' }))
    )
      return
    onOk(r2(n))
  }
  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!(n > 0) || n > MAX_PRICE} onClick={ok}>
          ADD
        </button>
      }
    >
      <Field label={`Price (${s.currency})`}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={MAX_PRICE}
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok()}
        />
      </Field>
      {why && (
        <div className="small" style={{ color: 'var(--danger)' }} role="alert">
          {why}
        </div>
      )}
    </Modal>
  )
}
function WeightModal({ item, s, onClose, onOk }) {
  const [v, setV] = useState('')
  const w = Number(v)
  const err = v === '' ? '' : !(w > 0) ? 'More than 0' : w > 999 ? 'At most 999 kg' : ''
  const ok = v !== '' && !err
  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <>
          {err && <span className="why">{err}</span>}
          <button className="btn primary" disabled={!ok} onClick={() => onOk(r2(w * 1000) / 1000)}>
            ADD
          </button>
        </>
      }
    >
      <Field label="Weight (kg)" error={err}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.001"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok && onOk(r2(w * 1000) / 1000)}
        />
      </Field>
      <div className="muted">
        {money(item.price, s)}/kg · Amount: <b>{money(r2(w * item.price), s)}</b>
      </div>
    </Modal>
  )
}
function ScanModal({ onClose, onScan }) {
  const [v, setV] = useState('')
  return (
    <Modal
      title="Scan or enter barcode"
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          onClick={() => {
            onScan(v)
            setV('')
          }}
        >
          ADD
        </button>
      }
    >
      <Field label="Barcode / SKU">
        <input
          autoFocus
          className="input"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              onScan(v)
              setV('')
            }
          }}
        />
      </Field>
      <div className="muted small">
        A USB/Bluetooth barcode scanner works anywhere on the sales screen — just scan. Weight-embedded barcodes
        (starting with 2) are supported.
      </div>
    </Modal>
  )
}

const MAX_QTY = 9999,
  BIG_QTY = 100
function LineModal({ line, db, user, onClose, onSave, onRemove }) {
  const neg = line.qty < 0
  const [qty, setQty] = useState(String(Math.abs(line.qty)))
  const [price, setPrice] = useState(String(line.price))
  const [disc, setDisc] = useState(line.discountIds || [])
  // values typed for discounts that have none in Back Office
  const [vals, setVals] = useState(() =>
    Object.fromEntries(Object.entries(line.discountVals || {}).map(([k, v]) => [k, String(v)])),
  )
  const lineDiscs = db.discounts.filter(
    (d) => !d.restricted || can(db, user, 'pos.restrictedDiscounts') || disc.includes(d.id),
  )
  const [comment, setComment] = useState(line.comment || '')
  const canPrice = can(db, user, 'pos.changePrice')
  const item = db.items.find((x) => x.id === line.itemId)
  const byWeight = item?.soldBy === 'weight'
  const q = Number(qty)
  const p = Number(price)
  const [err, setErr] = useState('')
  const save = async () => {
    // plain numbers only, and a ceiling (a barcode scanned into this box is caught)
    if (!(q > 0)) return setErr('Quantity must be more than 0 — use Remove to take the item off')
    if (!/^\d*\.?\d+$|^\d+\.$/.test(qty.trim())) return setErr('Type a plain number, e.g. 3')
    if (q > MAX_QTY) return setErr(`At most ${MAX_QTY.toLocaleString()} — was a barcode scanned into the quantity?`)
    if (!byWeight && !Number.isInteger(q)) return setErr('This item is sold by the piece — use a whole number')
    if (line.returnOf && line.maxQty && q > line.maxQty)
      return setErr(`Only ${line.maxQty} can be returned from that receipt`)
    if (canPrice && !line.returnOf) {
      if (!(price !== '' && p >= 0)) return setErr('Price can\'t be negative — use "Return an item" for returns')
      if (p > MAX_PRICE) return setErr(`Price can't be more than ${money(MAX_PRICE, db.settings)}`)
      if (
        p !== line.price &&
        p * q >= BIG_AMOUNT &&
        !(await askConfirm(`${line.name}: ${money(r2(p * q), db.settings)} — is that right?`, { ok: 'Yes, correct' }))
      )
        return
    }
    if (
      q > BIG_QTY &&
      q !== Math.abs(line.qty) &&
      !(await askConfirm(
        <>
          <b>
            {q} × {line.name}?
          </b>
          <p>
            That is {money(r2(q * (canPrice && !line.returnOf ? p : line.price)), db.settings)} for this line. Is the
            quantity right?
          </p>
        </>,
        { ok: 'Yes, correct' },
      ))
    )
      return
    const typed = {}
    for (const d of db.discounts.filter((x) => disc.includes(x.id) && isVariableDisc(x))) {
      const why = discValueWhy(d, vals[d.id], db.settings)
      if (why) return setErr(`${d.name}: ${why}`)
      typed[d.id] = r2(Number(vals[d.id]))
    }
    onSave({
      qty: ((neg ? -1 : 1) * r2(q * 1000)) / 1000,
      price: canPrice && !line.returnOf ? r2(p) : line.price,
      discountIds: disc,
      discountVals: typed,
      comment,
    })
  }
  return (
    <Modal
      title={line.name}
      onClose={onClose}
      footer={
        <>
          <button className="btn danger" onClick={onRemove}>
            <Trash2 size={16} />
            Remove
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn primary" onClick={save}>
            SAVE
          </button>
        </>
      }
    >
      <Field label={neg ? 'Quantity returned' : 'Quantity'}>
        <div className="qty-ctl">
          <button aria-label="Less" onClick={() => setQty(String(Math.max(0, r2(q - 1))))}>
            <Minus size={18} />
          </button>
          <input
            value={qty}
            inputMode={byWeight ? 'decimal' : 'numeric'}
            aria-label="Quantity"
            onChange={(e) => {
              setErr('')
              setQty(e.target.value)
            }}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button
            aria-label="More"
            onClick={() =>
              setQty(
                String(line.returnOf ? Math.min(line.maxQty || Infinity, r2(q + 1)) : Math.min(MAX_QTY, r2(q + 1))),
              )
            }
          >
            <Plus size={18} />
          </button>
        </div>
      </Field>
      {neg && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <Undo2 size={16} />
          Returned item — goes back into stock when the sale is completed
        </div>
      )}
      <Field label={'Price' + (canPrice ? '' : ' (not allowed for your role)')}>
        <input
          className="input"
          type="number"
          step="0.01"
          min="0"
          disabled={!canPrice || !!line.returnOf}
          value={price}
          onChange={(e) => {
            setErr('')
            setPrice(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
      </Field>
      {err && (
        <div className="rv-warn" style={{ marginBottom: 10 }} role="alert">
          {err}
        </div>
      )}
      <Field label="Comment">
        <input
          className="input"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Optional note"
        />
      </Field>
      <Field label="Discounts">
        {lineDiscs.map((d) => {
          const on = disc.includes(d.id),
            vary = isVariableDisc(d)
          return (
            <div key={d.id} className="row" style={{ gap: 8, alignItems: 'center' }}>
              <label className="check" style={{ flex: 1 }}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => {
                    setErr('')
                    setDisc(on ? disc.filter((x) => x !== d.id) : [...disc, d.id])
                  }}
                />
                <span style={{ flex: 1 }}>{d.name}</span>
                {!(vary && on) && (
                  <span className="muted">
                    {vary
                      ? d.type === 'percent'
                        ? 'Type %'
                        : 'Type amount'
                      : discLabel(d, null, (v) => money(v, db.settings))}
                  </span>
                )}
              </label>
              {vary && on && (
                <span className="row" style={{ gap: 4, alignItems: 'center' }}>
                  <input
                    className="input"
                    style={{ width: 96 }}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    max={d.type === 'percent' ? 100 : undefined}
                    aria-label={`${d.name} value`}
                    autoFocus={!vals[d.id]}
                    value={vals[d.id] ?? ''}
                    onChange={(e) => {
                      setErr('')
                      setVals({ ...vals, [d.id]: e.target.value })
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && save()}
                  />
                  <span className="muted small">{d.type === 'percent' ? '%' : `${db.settings.currency} each`}</span>
                </span>
              )}
            </div>
          )
        })}
      </Field>
    </Modal>
  )
}

// value of a discount typed at the POS: above 0, a percentage at most 100 %, an amount at most the price ceiling
function discValueWhy(d, raw, settings) {
  const t = String(raw ?? '').trim(),
    v = Number(t)
  if (!t) return d.type === 'percent' ? 'Type the percentage' : 'Type the amount'
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return 'Type a plain number, e.g. 10'
  if (!(v > 0)) return 'Enter a value above 0'
  if (d.type === 'percent' && v > 100) return 'A percentage discount can be at most 100%'
  if (d.type !== 'percent' && v > MAX_PRICE) return `At most ${money(MAX_PRICE, settings)}`
  if (Math.abs(r2(v) - v) > 1e-9) return 'At most 2 decimal places'
  return ''
}
function DiscValueModal({ d, s, initial, onClose, onOk }) {
  const [v, setV] = useState(initial != null ? String(initial) : '')
  const [touched, setTouched] = useState(false)
  const why = discValueWhy(d, v, s)
  const ok = () => {
    setTouched(true)
    if (!why) onOk(r2(Number(v)))
  }
  return (
    <Modal
      title={d.name}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={touched && !!why} onClick={ok}>
          OK
        </button>
      }
    >
      <Field label={d.type === 'percent' ? 'Discount (%)' : `Discount (${s.currency})`}>
        <input
          autoFocus
          className="input"
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0.01"
          max={d.type === 'percent' ? 100 : undefined}
          value={v}
          onChange={(e) => {
            setTouched(true)
            setV(e.target.value)
          }}
          onKeyDown={(e) => e.key === 'Enter' && ok()}
        />
      </Field>
      {touched && why && (
        <div className="rv-warn" role="alert">
          {why}
        </div>
      )}
    </Modal>
  )
}

function NamePrompt({ title, label, placeholder, onClose, onOk }) {
  const [v, setV] = useState('')
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <button className="btn primary" disabled={!v.trim()} onClick={() => onOk(v)}>
          OK
        </button>
      }
    >
      <Field label={label}>
        <input
          autoFocus
          className="input caps"
          value={v}
          placeholder={placeholder}
          onChange={(e) => setV(e.target.value.toUpperCase())}
          onKeyDown={(e) => e.key === 'Enter' && v.trim() && onOk(v)}
        />
      </Field>
    </Modal>
  )
}

function SaveTicketModal({ s, initial, initialComment, title = 'Save ticket', hidePredefined, onClose, onSave }) {
  const [name, setName] = useState(initial || '')
  const [comment, setComment] = useState(initialComment || '')
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={() => onSave(name.trim(), comment.trim())}>
          SAVE
        </button>
      }
    >
      <Field label="Name" hint={`At most ${TICKET_NAME_MAX} letters. A name already in use gets a number added.`}>
        <input
          autoFocus
          className="input"
          maxLength={TICKET_NAME_MAX}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Counter 1, Mr Lee"
          onKeyDown={(e) => e.key === 'Enter' && onSave(name.trim(), comment.trim())}
        />
      </Field>
      <Field label="Comment (optional)">
        <input
          className="input"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="e.g. pay on Friday, deliver to house"
        />
      </Field>
      {!hidePredefined && s.predefinedTickets?.length > 0 && (
        <>
          <div className="muted small" style={{ marginBottom: 8 }}>
            Predefined tickets
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
            {s.predefinedTickets.map((p) => (
              <button key={p} className="btn sm" onClick={() => onSave(p, comment.trim())}>
                {p}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

function CustomerModal({ db, setDb, ticket, setTicket, onClose, user, storeId, applyLevel, billNoPoints = 0 }) {
  const [hist, setHist] = useState(false)
  const pick = (c) => {
    setTicket((t) =>
      withLog({ ...t, customerId: c.id, pointsRedeemedPts: 0, custBy: user.id }, user, {
        type: 'customer',
        name: c.name,
      }),
    )
    if (c.priceLevelId) applyLevel(c.priceLevelId)
    else if (
      ticket.priceLevelId &&
      db.customers.find((x) => x.id === ticket.customerId)?.priceLevelId === ticket.priceLevelId
    )
      applyLevel(null)
    onClose()
  }
  const [pay, setPay] = useState(null)
  const s = db.settings
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', email: '' })
  const cur = db.customers.find((c) => c.id === ticket.customerId)
  const [redeem, setRedeem] = useState(String(ticket.pointsRedeemedPts || ''))
  const list = db.customers.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q.toLowerCase()) ||
      (c.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '###'),
  )
  // the latest payment / top up from the last 24 h can be reversed (wrong amount, wrong customer)
  const lastTop =
    cur &&
    (db.creditTx || []).filter((t) => t.customerId === cur.id && t.type === 'payment').sort((a, b) => b.at - a.at)[0]
  // only while nothing has been bought with it since (balance no higher than right after it),
  // in the same open shift of this shop (or within 30 minutes when no shift is open)
  const reverseWhy = (() => {
    if (!lastTop || !(lastTop.amount > 0) || lastTop.reversed) return null
    const all = (db.creditTx || []).filter((t) => t.customerId === cur.id).sort((a, b) => a.at - b.at)
    let run = 0,
      after = 0
    for (const t of all) {
      run = r2(run + (t.type === 'payment' ? -t.amount : t.amount))
      if (t.id === lastTop.id) after = run
    }
    const sh = openShiftOf(db, storeId)
    if (run > after + 0.004) return 'used since — give a refund instead'
    if (sh ? lastTop.at < sh.openedAt || lastTop.storeId !== storeId : rightNow() - lastTop.at > 30 * 60000)
      return 'too late — only in the same shift'
    return ''
  })()
  const lastTopOk = reverseWhy === '' ? lastTop : null
  const reverseTop = async (t) => {
    if (
      (await askConfirm(
        <>
          <b>
            Reverse {money(t.amount, s)} {t.note === 'Top up' ? 'top up' : 'payment'} at{' '}
            {new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}?
          </b>
          <p>
            {cur.name}'s balance goes back by {money(t.amount, s)}.
            {isCashPay(s, t.method) ? ' The cash is taken out of the drawer.' : ''}
          </p>
        </>,
        { ok: 'REVERSE' },
      )) !== true
    )
      return
    const by = isManagerUser(db, user)
      ? user
      : await askManagerPin({ db, title: 'Manager approval', why: 'Reversing a payment needs a manager or the owner.' })
    if (!by) return
    setDb((d) => {
      reverseCreditPayment(d, { tx: t, customer: cur, storeId, user, approvedBy: by })
      return d
    })
    toast(`${money(t.amount, s)} reversed`)
  }
  if (cur && !adding) {
    // never more points than this bill needs
    const pv = Number(s.pointValue) || 0.01
    const need = Math.max(0, Math.ceil(Math.max(0, billNoPoints) / pv - 1e-9))
    const maxPts = Math.min(cur.points, need)
    const typed = Math.floor(Number(redeem) || 0)
    const redeemErr =
      redeem === ''
        ? ''
        : !(Number(redeem) >= 0) || !Number.isInteger(Number(redeem))
          ? 'Whole points, 0 or more'
          : typed > cur.points
            ? `${cur.name} has only ${cur.points} points`
            : typed > need
              ? `This bill needs at most ${need} points`
              : ''
    return (
      <Modal
        title={cur.name}
        onClose={onClose}
        footer={
          <>
            <button
              className="btn danger"
              onClick={() => {
                const hadLevel = cur.priceLevelId && cur.priceLevelId === ticket.priceLevelId
                setTicket((t) =>
                  withLog({ ...t, customerId: null, pointsRedeemedPts: 0 }, user, {
                    type: 'customer_removed',
                    name: cur.name,
                  }),
                )
                if (hadLevel) applyLevel(null)
                onClose()
              }}
            >
              Remove from ticket
            </button>
            <div style={{ flex: 1 }} />
            {redeemErr && <span className="why">{redeemErr}</span>}
            <button
              className="btn primary"
              disabled={!!redeemErr}
              onClick={() => {
                const p = Math.max(0, Math.min(maxPts, Math.floor(Number(redeem) || 0)))
                setTicket((t) =>
                  p === (t.pointsRedeemedPts || 0)
                    ? t
                    : withLog({ ...t, pointsRedeemedPts: p }, user, { type: 'points', pts: p }),
                )
                onClose()
              }}
            >
              DONE
            </button>
          </>
        }
      >
        <div className="grid2">
          <Field label="Phone">
            <div>{cur.phone || '-'}</div>
          </Field>
          <Field label="Points">
            <div>
              <b>{cur.points}</b> <span className="muted small">≈ {money(cur.points * s.pointValue, s)}</span>
            </div>
          </Field>
          <Field label="Visits">
            <div>{cur.visits}</div>
          </Field>
          <Field label="Total spent">
            <div>{money(cur.spent, s)}</div>
          </Field>
        </div>
        {(s.creditEnabled !== false || balanceOf(db, cur.id) !== 0) &&
          (() => {
            const bal = balanceOf(db, cur.id)
            return (
              <div className="card card-pad" style={{ background: 'var(--brand-50)', marginBottom: 14 }}>
                <div className="row">
                  <div className="grow">
                    <div className="small muted">
                      {bal < 0 ? 'Prepaid balance (can be spent)' : 'Credit (hutang) owed'}
                    </div>
                    <b style={{ fontSize: 20, color: bal < 0 ? 'var(--ok)' : undefined }}>{money(Math.abs(bal), s)}</b>
                    <div className="small muted">
                      {cur.creditLimit > 0
                        ? 'Credit limit ' + money(cur.creditLimit, s)
                        : 'No credit limit — can only spend prepaid money'}
                    </div>
                  </div>
                  <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                    {!pay && (
                      <button
                        className="btn"
                        onClick={() => setPay({ amount: bal > 0 ? String(bal) : '', type: s.paymentTypes[0] })}
                      >
                        {bal > 0 ? 'Receive payment' : 'Top up'}
                      </button>
                    )}
                    {(db.creditTx || []).some((t) => t.customerId === cur.id) && (
                      <button className="btn ghost" onClick={() => setHist(!hist)}>
                        <History size={16} />
                        {hist ? 'Hide history' : 'Hutang history'}
                      </button>
                    )}
                  </div>
                </div>
                {hist && (
                  <div style={{ marginTop: 10, maxHeight: 420, overflow: 'auto' }}>
                    <div className="muted small" style={{ marginBottom: 6 }}>
                      Tap a purchase to see who added each item and when. Staff only — the customer doesn't see this.
                    </div>
                    <CreditHistory db={db} customerId={cur.id} />
                  </div>
                )}
                {pay &&
                  (() => {
                    // a top up / repayment is checked, confirmed with the numbers, and big ones need a manager
                    const amt = r2(Number(pay.amount)),
                      cash = isCashPay(s, pay.type)
                    const err =
                      pay.amount === ''
                        ? 'Type the amount'
                        : !(Number(pay.amount) > 0)
                          ? 'More than 0'
                          : Math.abs(Number(pay.amount) * 100 - Math.round(Number(pay.amount) * 100)) > 1e-6
                            ? 'Whole sen only'
                            : amt > 10000
                              ? 'At most RM 10,000 at a time'
                              : cash && !cashOk(amt, Number(s.cashRounding) || 0)
                                ? 'Cash goes in 5 sen steps'
                                : cash &&
                                    s.cashNeedsShift !== false &&
                                    !db.shifts.some((x) => !x.closedAt && x.storeId === storeId)
                                  ? 'Open a shift first — cash is counted in the shift'
                                  : ''
                    const after = r2(bal - amt)
                    const save = async () => {
                      if (err) return
                      const ok = await askConfirm(
                        <>
                          <b>
                            {bal > 0 ? 'Receive' : 'Top up'} {money(amt, s)} for {cur.name}?
                          </b>
                          <p>
                            Paid by {pay.type}.{' '}
                            {after < 0
                              ? `Prepaid balance after this: ${money(-after, s)}.`
                              : `Still owed after this: ${money(after, s)}.`}
                            {bal > 0 && amt > bal ? ` ${money(amt - bal, s)} more than owed becomes prepaid.` : ''}
                          </p>
                        </>,
                        { ok: 'YES, PAID' },
                      )
                      if (!ok) return
                      const by = await bigMoneyOk(
                        db,
                        user,
                        amt,
                        (bal > 0 ? 'This payment' : 'This top up') + ' of ' + money(amt, s),
                        { storeId, customerId: cur.id },
                      )
                      if (!by) return
                      // cash goes into this shop's open shift as a pay-in
                      setDb((d) => {
                        receiveCreditPayment(d, {
                          customer: cur,
                          amount: amt,
                          method: pay.type,
                          storeId,
                          user,
                          approvedBy: by,
                        })
                        return d
                      })
                      setPay(null)
                      toast(`${money(amt, s)} received`)
                    }
                    return (
                      <div style={{ marginTop: 10 }}>
                        <div className="row" style={{ flexWrap: 'wrap' }}>
                          <input
                            className="input"
                            style={{ width: 120 }}
                            type="number"
                            min="0"
                            step={cash ? s.cashRounding || 0.01 : 0.01}
                            autoFocus
                            placeholder="Amount"
                            aria-label="Top up amount"
                            aria-invalid={!!err && pay.amount !== ''}
                            value={pay.amount}
                            onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') save()
                            }}
                          />
                          <select
                            aria-label="Payment type"
                            className="input"
                            style={{ width: 'auto' }}
                            value={pay.type}
                            onChange={(e) => setPay({ ...pay, type: e.target.value })}
                          >
                            {s.paymentTypes.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </select>
                          <button className="btn primary" disabled={!!err} onClick={save}>
                            SAVE
                          </button>
                          <button className="btn ghost" onClick={() => setPay(null)}>
                            Cancel
                          </button>
                        </div>
                        {err && pay.amount !== '' && <div className="field-err">{err}</div>}
                        {!err && amt > 0 && (
                          <div className="small muted" style={{ marginTop: 4 }}>
                            {after < 0 ? `Prepaid after: ${money(-after, s)}` : `Still owed after: ${money(after, s)}`}
                            {amt > (Number(s.bigMoneyLimit) || 500) && !isManagerUser(db, user)
                              ? ' · needs a manager PIN'
                              : ''}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                {!pay && lastTop && reverseWhy && (
                  <div className="small muted" style={{ marginTop: 8 }}>
                    Last {lastTop.note === 'Top up' ? 'top up' : 'payment'} ({money(lastTop.amount, s)}) can't be
                    reversed: {reverseWhy}.
                  </div>
                )}
                {!pay && lastTopOk && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn sm ghost" onClick={() => reverseTop(lastTopOk)}>
                      <Undo2 size={14} />
                      Reverse last {lastTopOk.note === 'Top up' ? 'top up' : 'payment'} ({money(lastTopOk.amount, s)})
                    </button>
                  </div>
                )}
              </div>
            )
          })()}
        {s.loyaltyEnabled && (
          <Field
            label={`Redeem points (1 pt = ${money(s.pointValue, s)})`}
            error={redeemErr}
            hint={`This bill can use up to ${maxPts} points (${money(maxPts * pv, s)}).`}
          >
            <div className="row">
              <input
                className="input grow"
                type="number"
                min="0"
                step="1"
                max={maxPts}
                aria-label="Points to redeem"
                value={redeem}
                onChange={(e) => setRedeem(e.target.value)}
              />
              <button className="btn" onClick={() => setRedeem(String(maxPts))}>
                Max
              </button>
            </div>
          </Field>
        )}
      </Modal>
    )
  }
  if (adding) {
    return (
      <Modal
        title="New customer"
        onEnter={() => document.querySelector('.modal-foot .btn.primary:not(:disabled)')?.click()}
        onClose={onClose}
        footer={
          <>
            {!f.name.trim() && <span className="why">Type the name</span>}
            <button
              className="btn primary"
              disabled={!f.name.trim() || !phoneOk(f.phone) || !emailOk(f.email)}
              onClick={() => {
                const c = {
                  id: uid('cu_'),
                  ...f,
                  name: f.name.trim(),
                  phone: f.phone.trim(),
                  email: f.email.trim(),
                  points: 0,
                  visits: 0,
                  spent: 0,
                  note: '',
                  createdAt: Date.now(),
                }
                setDb((d) => {
                  d.customers.push(c)
                  return d
                })
                pick(c)
                toast('Customer added')
              }}
            >
              SAVE
            </button>
          </>
        }
      >
        <Field label="Name">
          <input
            autoFocus
            className="input"
            maxLength={NAME_MAX}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </Field>
        <Field label="Phone">
          <input
            className="input"
            type="tel"
            inputMode="tel"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
          {!phoneOk(f.phone) && (
            <span className="small" style={{ color: 'var(--danger)' }}>
              {phoneMsg(f.phone)}
            </span>
          )}
        </Field>
        <Field label="Email">
          <input
            className="input"
            type="email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
          {!emailOk(f.email) && (
            <span className="small" style={{ color: 'var(--danger)' }}>
              Not a valid email, e.g. name@gmail.com
            </span>
          )}
        </Field>
        <Field label="Member card (optional) — scan to link">
          <input className="input" value={f.code || ''} onChange={(e) => setF({ ...f, code: e.target.value.trim() })} />
        </Field>
      </Modal>
    )
  }
  return (
    <Modal
      title="Add customer to ticket"
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          onClick={() => {
            setAdding(true)
            setF({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' })
          }}
        >
          <Plus size={16} />
          NEW CUSTOMER
        </button>
      }
    >
      <input
        autoFocus
        className="input"
        placeholder="Search name or phone"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div style={{ marginTop: 8 }}>
        {list.slice(0, 50).map((c) => (
          <div key={c.id} className="list-item" {...rowButton(() => pick(c))}>
            <div
              className="dot"
              style={{
                width: 36,
                height: 36,
                background: 'var(--brand-100)',
                color: 'var(--brand-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              {initials(c.name)}
            </div>
            <div style={{ flex: 1 }}>
              <b>{c.name}</b>
              <div className="small muted">{c.phone || c.email || '—'}</div>
            </div>
            {balanceOf(db, c.id) > 0 && <span className="badge red">owes {money(balanceOf(db, c.id), s)}</span>}
            {balanceOf(db, c.id) < 0 && <span className="badge green">prepaid {money(-balanceOf(db, c.id), s)}</span>}
            {c.priceLevelId && (
              <span className="badge">
                {(db.settings.priceLevels || []).find((x) => x.id === c.priceLevelId)?.name}
              </span>
            )}
            <span className="badge">{c.points} pts</span>
          </div>
        ))}
        {!list.length && (
          <div className="empty">
            {db.customers.length ? 'No customers match' : 'No customers yet — tap NEW CUSTOMER'}
          </div>
        )}
      </div>
    </Modal>
  )
}

function TileArt({ item, color }) {
  const img = useImage(item.image)
  if (img) return <div className="photo" style={{ backgroundImage: `url(${img})` }} />
  return (
    <div className="swatch" style={{ background: color, color: inkOn(color) }} aria-hidden="true">
      {initials(item.name)}
    </div>
  )
}
// phones: below 520 px wide
function useNarrow() {
  const q = '(max-width: 520px)'
  const [n, setN] = useState(() => typeof window !== 'undefined' && window.matchMedia?.(q).matches)
  useEffect(() => {
    const mq = window.matchMedia?.(q)
    if (!mq) return
    const f = () => setN(mq.matches)
    mq.addEventListener?.('change', f)
    return () => mq.removeEventListener?.('change', f)
  }, [])
  return n
}
// white letters on dark tiles, dark letters on light ones (yellow, lime…), so they stay readable
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return '#fff'
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return 1.05 / (L + 0.05) >= 3 ? '#fff' : '#1a1a1a'
}

// Open tickets: search, sort, comment, assign to staff, merge, delete
function OpenTicketsModal({ db, setDb, user, storeId, tickets, currentId, onOpen, onClose }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState('time')
  const [sel, setSel] = useState(null) // null = not selecting, [] = selecting
  const [act, setAct] = useState(null) // 'assign' | 'merge'
  const [mergeName, setMergeName] = useState('')
  const name = (id) => db.employees.find((e) => e.id === id)?.name || '—'
  const canVoid = can(db, user, 'pos.voidSaved')
  const rows = tickets
    .map((t) => ({ t, c: calcTicket(t, db, { storeId }), cust: db.customers.find((x) => x.id === t.customerId) }))
    .filter(
      ({ t, cust }) =>
        !q ||
        (t.name + ' ' + (t.comment || '') + ' ' + (cust?.name || '') + ' ' + name(t.employeeId))
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.t.name.localeCompare(b.t.name)
        : sort === 'amount'
          ? b.c.total - a.c.total
          : sort === 'employee'
            ? name(a.t.employeeId).localeCompare(name(b.t.employeeId))
            : (b.t.updatedAt || b.t.createdAt) - (a.t.updatedAt || a.t.createdAt),
    )
  const toggle = (id) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id])
  const ev = (e) => ({ at: Date.now(), by: user.id, ...e })
  const assign = (empId) => {
    setDb((d) => {
      for (const t of d.openTickets)
        if (sel.includes(t.id)) {
          t.log = [...(t.log || []), ev({ type: 'assign', name: name(empId) })]
          t.employeeId = empId
          t.updatedAt = Date.now()
          t.updatedBy = user.id
        }
      return d
    })
    toast(`${sel.length} ticket${sel.length > 1 ? 's' : ''} given to ${name(empId)}`)
    setSel(null)
    setAct(null)
  }
  const merge = () => {
    const ids = [...sel]
    setDb((d) => {
      const list = ids
        .map((id) => d.openTickets.find((t) => t.id === id))
        .filter(Boolean)
        .sort((a, b) => a.createdAt - b.createdAt)
      const [keep, ...rest] = list
      const into = mergeName.trim() || keep.name
      archiveTicket(d, keep, 'replaced', { by: user.id, storeId })
      for (const t of rest) archiveTicket(d, t, 'merged', { by: user.id, storeId, into })
      for (const t of rest) {
        keep.lines = [...keep.lines, ...t.lines]
        keep.log = [...(keep.log || []), ...(t.log || [])]
        keep.payments = unionPayments(keep.payments, t.payments)
        if (!keep.customerId && t.customerId) keep.customerId = t.customerId
        keep.discountIds = [...new Set([...(keep.discountIds || []), ...(t.discountIds || [])])]
        keep.discountVals = { ...(t.discountVals || {}), ...(keep.discountVals || {}) }
        if (t.comment) keep.comment = [keep.comment, t.comment].filter(Boolean).join(' · ')
      }
      keep.log = [
        ...keep.log.sort((a, b) => a.at - b.at),
        ev({ type: 'merge', name: list.map((t) => t.name).join(' + ') }),
      ]
      keep.name = mergeName.trim() || keep.name
      keep.updatedAt = Date.now()
      keep.updatedBy = user.id
      archiveTicket(d, keep, 'merge', { by: user.id, storeId })
      d.openTickets = d.openTickets.filter((t) => !rest.some((r) => r.id === t.id))
      logAudit(d, {
        type: 'merge_tickets',
        storeId,
        employeeId: user.id,
        detail: list.map((t) => t.name).join(' + ') + ' → ' + keep.name,
        amount: 0,
      })
      return d
    })
    toast('Tickets merged')
    setSel(null)
    setAct(null)
  }
  const del = async () => {
    if (!roleOf(db, user).fixed && db.openTickets.some((t) => sel.includes(t.id) && paidOf(t) > 0)) {
      toast('A ticket with part payments can only be deleted by the owner')
      return
    }
    if (
      !(await askConfirm(
        `Delete ${sel.length} open ticket${sel.length > 1 ? 's' : ''}? Their items are removed.${db.openTickets.some((t) => sel.includes(t.id) && paidOf(t) > 0) ? ' Money already paid on them is not given back.' : ''}`,
      ))
    )
      return
    setDb((d) => {
      for (const t of d.openTickets.filter((x) => sel.includes(x.id)))
        archiveTicket(d, t, 'delete', { by: user.id, storeId })
      for (const t of d.openTickets.filter((x) => sel.includes(x.id)))
        logAudit(d, {
          type: 'delete_ticket',
          storeId,
          employeeId: user.id,
          detail:
            `${t.name}: ${t.lines.length} item${t.lines.length === 1 ? '' : 's'}` +
            (paidOf(t) > 0 ? ` — ${m(paidOf(t))} already paid on it (pay it back with Pay out)` : ''),
          amount: calcTicket(t, d).total,
          ticket: t.name,
        })
      d.openTickets = d.openTickets.filter((t) => !sel.includes(t.id))
      return d
    })
    setSel(null)
  }
  const staff = db.employees.filter((e) => !e.storeIds?.length || e.storeIds.includes(storeId))
  return (
    <Modal
      wide
      title="Open tickets"
      onClose={onClose}
      footer={
        sel && (
          <>
            <span className="small muted grow">{sel.length} selected</span>
            <button className="btn" disabled={!sel.length} onClick={() => setAct('assign')}>
              Give to staff
            </button>
            <button
              className="btn"
              disabled={sel.length < 2}
              onClick={() => {
                setMergeName(tickets.find((t) => t.id === sel[0])?.name || '')
                setAct('merge')
              }}
            >
              Merge
            </button>
            {canVoid && (
              <button className="btn danger" disabled={!sel.length} onClick={del}>
                <Trash2 size={16} />
                Delete
              </button>
            )}
            <button className="btn ghost" onClick={() => setSel(null)}>
              Cancel
            </button>
          </>
        )
      }
    >
      <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
        <input
          autoFocus
          className="input"
          style={{ flex: '1 1 240px', minWidth: 0 }}
          aria-label="Search tickets"
          placeholder="Search name, comment, customer, staff"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="input"
          aria-label="Sort tickets"
          style={{ width: 'auto' }}
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="time">Latest change</option>
          <option value="name">Name</option>
          <option value="amount">Amount</option>
          <option value="employee">Staff</option>
        </select>
        {!sel && tickets.length > 0 && (
          <button className="btn" onClick={() => setSel([])}>
            Select
          </button>
        )}
        {!sel && (
          <button className="btn" onClick={() => setAct('past')}>
            <History size={16} />
            Past tickets
          </button>
        )}
      </div>
      {rows.map(({ t, c, cust }) => (
        <div
          key={t.id}
          className="list-item"
          {...rowButton(() => (sel ? t.id !== currentId && toggle(t.id) : onOpen(t)))}
        >
          {sel && (
            <input
              type="checkbox"
              aria-label={'Select ' + t.name}
              disabled={t.id === currentId}
              checked={sel.includes(t.id)}
              readOnly
            />
          )}
          <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <b>{t.name}</b>
            {t.id === currentId && (
              <span className="badge" style={{ marginLeft: 6 }}>
                on screen
              </span>
            )}
            {cust && (
              <span className="badge gray" style={{ marginLeft: 6 }}>
                {cust.name}
              </span>
            )}
            {t.comment && (
              <div className="small">
                <MessageSquare size={11} /> {t.comment}
              </div>
            )}
            <div className="small muted">
              {name(t.employeeId)} · {c.qty} item{c.qty === 1 ? '' : 's'} ·{' '}
              {new Date(t.updatedAt || t.createdAt).toLocaleString('en-GB', {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              })}
              {t.updatedBy && t.updatedBy !== t.employeeId ? ` · last change ${name(t.updatedBy)}` : ''}
            </div>
          </div>
          <div style={{ flex: 'none', textAlign: 'right' }}>
            <b className="tnum">{m(c.total)}</b>
            {paidOf(t) > 0 && (
              <div className="small muted tnum">
                Paid {m(paidOf(t))} · Balance {m(r2(c.total - paidOf(t)))}
              </div>
            )}
          </div>
        </div>
      ))}
      {!rows.length && (
        <div className="empty">
          {tickets.length ? 'No tickets match' : 'No open tickets. Press SAVE on a sale to keep it here.'}
        </div>
      )}
      {act === 'past' && (
        <Modal wide title="Past tickets" onClose={() => setAct(null)}>
          <PastTickets
            db={db}
            setDb={setDb}
            user={user}
            storeId={storeId}
            onRestored={() => {
              setAct(null)
              onClose()
            }}
          />
        </Modal>
      )}
      {act === 'assign' && (
        <Modal title="Give the tickets to" onClose={() => setAct(null)}>
          {staff.map((e) => (
            <div key={e.id} className="list-item" {...rowButton(() => assign(e.id))}>
              <span className="grow">{e.name}</span>
              <span className="muted small">{roleOf(db, e).name}</span>
            </div>
          ))}
        </Modal>
      )}
      {act === 'merge' && (
        <Modal
          title={`Merge ${sel.length} tickets`}
          onClose={() => setAct(null)}
          footer={
            <button className="btn primary" onClick={merge}>
              MERGE
            </button>
          }
        >
          <Field label="Name of the merged ticket">
            <input
              autoFocus
              className="input"
              maxLength={TICKET_NAME_MAX}
              value={mergeName}
              onChange={(e) => setMergeName(e.target.value)}
            />
          </Field>
          <div className="muted small">All items go onto one ticket; the ticket history of each is kept.</div>
        </Modal>
      )}
    </Modal>
  )
}
