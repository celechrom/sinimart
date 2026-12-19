// Settings: what is checked before saving, and how the form becomes the saved settings.
import { phoneOk, phoneMsg, uid } from '../core/format'
import { TICKET_NAME_MAX, clip, RESERVED_PAY } from '../core/valid'
import { payKind } from '../money/payKinds'
import { byId } from '../core/lookup'

export const RECEIPT_LINE_MAX = 120

// Shop-wide settings: what may be saved
export const dedupe = (list) => {
  const seen = new Set()
  return (list || [])
    .map((x) => String(x).trim())
    .filter((x) => {
      const k = x.toLowerCase()
      if (!x || seen.has(k)) return false
      seen.add(k)
      return true
    })
}

export const negMode = (st) => st.negStockMode || (st.blockNegativeStock ? 'block' : 'warn')

export function settingsErrors(f) {
  const e = {},
    num = (v) => (v === '' || v == null ? NaN : Number(v))
  if (!String(f.storeName || '').trim()) e.storeName = 'Type the business name'
  if (!String(f.currency || '').trim()) e.currency = 'Type the currency, e.g. RM'
  else if (String(f.currency).trim().length > 4) e.currency = 'At most 4 letters, e.g. RM'
  if (f.phone && !phoneOk(f.phone)) e.phone = phoneMsg(f.phone)
  if (String(f.receiptHeader || '').length > RECEIPT_LINE_MAX)
    e.receiptHeader = `At most ${RECEIPT_LINE_MAX} letters (now ${String(f.receiptHeader).length})`
  if (String(f.receiptFooter || '').length > RECEIPT_LINE_MAX)
    e.receiptFooter = `At most ${RECEIPT_LINE_MAX} letters (now ${String(f.receiptFooter).length})`
  const longT = dedupe(f.predefinedTickets).find((x) => x.length > TICKET_NAME_MAX)
  if (longT) e.predefinedTickets = `"${clip(longT, 20)}" is too long — at most ${TICKET_NAME_MAX} letters`
  const pt = dedupe(f.paymentTypes)
  const longP = pt.find((x) => x.length > 20),
    resv = pt.find((x) => RESERVED_PAY.test(x))
  if (longP) e.paymentTypes = `"${clip(longP, 20)}" is too long — at most 20 letters each`
  else if (resv)
    e.paymentTypes = `"${resv}" is built in — the POS shows it by itself (credit for customers with a limit, gift vouchers once you sell them). Remove it here.`
  else if (!pt.some((t) => payKind(f, t) === 'cash')) e.paymentTypes = 'At least one payment type must be cash'
  else if (pt.length !== (f.paymentTypes || []).length)
    e.paymentTypes =
      'Each payment type only once (' +
      (f.paymentTypes || [])
        .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) !== i)
        .join(', ') +
      ' is twice)'
  const lp = num(f.loyaltyPercent)
  if (!(lp >= 0 && lp <= 20)) e.loyaltyPercent = 'Between 0 and 20 %'
  const pv = num(f.pointValue)
  if (!(pv >= 0.01 && pv <= 1)) e.pointValue = `From ${f.currency || 'RM'} 0.01 to 1.00`
  else if (Math.abs(pv * 100 - Math.round(pv * 100)) > 1e-6) e.pointValue = 'Whole sen, e.g. 0.01'
  const dp = num(f.discountPinPct ?? 20)
  if (!(dp >= 0 && dp <= 100 && Number.isInteger(dp))) e.discountPinPct = 'Whole %, 0 to 100'
  const bl = num(f.bigMoneyLimit ?? 500)
  if (!(bl >= 50 && bl <= 100000)) e.bigMoneyLimit = 'From 50 to 100,000'
  const fc = num(f.floatCash ?? 50)
  if (!(fc >= 0 && fc <= 10000)) e.floatCash = 'From 0 to 10,000'
  const tm = num(f.targetMargin)
  if (!(tm >= 0 && tm < 90)) e.targetMargin = 'Between 0 and 89'
  const ex = num(f.expiryWarnDays)
  if (!(ex >= 1 && ex <= 365 && Number.isInteger(ex))) e.expiryWarnDays = 'Whole days, 1 to 365'
  return e
}

export const cleanSettings = (f) => ({
  storeName: String(f.storeName).trim(),
  currency: String(f.currency).trim(),
  paymentTypes: dedupe(f.paymentTypes),
  paymentKinds: Object.fromEntries(dedupe(f.paymentTypes).map((t) => [t, payKind(f, t)])),
  predefinedTickets: dedupe(f.predefinedTickets),
  cashRounding: Number(f.cashRounding) || 0,
  loyaltyPercent: Number(f.loyaltyPercent),
  pointValue: Number(f.pointValue),
  targetMargin: Number(f.targetMargin),
  expiryWarnDays: Number(f.expiryWarnDays),
  receiptHeader: String(f.receiptHeader || '').trim(),
  receiptFooter: String(f.receiptFooter || '').trim(),
  phone: String(f.phone || '').trim(),
  companyName: String(f.companyName || '').trim(),
  ssmNo: String(f.ssmNo || '').trim(),
  ...(f.bigMoneyLimit != null ? { bigMoneyLimit: Number(f.bigMoneyLimit) } : {}),
  ...(f.discountPinPct != null ? { discountPinPct: Number(f.discountPinPct) } : {}),
  ...(f.floatCash != null && f.floatCash !== '' ? { floatCash: Number(f.floatCash) } : {}),
})

// counters and flags that only the app itself moves — a settings form never writes them
export const SETTINGS_NEVER_FROM_FORM = ['nextReceiptNo', 'demo', 'liveSince', 'shiftRuleV2', 'lockDefault5']

// Save a tax (a new one gets its id here). onItems: 'all' puts it on every item, a category's id puts it on the
// items of that category and on their sizes (a size follows its parent), '' leaves the items as they are.
export function saveTax(d, tax, onItems) {
  let id = tax.id
  if (id)
    Object.assign(
      d.taxes.find((t) => t.id === id),
      tax,
    )
  else {
    id = uid('t_')
    d.taxes.push({ ...tax, id })
  }
  if (!onItems) return
  const item = byId(d.items) // made once: looking the parent up in the list for every item took seconds
  for (const i of d.items) {
    if (onItems !== 'all' && i.categoryId !== onItems && item.get(i.parentId)?.categoryId !== onItems) continue
    i.taxIds = i.taxIds || []
    if (!i.taxIds.includes(id)) i.taxIds.push(id)
  }
}
