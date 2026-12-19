// What each payment type is. The owner names the types (Cash, Card, DuitNow QR, TNG …) and gives each a kind;
// the kind decides what it does: only cash goes into the drawer, a QR type opens the DuitNow code.
// A type without a kind (older data, or a name on an old receipt) is judged by its name, as the app always did.
export const CREDIT = 'Credit (hutang)'
export const VOUCHER = 'Voucher'
export const KINDS = [
  ['cash', 'Cash'],
  ['card', 'Card'],
  ['qr', 'QR (DuitNow)'],
  ['ewallet', 'E-wallet'],
  ['other', 'Other'],
]

export function guessKind(name) {
  const t = String(name || '')
  if (/cash|tunai/i.test(t)) return 'cash'
  if (/card|kad/i.test(t)) return 'card'
  if (/qr|duitnow/i.test(t)) return 'qr'
  if (/wallet|tng|touch|grab|boost|shopee/i.test(t)) return 'ewallet'
  return 'other'
}
export function payKind(settings, name) {
  if (name === CREDIT) return 'credit'
  if (name === VOUCHER) return 'voucher'
  return settings?.paymentKinds?.[name] || guessKind(name)
}
export const isCashPay = (settings, name) => payKind(settings, name) === 'cash'
