// A price tag drawn dot by dot for a label printer.
import { money } from '../core/format'
import JsBarcode from 'jsbarcode'
import { isEan13, PX, secText, tagLayout } from './tagLayout'

// Draw one label as a 1-bit image for receipt printers (203 dpi ≈ 8 dots/mm)
// dpi: 203 (8 dots/mm), 300 (12 dots/mm) or 600 (24 dots/mm). The design is laid out in 8-dots/mm units and drawn k times finer.
export async function rasterLabel(l, kind, sz, s, dpi = 203) {
  const k = dpi / 203
  const W = Math.round((sz.w * 8) / 8) * 8,
    H = Math.round(sz.h * 8)
  const PW = Math.ceil((sz.w * 8 * k) / 8) * 8,
    PH = Math.round(sz.h * 8 * k)
  const c = document.createElement('canvas')
  c.width = PW
  c.height = PH
  const g = c.getContext('2d')
  g.fillStyle = '#fff'
  g.fillRect(0, 0, PW, PH)
  g.scale(k, k)
  g.fillStyle = '#000'
  const font = (px, w = 700) => `${w} ${px}px Arial, sans-serif`
  const wrap = (t, px, maxW, maxLines) => {
    g.font = font(px)
    const words = t.split(' ')
    const lines = []
    let cur = ''
    for (const w of words) {
      const n = cur ? cur + ' ' + w : w
      if (g.measureText(n).width > maxW && cur) {
        lines.push(cur)
        cur = w
      } else cur = n
    }
    if (cur) lines.push(cur)
    return lines.slice(0, maxLines)
  }
  let y = 26
  if (kind === 'sticker') {
    for (const ln of wrap(l.name, 24, W - 8, 1)) {
      g.font = font(24)
      g.fillText(ln, 4, y)
      y += 28
    }
    const price = l.promo && !l.promo.multi ? l.promo.price : l.price
    if (price != null) {
      g.font = font(40, 900)
      g.fillText(money(price, s), 4, y + 36)
      y += 44
    }
    if (l.promo) {
      g.font = font(20)
      g.fillText(l.promo.multi ? l.promo.label : `PROMO (was ${money(l.price, s)})`, 4, y + 14)
      y += 22
    }
  } else {
    const X = (txt, al) => {
      const w = g.measureText(txt).width
      return al === 'center' ? Math.max(2, (W - w) / 2) : al === 'right' ? Math.max(2, W - w - 4) : 4
    }
    // barcode picture (drawn at the printer's real resolution so the bars stay crisp)
    let bcImg = null
    if (l.code) {
      const bc = document.createElement('canvas')
      try {
        JsBarcode(bc, l.code, {
          format: isEan13(l.code) ? 'EAN13' : 'CODE128',
          height: Math.round(36 * k),
          width: Math.max(2, Math.round(2 * k)),
          fontSize: Math.round(18 * k),
          fontOptions: 'bold',
          textMargin: Math.round(2 * k),
          margin: 0,
        })
        bcImg = bc
      } catch {
        /* */
      }
    }
    // draws one section at y, or only measures it (dry); returns its height
    const put = (sec, y0, dry) => {
      const al = sec.align || 'left',
        sz2 = sec.size || 'm',
        w = sec.bold === false ? 400 : 700
      let y1 = y0
      if (sec.type === 'name') {
        for (const ln of wrap(l.name, PX.name[sz2], W - 8, 2)) {
          if (!dry) {
            g.font = font(PX.name[sz2], w)
            if (sec.band) {
              g.fillRect(0, y1 - PX.name[sz2] + 2, W, PX.name[sz2] + 6)
              g.fillStyle = '#fff'
            }
            g.fillText(ln, X(ln, al), y1)
            g.fillStyle = '#000'
          }
          y1 += PX.name[sz2] + 4
        }
      } else if (sec.type === 'price') {
        const price = l.promo && !l.promo.multi ? l.promo.price : l.price
        if (price != null) {
          if (!dry) {
            g.font = font(PX.price[sz2], sec.bold === false ? 400 : 900)
            const t = money(price, s)
            g.fillText(t, X(t, al), y1 + PX.price[sz2] * 0.9)
          }
          y1 += PX.price[sz2] + 4
        }
      } else if (sec.type === 'badge') {
        if (l.promo) {
          if (!dry) {
            g.font = font(20)
            const t = l.promo.multi ? l.promo.label : `PROMO (was ${money(l.price, s)})`
            g.fillText(t, X(t, al), y1 + 14)
          }
          y1 += 22
        }
      } else if (sec.type === 'extra') {
        if (l.extra) {
          if (!dry) {
            g.font = font(PX.text[sz2], 400)
            g.fillText(l.extra, X(l.extra, al), y1 + 14)
          }
          y1 += PX.text[sz2] + 6
        }
      } else if (sec.type === 'barcode') {
        if (bcImg) {
          const bw = Math.min(bcImg.width / k, W - 8),
            bh = (bcImg.height / k) * (bw / (bcImg.width / k))
          if (!dry) {
            const bx = al === 'center' ? (W - bw) / 2 : al === 'right' ? W - bw - 4 : 4
            g.drawImage(bcImg, bx, y1, bw, bh)
          }
          y1 += bh + 4
        }
      } else {
        const t = secText(l, sec)
        if (t) {
          if (!dry) {
            g.font = font(PX.text[sz2], w)
            if (sec.band) {
              g.fillRect(0, y1, W, PX.text[sz2] + 6)
              g.fillStyle = '#fff'
            }
            g.fillText(t, X(t, al), y1 + PX.text[sz2])
            g.fillStyle = '#000'
          }
          y1 += PX.text[sz2] + 6
        }
      }
      return y1 - y0
    }
    const secs = tagLayout(s).filter((x) => x.show !== false)
    const bi = secs.findIndex((x) => x.type === 'barcode')
    const head = bi < 0 ? secs : secs.slice(0, bi),
      tail = bi < 0 ? [] : secs.slice(bi)
    for (const sec of head) y += put(sec, y, false)
    // the barcode and everything under it sit at the bottom of the tag, like the preview
    let th = 0
    for (const sec of tail) th += put(sec, 0, true)
    y = Math.max(y, H - th - 2)
    for (const sec of tail) y += put(sec, y, false)
  }
  if (kind === 'sticker' && l.code) {
    const bc = document.createElement('canvas')
    try {
      JsBarcode(bc, l.code, {
        format: isEan13(l.code) ? 'EAN13' : 'CODE128',
        height: Math.round(40 * k),
        width: Math.max(2, Math.round(2 * k)),
        fontSize: Math.round(18 * k),
        fontOptions: 'bold',
        margin: 0,
      })
      const bw = Math.min(bc.width / k, W),
        bh = Math.min(bc.height / k, H - y - 2)
      if (bh > 30) g.drawImage(bc, W - bw - 4, H - bh - 2, bw, bh)
    } catch {
      /* */
    }
  }
  const img = g.getImageData(0, 0, PW, PH).data
  const wBytes = PW / 8,
    bits = new Uint8Array(wBytes * PH)
  for (let yy = 0; yy < PH; yy++)
    for (let x = 0; x < PW; x++) {
      const i = (yy * PW + x) * 4
      if (img[i] < 140) bits[yy * wBytes + (x >> 3)] |= 0x80 >> (x & 7)
    }
  return { bits, wBytes, h: PH }
}
