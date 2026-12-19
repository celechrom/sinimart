// Shared limits and checks for names and numbers typed by staff.
export const NAME_MAX = 40 // people, shops, discounts, categories, business name
export const ITEM_NAME_MAX = 80 // product names can be long ("FERNLEAF MILK POWDER 500g (FULL CREAM / FAMILY)")
export const TICKET_NAME_MAX = 30

// 'Counter 1' taken → 'Counter 1 (2)'
export function uniqueName(name, taken) {
  const t = new Set(
    (taken || []).map((x) =>
      String(x || '')
        .trim()
        .toLowerCase(),
    ),
  )
  const base = String(name || '').trim()
  if (!t.has(base.toLowerCase())) return base
  for (let i = 2; ; i++) {
    const n = `${base} (${i})`
    if (!t.has(n.toLowerCase())) return n
  }
}
export const sameName = (a, b) =>
  String(a || '')
    .trim()
    .toLowerCase() ===
  String(b || '')
    .trim()
    .toLowerCase()
// shorten for one line of a receipt / header
export const clip = (s, n) => {
  const x = String(s ?? '')
  return x.length > n ? x.slice(0, Math.max(1, n - 1)) + '…' : x
}
// money typed as cash: whole sen, and 5-sen steps when cash is rounded to 0.05
export function cashOk(v, step = 0.05) {
  const n = Number(v)
  if (!isFinite(n)) return false
  const sen = Math.round(n * 100)
  if (Math.abs(n * 100 - sen) > 1e-6) return false
  return step ? sen % Math.round(step * 100) === 0 : true
}

// names the app already uses for its own buttons — not allowed as a payment type in Settings
export const RESERVED_PAY = /^(gift\s*)?vouchers?$|^(credit|prepaid)(\s*\(?hutang\)?)?$|hutang/i

// Names typed for items, categories and discounts are kept in capital letters
export const upper = (t) => (t == null ? t : String(t).toUpperCase())

export const nameCase = (db, t) => (db.settings?.upperNames === false ? t : upper(t))
