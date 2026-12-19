// The document as a PDF file, made here without any library (phones that cannot open a print screen, e.g. an iPhone
// Home Screen app, share this file instead: Save to Files, Print, WhatsApp). Plain A4 text in Helvetica.
import { money, r2, fmtDate, fmtIso } from '../core/format'
import { KINDS, docSettings, docTotals, docTo } from './documents'

// Helvetica letter widths for characters 32 to 126, in 1/1000 of the type size
const W = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556,
  556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833,
  722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334,
  260, 334, 584,
]
const clean = (s) =>
  String(s ?? '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/ /g, ' ')
    .replace(/[^\x20-\x7e]/g, '?')
const width = (s, size, bold) => {
  let w = 0
  for (const c of s) w += W[c.charCodeAt(0) - 32] || 556
  return (w / 1000) * size * (bold ? 1.08 : 1)
}
const esc = (s) => s.replace(/[\\()]/g, '\\$&')
const wrap = (text, size, max, bold) => {
  const out = []
  for (const para of clean(text).split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      const t = line ? line + ' ' + word : word
      if (width(t, size, bold) <= max || !line) line = t
      else {
        out.push(line)
        line = word
      }
    }
    out.push(line)
  }
  return out
}

export function docPdfBytes(db, doc) {
  const s = db.settings,
    m = (n) => clean(money(n, s)),
    ds = docSettings(db),
    k = KINDS[doc.kind]
  const t = docTotals(db, doc),
    to = docTo(db, doc),
    shop = db.stores.find((x) => x.id === doc.storeId) || {}
  const PW = 595,
    PH = 842,
    L = 40,
    R = PW - 40
  const pages = [[]]
  let y = PH - 50
  const put = (x, size, text, { bold, right } = {}) => {
    const str = clean(text)
    const px = right ? x - width(str, size, bold) : x
    pages.at(-1).push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${px.toFixed(1)} ${y.toFixed(1)} Td (${esc(str)}) Tj ET`)
  }
  const rule = (x1, x2, w = 0.6) => pages.at(-1).push(`${w} w ${x1} ${y.toFixed(1)} m ${x2} ${y.toFixed(1)} l S`)
  const need = (h) => {
    if (y - h < 60) {
      pages.push([])
      y = PH - 50
    }
  }
  const block = (lines, size, opts = {}, gap = size + 3) => {
    for (const l of lines) {
      need(gap)
      put(opts.x ?? L, size, l, opts)
      y -= gap
    }
  }

  // head
  const top = y
  block(wrap(ds.company, 16, 300, true), 16, { bold: true }, 19)
  block([`Trade mark: ${ds.trade}`], 9, {}, 12)
  const reg = [ds.ssm && `Reg. no. ${ds.ssm}`, ds.sst && `SST no. ${ds.sst}`].filter(Boolean).join('  |  ')
  if (reg) block([reg], 9, {}, 12)
  block(
    wrap([shop.name, shop.address, shop.phone && 'Tel: ' + shop.phone].filter(Boolean).join('\n'), 9, 300),
    9,
    {},
    12,
  )
  const leftEnd = y
  y = top
  put(R, 20, k.name.toUpperCase(), { bold: true, right: true })
  y -= 20
  const meta = [
    ['No.', doc.no || '(new)'],
    ['Date', fmtDate(doc.date || doc.createdAt || Date.now())],
  ]
  if (doc.kind === 'quote' && doc.validUntil) meta.push(['Valid until', fmtIso(doc.validUntil)])
  if (doc.kind === 'invoice' && doc.dueDate) meta.push(['Due date', fmtIso(doc.dueDate)])
  if (doc.ref) meta.push(['Your ref.', doc.ref])
  for (const [a, b] of meta) {
    put(R - 110, 10, a)
    put(R, 10, b, { bold: true, right: true })
    y -= 14
  }
  y = Math.min(y, leftEnd) - 12
  rule(L, R, 1)
  y -= 16

  // to
  block([doc.kind === 'quote' ? 'QUOTATION FOR' : 'BILL TO'], 8, { bold: true }, 12)
  block([to.name], 11, { bold: true }, 14)
  block(
    wrap([to.company, to.address, to.phone && 'Tel: ' + to.phone, to.email].filter(Boolean).join('\n'), 10, 300),
    10,
    {},
    13,
  )
  y -= 8

  // lines
  const cNo = L,
    cItem = L + 24,
    cQty = 355,
    cPrice = 440,
    cAmt = R
  const head = () => {
    need(30)
    put(cNo, 9, '#', { bold: true })
    put(cItem, 9, 'Item', { bold: true })
    put(cQty, 9, 'Qty', { bold: true, right: true })
    put(cPrice, 9, 'Unit price', { bold: true, right: true })
    put(cAmt, 9, 'Amount', { bold: true, right: true })
    y -= 5
    rule(L, R, 1)
    y -= 13
  }
  head()
  t.lines.forEach((l, i) => {
    const name = wrap(l.name, 10, cQty - 60 - cItem)
    if (y - 13 * name.length < 60) {
      pages.push([])
      y = PH - 50
      head()
    }
    put(cNo, 10, String(i + 1))
    put(cQty, 10, String(l.qty), { right: true })
    put(cPrice, 10, m(l.price), { right: true })
    put(cAmt, 10, m(l.gross), { right: true })
    for (const n of name) {
      put(cItem, 10, n)
      y -= 13
    }
    y -= 3
    rule(L, R, 0.3)
    y -= 11
  })
  y -= 4

  // totals
  const sum = (a, b, bold) => {
    need(16)
    put(cPrice - 20, bold ? 12 : 10, a, { bold })
    put(cAmt, bold ? 12 : 10, b, { bold, right: true })
    y -= bold ? 18 : 14
  }
  sum('Subtotal', m(t.subtotal))
  if (t.discountTotal > 0) sum('Discount', '-' + m(t.discountTotal))
  for (const x of t.taxBreak) sum(`${clean(x.name)} ${x.rate}%${x.inclusive ? ' (included)' : ''}`, m(x.amount))
  rule(cPrice - 20, R, 1)
  y -= 14
  sum('Total', m(t.total), true)
  if (doc.paid > 0 && doc.kind === 'invoice') {
    sum('Paid', '-' + m(doc.paid))
    sum('Balance due', m(r2(t.total - doc.paid)), true)
  }
  y -= 8
  if (doc.status === 'paid') {
    block(['PAID'], 14, { bold: true }, 18)
  }
  if (doc.status === 'cancelled') {
    block(['CANCELLED'], 14, { bold: true }, 18)
  }

  // notes
  if (doc.notes) block(wrap(doc.notes, 10, R - L), 10, {}, 13)
  if (doc.kind !== 'quote' && (ds.bankAcc || ds.bankName)) {
    y -= 4
    block(['Payment'], 10, { bold: true }, 13)
    block(
      wrap(
        [
          [ds.bankName, ds.bankHolder].filter(Boolean).join(' - '),
          ds.bankAcc && 'Account ' + ds.bankAcc,
          `Please quote ${doc.no || 'the number above'} with your payment.`,
        ]
          .filter(Boolean)
          .join('\n'),
        10,
        R - L,
      ),
      10,
      {},
      13,
    )
  }
  if (doc.kind === 'quote') {
    y -= 4
    block([`Prices are valid until ${fmtIso(doc.validUntil) || 'the date above'}, subject to stock.`], 10, {}, 13)
  }
  y -= 10
  if (ds.footer) block(wrap(ds.footer, 9, R - L), 9, {}, 12)
  block(['This document is computer generated; no signature is needed.'], 8, {}, 11)

  // file
  const objs = []
  const add = (body) => {
    objs.push(body)
    return objs.length
  }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('') // pages, filled below
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  const kids = pages.map((p) => {
    const stream = p.join('\n')
    const c = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${c} 0 R >>`,
    )
  })
  objs[1] = `<< /Type /Pages /Kids [${kids.map((n) => n + ' 0 R').join(' ')}] /Count ${kids.length} >>`
  let out = '%PDF-1.4\n'
  const at = []
  objs.forEach((o, i) => {
    at.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 255)
}

// Share the PDF where the phone can (iPhone: Save to Files, Print, WhatsApp…); else it is downloaded. Returns false when not possible.
export async function shareDocPdf(db, doc, name) {
  const file = new File([docPdfBytes(db, doc)], name.replace(/[^\p{L}\p{N} ._-]/gu, '') + '.pdf', {
    type: 'application/pdf',
  })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name })
      return true
    } catch (e) {
      if (e?.name === 'AbortError') return true
    }
  }
  const url = URL.createObjectURL(file)
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
  return true
}
