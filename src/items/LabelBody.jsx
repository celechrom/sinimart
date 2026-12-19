// One price tag as drawn on screen and on paper, and its barcode.
import { useRef, useEffect } from 'react'
import JsBarcode from 'jsbarcode'
import { isEan13, tagLayout, PT, secText } from './tagLayout'
import { money, fmtDate } from '../core/format'

export function Barcode({ code, height = 28, width = 1.4, fontSize = 10 }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!ref.current || !code) return
    try {
      JsBarcode(ref.current, code, {
        format: isEan13(code) ? 'EAN13' : 'CODE128',
        height,
        width,
        fontSize,
        margin: 0,
        background: 'transparent',
        displayValue: true,
      })
    } catch {
      ref.current.innerHTML = ''
    }
  }, [code, height, width, fontSize])
  return code ? <svg ref={ref} className="bc" /> : null
}

// one label's content (also used for on-screen preview)
export function LabelBody({ l, kind, s }) {
  const m = (n) => money(n, s)
  if (kind === 'sticker')
    return (
      <div className="lb lb-stk">
        <div className="lb-name1">{l.name}</div>
        <div className="lb-row">
          <b className="lb-p2">{l.price == null ? '' : m(l.promo?.price ?? l.price)}</b>
        </div>
        {l.code && <Barcode code={l.code} height={22} width={1.1} fontSize={8} />}
      </div>
    )
  return (
    <div className="lb lb-tag">
      {tagLayout(s)
        .filter((x) => x.show !== false)
        .map((sec) => {
          const base = {
            textAlign: sec.align || 'left',
            fontWeight: sec.bold === false ? 400 : undefined,
            alignSelf: 'stretch',
          }
          const band = sec.band ? { background: '#000', color: '#fff', padding: '0.4mm 1.2mm' } : {}
          if (sec.type === 'name')
            return (
              <div
                key={sec.id}
                className="lb-name"
                style={{ ...base, fontSize: PT.name[sec.size || 'm'] + 'pt', ...band }}
              >
                {l.name}
              </div>
            )
          if (sec.type === 'price')
            return l.promo && !l.promo.multi ? (
              <div
                key={sec.id}
                className="lb-promo"
                style={{
                  justifyContent: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                <span className="lb-was">{m(l.price)}</span>
                <b className="lb-p" style={{ fontSize: PT.price[sec.size || 'm'] + 'pt' }}>
                  {m(l.promo.price)}
                </b>
              </div>
            ) : (
              <b
                key={sec.id}
                className="lb-p"
                style={{
                  ...base,
                  fontSize: PT.price[sec.size || 'm'] + 'pt',
                  fontWeight: sec.bold === false ? 400 : 900,
                }}
              >
                {l.price == null ? '' : m(l.price)}
              </b>
            )
          if (sec.type === 'badge')
            return l.promo ? (
              <div
                key={sec.id}
                className="lb-badge"
                style={{
                  alignSelf: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                {l.promo.multi ? l.promo.label : 'PROMO'}
                {l.promoEnd ? ` · until ${fmtDate(l.promoEnd)}` : ''}
              </div>
            ) : null
          if (sec.type === 'extra')
            return l.extra ? (
              <div key={sec.id} className="lb-extra" style={{ ...base, fontSize: PT.text[sec.size || 'm'] + 'pt' }}>
                {l.extra}
              </div>
            ) : null
          if (sec.type === 'barcode')
            return l.code ? (
              <div
                key={sec.id}
                style={{
                  display: 'flex',
                  justifyContent: sec.align === 'center' ? 'center' : sec.align === 'right' ? 'flex-end' : 'flex-start',
                  marginTop: 'auto',
                }}
              >
                <Barcode code={l.code} height={18} width={1} fontSize={7} />
              </div>
            ) : null
          const t = secText(l, sec)
          return t ? (
            <div key={sec.id} style={{ ...base, fontSize: PT.text[sec.size || 'm'] + 'pt', lineHeight: 1.15, ...band }}>
              {t}
            </div>
          ) : null
        })}
    </div>
  )
}
