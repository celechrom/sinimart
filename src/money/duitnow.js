// DuitNow QR with the amount filled in.
// The shop's own static DuitNow QR (e.g. from Public Bank) is read once; for each
// sale the POS adds the amount (EMVCo tag 54) and a fresh checksum (tag 63), so the
// customer's banking app shows the amount already filled in. Payment still goes to
// the same account — the cashier confirms it as usual.
import qrcode from 'qrcode-generator'

// EMVCo TLV
export function parseEmv(str) {
  const out = []
  let i = 0
  const s = String(str || '')
  while (i + 4 <= s.length) {
    const id = s.slice(i, i + 2),
      len = Number(s.slice(i + 2, i + 4))
    if (!/^\d{2}$/.test(id) || isNaN(len)) return null
    const value = s.slice(i + 4, i + 4 + len)
    if (value.length !== len) return null
    out.push({ id, value })
    i += 4 + len
  }
  return i === s.length ? out : null
}
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v
export function crc16(str) {
  let crc = 0xffff
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8
    for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}
export function crcOk(str) {
  const s = String(str || '')
  if (s.length < 8 || s.slice(-8, -4) !== '6304') return false
  return crc16(s.slice(0, -4)) === s.slice(-4).toUpperCase()
}
// Read what's inside a DuitNow QR (for showing the owner before they turn it on)
export function describeQr(str) {
  const t = parseEmv(str)
  if (!t) return { ok: false, why: 'This is not a DuitNow / EMV payment QR' }
  const get = (id) => t.find((x) => x.id === id)?.value
  const merchantTags = t.filter((x) => Number(x.id) >= 26 && Number(x.id) <= 51)
  const acct = merchantTags.find((x) => /A0000006150001|DUITNOW/i.test(x.value)) || merchantTags[0]
  const isDuitnow = !!merchantTags.find((x) => /A0000006150001|DUITNOW/i.test(x.value))
  const sub = acct ? parseEmv(acct.value) || [] : []
  return {
    ok: crcOk(str) && !!acct,
    crc: crcOk(str),
    duitnow: isDuitnow,
    name: get('59') || '',
    city: get('60') || '',
    mcc: get('52') || '',
    currency: get('53'),
    country: get('58'),
    static: get('01') !== '12',
    hasAmount: !!get('54'),
    acquirer: sub.find((x) => x.id === '01')?.value || '',
    merchantId: sub.find((x) => x.id === '02')?.value || '',
    note:
      acct && !isDuitnow
        ? "Not marked as DuitNow (another bank's own QR) — test it with a banking app before using it"
        : '',
    why: !acct
      ? 'This QR has no payment account in it'
      : !crcOk(str)
        ? 'The QR checksum is wrong — scan the QR again'
        : '',
  }
}
// Same QR with this sale's amount
// poi '12' also marks the QR as dynamic (EMVCo: a QR that carries an amount); '11' leaves it as the bank made it
export function withAmount(str, amount, poi = '11') {
  const t = parseEmv(str)
  if (!t || !(amount > 0)) return str
  const body = t
    .filter((x) => x.id !== '63' && x.id !== '54')
    .map((x) => (poi === '12' && x.id === '01' ? { ...x, value: '12' } : x))
  const amt = { id: '54', value: Number(amount).toFixed(2) }
  // keep the usual order: tag 54 right after the currency (53)
  const at = body.findIndex((x) => Number(x.id) > 54)
  if (at < 0) body.push(amt)
  else body.splice(at, 0, amt)
  const s = body.map((x) => tlv(x.id, x.value)).join('') + '6304'
  return s + crc16(s)
}

// QR picture
export function qrSvg(text, size = 280) {
  const q = qrcode(0, 'M')
  q.addData(text)
  q.make()
  const n = q.getModuleCount(),
    cell = size / (n + 8)
  let path = ''
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (q.isDark(r, c))
        path += `M${((c + 4) * cell).toFixed(2)},${((r + 4) * cell).toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
}
export const qrDataUrl = (text, size) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qrSvg(text, size))

// Each shop has its own DuitNow QR (falls back to one QR for the whole business)
export function shopQr(db, storeId) {
  const st = db?.stores?.find((x) => x.id === storeId)
  if (st?.duitnowPayload || st?.duitnowQr) return { payload: st.duitnowPayload || null, image: st.duitnowQr || null }
  return { payload: db?.settings?.duitnowPayload || null, image: db?.settings?.duitnowQr || null }
}
// Is the sale amount put in the QR? On unless the owner switched it off (Settings → DuitNow QR).
export const qrAmountOn = (settings) => settings?.duitnowAmount !== false
// QR text with this sale's amount, if the amount feature is on
export function saleQrText(db, storeId, amount) {
  const q = shopQr(db, storeId)
  if (!q.payload || !qrAmountOn(db.settings) || !(amount > 0)) return null
  return withAmount(q.payload, amount, db.settings.duitnowPoi === '11' ? '11' : '12')
}
