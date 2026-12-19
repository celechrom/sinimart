// Promotion posters, drawn by code in one fixed Sini Mart style (not AI images):
// pick items + discount → poster pages (A4/A3/social) → print, save PNG or share,
// and optionally create the matching promotion so the tills charge the same price.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Plus, Trash2, Printer, Download, Share2, Sparkles, BadgePercent, AlertTriangle } from 'lucide-react'
import { money, r2, uid, isoDay, rightNow } from '../core/format'
import { Field, toast, printNode } from '../core/ui'
import { priceOf } from './catalog'
import { getImage } from '../core/images'
import { aiCall, aiReady } from '../ai/ai'
import { searchItems } from './catalog'
import { nameCase } from '../core/valid'

const ORANGE = '#c65000',
  BRIGHT = '#ff7518',
  YELLOW = '#ffd400',
  INK = '#1f1f1f'
const FONT =
  "'Arial Black','Arial Bold','Noto Sans SC','Noto Sans Arabic','Microsoft YaHei','PingFang SC',Arial,Helvetica,sans-serif"

export const POSTER_LANGS = { en: 'English', ms: 'Bahasa Melayu', zh: '中文 (Chinese)', ar: 'العربية (Arabic)' }
const L = {
  en: {
    was: 'Was',
    off: 'OFF',
    for: 'FOR',
    valid: 'Valid',
    to: 'to',
    stock: 'While stocks last',
    save: 'SAVE',
    heads: ['SUPER DEALS', 'PRICE DROP', 'CLEARANCE SALE', 'WEEKEND SPECIAL', 'BUY MORE, SAVE MORE'],
  },
  ms: {
    was: 'Dulu',
    off: 'DISKAUN',
    for: 'UNTUK',
    valid: 'Sah',
    to: 'hingga',
    stock: 'Selagi stok ada',
    save: 'JIMAT',
    heads: [
      'JIMAT HEBAT',
      'HARGA TURUN',
      'JUALAN PENGHABISAN STOK',
      'ISTIMEWA HUJUNG MINGGU',
      'BELI LEBIH, JIMAT LEBIH',
    ],
  },
  zh: {
    was: '原价',
    off: '折扣',
    for: '件',
    valid: '有效期',
    to: '至',
    stock: '售完即止',
    save: '省',
    heads: ['超值优惠', '特价', '清仓大甩卖', '周末特惠', '多买多省'],
  },
  ar: {
    was: 'كان',
    off: 'خصم',
    for: 'مقابل',
    valid: 'صالح من',
    to: 'إلى',
    stock: 'حتى نفاد الكمية',
    save: 'وفّر',
    heads: ['عروض رائعة', 'تخفيض الأسعار', 'تصفية المخزون', 'عرض نهاية الأسبوع', 'اشترِ أكثر ووفّر أكثر'],
  },
}
const SIZES = {
  a4p: { label: 'A4 portrait', w: 1000, h: 1414, page: 'A4 portrait' },
  a4l: { label: 'A4 landscape', w: 1414, h: 1000, page: 'A4 landscape' },
  a3p: { label: 'A3 portrait', w: 1000, h: 1414, page: 'A3 portrait' },
  sq: { label: 'Square (Facebook / Instagram)', w: 1080, h: 1080, page: null },
  story: { label: 'Phone story / WhatsApp status', w: 1080, h: 1920, page: null },
}
const GRID = { 1: [1, 1], 2: [1, 2], 4: [2, 2], 6: [2, 3] }
const gridFor = (n, w, h) => {
  const [c, r] = GRID[n] || [1, 1]
  return w > h ? [r, c] : [c, r]
}

// Text measuring (same browser fonts as the drawing)
let ctx
function textW(t, size, weight = 900) {
  ctx = ctx || document.createElement('canvas').getContext('2d')
  ctx.font = `${weight} ${size}px ${FONT}`
  return ctx.measureText(t).width
}
function fitSize(t, maxW, start, min = 10, weight = 900) {
  let s = start
  while (s > min && textW(t, s, weight) > maxW) s -= 2
  return s
}
function wrap(t, maxW, size, maxLines) {
  const cjk = /[　-鿿]/.test(t)
  const words = cjk ? [...t] : t.split(/\s+/)
  const lines = []
  let cur = ''
  for (const w of words) {
    const next = cur ? (cjk ? cur + w : cur + ' ' + w) : w
    if (textW(next, size, 800) <= maxW || !cur) cur = next
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > maxLines) return null
  return lines
}
function fitLines(t, maxW, start, maxLines, min = 12) {
  for (let s = start; s >= min; s -= 2) {
    const l = wrap(t, maxW, s, maxLines)
    if (l) return { lines: l, size: s }
  }
  return { lines: wrap(t, maxW, min, 99).slice(0, maxLines), size: min }
}
const rtl = (lang) => (lang === 'ar' ? { direction: 'rtl', unicodeBidi: 'embed' } : {})
const fmtD = (s) => {
  if (!s) return ''
  const [y, m, d] = s.split('-')
  return `${d}/${m}/${y}`
}

// One poster page
export function PosterPage({ spec, entries, pageNo, pages, svgRef }) {
  const { w, h } = SIZES[spec.size]
  const langs = spec.langs.length ? spec.langs : ['en'],
    lang = langs[0],
    T = L[lang],
    others = langs.slice(1)
  const headOf = (l) => (spec.heads?.[l] || '').trim() || L[l].heads[Math.max(0, spec.headIdx)] || L[l].heads[0]
  const pad = w * 0.04
  const extra = others.length + (spec.sub ? 1 : 0)
  const k = spec.size === 'story' ? 0.85 : 1
  const headH = h * k * (0.16 + 0.042 * extra),
    footH = h * (0.06 + 0.022 * Math.min(others.length, 1))
  const [cols, rows] = gridFor(spec.perPage, w, h)
  const gx = pad,
    gy = headH + pad * 0.8,
    gw = w - pad * 2,
    gh = h - headH - footH - pad * 1.6
  const gap = w * 0.025
  const cw = (gw - gap * (cols - 1)) / cols,
    ch = (gh - gap * (rows - 1)) / rows
  const head = headOf(lang)
  const headSize = fitSize(head, w - pad * 2, Math.min(h * 0.07 * k, headH * (extra ? 0.42 : 0.5)), 20)
  const lineSize = Math.min(h * 0.03 * k, ((headH - headSize * 1.6) / Math.max(extra, 1)) * 0.72)
  const logo = h * 0.024 * k,
    logoY = h * 0.018 * k
  const headY = extra
    ? logoY + logo * 1.6 + headSize * 0.95
    : Math.max(logoY + logo * 1.6 + headSize * 0.95, headH * 0.72)
  let ly = headY
  const lines = [
    ...others.map((l) => ({ l, t: headOf(l), c: YELLOW })),
    ...(spec.sub ? [{ l: lang, t: spec.sub, c: '#fff' }] : []),
  ].map((x) => {
    ly += lineSize * 1.3
    return { ...x, y: ly, size: fitSize(x.t, w - pad * 2, lineSize, 10, 800) }
  })
  const m = (n) => Number(n).toFixed(2)
  const dates =
    spec.start || spec.end ? `${T.valid} ${fmtD(spec.start)}${spec.end ? ` ${T.to} ${fmtD(spec.end)}` : ''}` : ''
  const foot = [dates, spec.shopText, T.stock].filter(Boolean).join('  •  ')
  const foot2 = others.map((l) => L[l].stock).join('  •  ')
  return (
    <svg
      ref={svgRef}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${w} ${h}`}
      width={w}
      height={h}
      style={{ width: '100%', height: 'auto', display: 'block', background: '#fff' }}
      fontFamily={FONT}
    >
      <defs>
        <linearGradient id={'hg' + pageNo} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={BRIGHT} />
          <stop offset="1" stopColor={ORANGE} />
        </linearGradient>
        <pattern id={'st' + pageNo} width="40" height="40" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
          <rect width="20" height="40" fill="#fff" opacity="0.07" />
        </pattern>
      </defs>
      <rect width={w} height={h} fill="#fffaf5" />
      {/* header */}
      <rect width={w} height={headH} fill={`url(#hg${pageNo})`} />
      <rect width={w} height={headH} fill={`url(#st${pageNo})`} />
      <rect
        x={pad}
        y={logoY}
        rx={logo * 0.7}
        width={textW('SINI MART', logo) + logo * 1.6}
        height={logo * 1.6}
        fill="#fff"
      />
      <text x={pad + logo * 0.8} y={logoY + logo * 1.18} fontSize={logo} fontWeight="900" fill={ORANGE}>
        SINI MART
      </text>
      {pages > 1 && (
        <text x={w - pad} y={logoY + logo * 1.2} fontSize={logo} fill="#fff" textAnchor="end" opacity="0.85">
          {pageNo}/{pages}
        </text>
      )}
      <text x={w / 2} y={headY} fontSize={headSize} fontWeight="900" fill="#fff" textAnchor="middle" style={rtl(lang)}>
        {head}
      </text>
      {lines.map((x, i) => (
        <text
          key={i}
          x={w / 2}
          y={x.y}
          fontSize={x.size}
          fontWeight="800"
          fill={x.c}
          textAnchor="middle"
          style={rtl(x.l)}
        >
          {x.t}
        </text>
      ))}
      {/* item cards */}
      {entries.map((e, i) => {
        const c = i % cols,
          r = Math.floor(i / cols)
        return (
          <Card
            key={e.it.id}
            e={e}
            x={gx + c * (cw + gap)}
            y={gy + r * (ch + gap)}
            w={cw}
            h={ch}
            T={T}
            lang={lang}
            m={m}
          />
        )
      })}
      {/* footer */}
      <rect y={h - footH} width={w} height={footH} fill={INK} />
      <text
        x={w / 2}
        y={h - footH / 2 + (foot2 ? -footH * 0.08 : footH * 0.12)}
        fontSize={fitSize(foot, w - pad * 2, footH * 0.32, 10, 700)}
        fontWeight="700"
        fill="#fff"
        textAnchor="middle"
        style={rtl(lang)}
      >
        {foot}
      </text>
      {foot2 && (
        <text
          x={w / 2}
          y={h - footH / 2 + footH * 0.3}
          fontSize={footH * 0.22}
          fontWeight="700"
          fill={YELLOW}
          textAnchor="middle"
          style={{}}
        >
          {foot2}
        </text>
      )}
    </svg>
  )
}

function Card({ e, x, y, w, h, T, lang, m }) {
  const p = w * 0.06
  const img = e.img
  const imgH = img ? h * 0.42 : 0
  const badgeR = Math.min(w, h) * 0.15
  const priceH = h * (img ? 0.3 : 0.36)
  const top0 = y + p + imgH + (img ? p * 0.6 : badgeR * 1.1)
  const nameH = y + h - p - priceH - top0
  const nm = fitLines(
    e.it.name,
    w - p * 2,
    Math.min(h * (img ? 0.085 : 0.12), w * 0.11),
    Math.max(1, Math.min(3, Math.floor(nameH / (h * 0.06)))),
    12,
  )
  // without a photo, the name sits in the middle of the free space
  const nameTop = img ? top0 : top0 + Math.max(0, (nameH - nm.lines.length * nm.size * 1.15) / 2)
  const multi = e.kind === 'multi'
  const big = multi ? m(e.promoPrice) : m(e.newPrice)
  const [rm, dec] = big.split('.')
  const bigSize = fitSize(rm + '.' + dec + 'RM ', w - p * 2, priceH * 0.78, 14)
  const py = y + h - p - priceH * 0.12
  const badge = e.kind === 'pct' ? `-${e.value}%` : e.kind === 'price' ? `${T.save}` : `${e.qty} ${T.for}`
  const badge2 =
    e.kind === 'price' ? `RM${m(e.oldPrice - e.newPrice)}` : e.kind === 'pct' ? T.off : `RM${m(e.promoPrice)}`
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={w * 0.04} fill="#fff" stroke="#f0d9c8" strokeWidth="3" />
      {img && (
        <image href={img} x={x + p} y={y + p} width={w - p * 2} height={imgH} preserveAspectRatio="xMidYMid meet" />
      )}
      {nm.lines.map((l, i) => (
        <text key={i} x={x + p} y={nameTop + nm.size * (i * 1.15 + 0.9)} fontSize={nm.size} fontWeight="800" fill={INK}>
          {l}
        </text>
      ))}
      {!multi && (
        <g>
          <text x={x + p} y={py - bigSize * 0.98} fontSize={bigSize * 0.3} fontWeight="700" fill="#777">
            {T.was} RM {m(e.oldPrice)}
          </text>
          <line
            x1={x + p + textW(T.was + ' ', bigSize * 0.3, 700)}
            x2={x + p + textW(`${T.was} RM ${m(e.oldPrice)}`, bigSize * 0.3, 700)}
            y1={py - bigSize * 1.08}
            y2={py - bigSize * 1.08}
            stroke="#d32f2f"
            strokeWidth={Math.max(2, bigSize * 0.03)}
          />
        </g>
      )}
      {multi && (
        <text x={x + p} y={py - bigSize * 0.98} fontSize={bigSize * 0.34} fontWeight="900" fill={INK}>
          {e.qty} {T.for}
        </text>
      )}
      <text x={x + p} y={py} fontWeight="900" fill={ORANGE}>
        <tspan fontSize={bigSize * 0.38}>RM </tspan>
        <tspan fontSize={bigSize}>{rm}</tspan>
        <tspan fontSize={bigSize * 0.55}>.{dec}</tspan>
      </text>
      <g transform={`translate(${x + w - badgeR * 0.95}, ${y + badgeR * 0.95}) rotate(-12)`}>
        <circle r={badgeR} fill={YELLOW} stroke={ORANGE} strokeWidth={badgeR * 0.06} />
        <text
          y={badgeR * 0.05}
          fontSize={fitSize(badge, badgeR * 1.6, badgeR * 0.62, 10)}
          fontWeight="900"
          fill="#b71c1c"
          textAnchor="middle"
          style={rtl(lang)}
        >
          {badge}
        </text>
        <text
          y={badgeR * 0.48}
          fontSize={fitSize(badge2, badgeR * 1.4, badgeR * 0.3, 8)}
          fontWeight="900"
          fill="#b71c1c"
          textAnchor="middle"
          style={rtl(lang)}
        >
          {badge2}
        </text>
      </g>
    </g>
  )
}

// Export helpers
async function svgToPng(svg, scale = 2) {
  const { width, height } = svg.viewBox.baseVal
  const xml = new XMLSerializer().serializeToString(svg)
  const url = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml' }))
  try {
    const im = new Image()
    im.src = url
    await im.decode()
    const c = document.createElement('canvas')
    c.width = width * scale
    c.height = height * scale
    const g = c.getContext('2d')
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(im, 0, 0, c.width, c.height)
    return await new Promise((res) => c.toBlob(res, 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}

// The screen
export function Posters({ db, setDb, cloud }) {
  const s = db.settings
  const today = isoDay(new Date(rightNow())),
    week = isoDay(new Date(rightNow() + 6 * 86400000))
  const [spec, setSpec] = useState({
    size: 'a4p',
    perPage: 4,
    langs: ['ms'],
    split: false,
    headIdx: 0,
    heads: {},
    sub: '',
    start: today,
    end: week,
    kind: 'pct',
    value: 20,
    qty: 2,
    shops: db.stores.map((x) => x.id),
    promo: true,
  })
  const [list, setList] = useState([]) // { id, kind?, value?, qty? }
  const [q, setQ] = useState('')
  const [imgs, setImgs] = useState({})
  const [ideas, setIdeas] = useState(null)
  const refs = useRef([])
  const set = (patch) => setSpec((x) => ({ ...x, ...patch }))
  const items = useMemo(() => Object.fromEntries(db.items.map((i) => [i.id, i])), [db.items])
  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (t.length < 2) return []
    return searchItems(
      db.items.filter((i) => !i.hasVariants),
      t,
      12,
    )
  }, [q, db.items])
  const shop0 = spec.shops[0] || db.stores[0]?.id
  useEffect(() => {
    let alive = true
    ;(async () => {
      const out = {}
      for (const r of list) {
        const it = items[r.id]
        if (it?.image && !(it.image in imgs)) out[it.image] = await getImage(it.image).catch(() => null)
      }
      if (alive && Object.keys(out).length) setImgs((x) => ({ ...x, ...out }))
    })()
    return () => {
      alive = false
    }
  }, [list]) // eslint-disable-line

  const entries = list
    .map((r) => {
      const it = items[r.id]
      if (!it) return null
      const kind = r.kind || spec.kind,
        value = Number(r.value ?? spec.value) || 0,
        qty = Number(r.qty ?? spec.qty) || 2
      const oldPrice = Number(priceOf(it, shop0)) || 0
      const differs = spec.shops.some((id) => Number(priceOf(it, id)) !== oldPrice)
      const newPrice = kind === 'pct' ? r2(oldPrice * (1 - value / 100)) : kind === 'price' ? r2(value) : oldPrice
      return {
        it,
        kind: kind === 'multi' ? 'multi' : kind,
        value,
        qty,
        oldPrice,
        newPrice,
        promoPrice: kind === 'multi' ? r2(value) : newPrice,
        differs,
        img: it.image ? imgs[it.image] : null,
        bad: kind !== 'multi' && (newPrice <= 0 || newPrice >= oldPrice),
      }
    })
    .filter(Boolean)
  const groups = []
  for (let i = 0; i < entries.length; i += spec.perPage) groups.push(entries.slice(i, i + spec.perPage))
  const langSets = spec.split ? spec.langs.map((l) => [l]) : [spec.langs]
  const pages = langSets.flatMap((ls) =>
    groups.map((g, i) => ({ langs: ls, entries: g, no: i + 1, of: groups.length })),
  )
  const shopText =
    spec.shops.length === db.stores.length
      ? ''
      : spec.shops
          .map((id) => db.stores.find((x) => x.id === id)?.name)
          .filter(Boolean)
          .join(', ')
  const full = { ...spec, shopText }

  const add = (it) => {
    if (!list.some((x) => x.id === it.id)) setList([...list, { id: it.id }])
    setQ('')
  }
  const setRow = (id, patch) => setList(list.map((x) => (x.id === id ? { ...x, ...patch } : x)))
  const makePromos = () => {
    setDb((d) => {
      d.promotions = d.promotions || []
      for (const e of entries) {
        if (e.bad) continue
        const base = {
          id: uid('pr_'),
          name: nameCase(d, `POSTER ${e.it.name}`).slice(0, 40),
          itemIds: [e.it.id],
          categoryIds: [],
          start: spec.start,
          end: spec.end,
          days: [],
          storeIds: spec.shops.length === d.stores.length ? [] : [...spec.shops],
          memberOnly: false,
          active: true,
          fromPoster: true,
        }
        d.promotions.push(
          e.kind === 'pct'
            ? { ...base, type: 'percent', percent: e.value }
            : e.kind === 'price'
              ? { ...base, type: 'price', price: e.newPrice }
              : { ...base, type: 'multibuy', qty: e.qty, price: e.promoPrice },
        )
      }
      return d
    })
  }
  const check = () => {
    if (!entries.length) {
      toast('Add items first')
      return false
    }
    if (entries.some((e) => e.bad)) {
      toast('A promo price is not below the normal price — fix the red rows')
      return false
    }
    return true
  }
  const done = () => {
    if (spec.promo) {
      makePromos()
      toast('Promotion created — the tills will charge these prices')
    }
  }
  const print = () => {
    if (!check()) return
    const pg = SIZES[spec.size].page || 'A4 portrait'
    printNode(
      <div className="poster-print">
        <style>{`@page { size: ${pg}; margin: 0 }`}</style>
        {pages.map((p, i) => (
          <div key={i} className="poster-sheet">
            <PosterPage spec={{ ...full, langs: p.langs }} entries={p.entries} pageNo={p.no} pages={p.of} />
          </div>
        ))}
      </div>,
    )
    done()
  }
  const pngs = async () => {
    const out = []
    for (let i = 0; i < pages.length; i++)
      out.push(
        new File([await svgToPng(refs.current[i])], `sinimart-poster-${pages[i].langs.join('-')}-${pages[i].no}.png`, {
          type: 'image/png',
        }),
      )
    return out
  }
  const [making, setMaking] = useState(false)
  const makePictures = async (then) => {
    if (making || !check()) return
    setMaking(true)
    try {
      await then(await pngs())
    } catch (e) {
      if (e?.name !== 'AbortError') toast('Could not make the poster picture: ' + (e?.message || e))
    } finally {
      // AbortError: the share sheet was closed
      setMaking(false)
    }
  }
  const save = () =>
    makePictures((files) => {
      for (const f of files) {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(f)
        a.download = f.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 2000)
      }
      toast(`${files.length} picture${files.length === 1 ? '' : 's'} saved`)
      done()
    })
  const share = () =>
    makePictures(async (files) => {
      await navigator.share({ files, title: 'Sini Mart' })
      done()
    })
  const suggest = async () => {
    setIdeas('…')
    try {
      const r = await aiCall(cloud, 'headline', {
        langs: spec.langs,
        items: entries.map((e) => e.it.name),
        discount:
          spec.kind === 'pct'
            ? `${spec.value}% off`
            : spec.kind === 'multi'
              ? `${spec.qty} for RM${spec.value}`
              : 'special prices',
      })
      setIdeas(r.options || [])
    } catch (e) {
      setIdeas(null)
      toast(e.message)
    }
  }
  const T = L[spec.langs[0] || 'en']
  const toggleLang = (l) => {
    const on = spec.langs.includes(l)
    if (on && spec.langs.length === 1) return
    set({ langs: on ? spec.langs.filter((x) => x !== l) : [...spec.langs, l] })
  }
  return (
    <div className="posters">
      <div className="poster-form">
        <div className="card card-pad">
          <h4>
            <BadgePercent size={16} /> 1. Items on the poster
          </h4>
          <div className="row" style={{ position: 'relative' }}>
            <Search size={16} className="muted" />
            <input
              className="input grow"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search item name or scan barcode…"
              aria-label="Search items"
            />
          </div>
          {results.length > 0 && (
            <div className="poster-results">
              {results.map((it) => (
                <button
                  key={it.id}
                  className="list-item"
                  style={{ width: '100%', border: 0, background: 'none', textAlign: 'left' }}
                  onClick={() => add(it)}
                >
                  <Plus size={14} />
                  <span className="grow">{it.name}</span>
                  <span className="muted">{money(priceOf(it, shop0), s)}</span>
                </button>
              ))}
            </div>
          )}
          {entries.map((e) => (
            <div key={e.it.id} className="poster-row" style={e.bad ? { borderColor: 'var(--danger)' } : undefined}>
              <div className="grow">
                <b className="small">{e.it.name}</b>
                <div className="small muted">
                  {money(e.oldPrice, s)} →{' '}
                  <b style={{ color: e.bad ? 'var(--danger)' : 'var(--ok)' }}>
                    {e.kind === 'multi' ? `${e.qty} for ${money(e.promoPrice, s)}` : money(e.newPrice, s)}
                  </b>
                  {e.differs && (
                    <span title="Price differs between the chosen shops">
                      {' '}
                      <AlertTriangle size={12} aria-hidden="true" /> shop prices differ
                    </span>
                  )}
                </div>
              </div>
              <select
                className="input sm"
                aria-label="Discount type"
                value={list.find((x) => x.id === e.it.id).kind || ''}
                onChange={(ev) => setRow(e.it.id, { kind: ev.target.value || undefined })}
              >
                <option value="">Same as all</option>
                <option value="pct">% off</option>
                <option value="price">New price</option>
                <option value="multi">Buy N for RM</option>
              </select>
              {list.find((x) => x.id === e.it.id).kind && (
                <input
                  className="input sm"
                  style={{ width: 80 }}
                  type="number"
                  step="0.01"
                  aria-label="Value"
                  value={list.find((x) => x.id === e.it.id).value ?? ''}
                  onChange={(ev) => setRow(e.it.id, { value: ev.target.value })}
                />
              )}
              <button
                className="iconbtn"
                aria-label="Remove"
                onClick={() => setList(list.filter((x) => x.id !== e.it.id))}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
        <div className="card card-pad">
          <h4>2. Discount</h4>
          <div className="seg" style={{ marginBottom: 10 }}>
            {[
              ['pct', '% off'],
              ['price', 'New price (each item)'],
              ['multi', 'Buy N for RM'],
            ].map(([k, l]) => (
              <button key={k} className={spec.kind === k ? 'on' : ''} onClick={() => set({ kind: k })}>
                {l}
              </button>
            ))}
          </div>
          <div className="grid2">
            {spec.kind === 'pct' && (
              <Field label="Discount %">
                <input
                  className="input"
                  type="number"
                  value={spec.value}
                  onChange={(e) => set({ value: e.target.value })}
                />
              </Field>
            )}
            {spec.kind === 'multi' && (
              <>
                <Field label="How many">
                  <input
                    className="input"
                    type="number"
                    value={spec.qty}
                    onChange={(e) => set({ qty: e.target.value })}
                  />
                </Field>
                <Field label="For RM">
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    value={spec.value}
                    onChange={(e) => set({ value: e.target.value })}
                  />
                </Field>
              </>
            )}
            {spec.kind === 'price' && (
              <div className="small muted">Set each item's new price in the list above (choose "New price").</div>
            )}
            <Field label="From">
              <input
                className="input"
                type="date"
                value={spec.start}
                onChange={(e) => set({ start: e.target.value })}
              />
            </Field>
            <Field label="Until">
              <input className="input" type="date" value={spec.end} onChange={(e) => set({ end: e.target.value })} />
            </Field>
          </div>
          <div className="small" style={{ margin: '6px 0' }}>
            Shops:{' '}
            {db.stores.map((st) => (
              <label key={st.id} className="tick" style={{ marginRight: 12, whiteSpace: 'nowrap' }}>
                <input
                  type="checkbox"
                  checked={spec.shops.includes(st.id)}
                  onChange={(e) =>
                    set({ shops: e.target.checked ? [...spec.shops, st.id] : spec.shops.filter((x) => x !== st.id) })
                  }
                />{' '}
                {st.name}
              </label>
            ))}
          </div>
          <label className="small tick">
            <input type="checkbox" checked={spec.promo} onChange={(e) => set({ promo: e.target.checked })} /> Also
            create the promotion, so the tills charge these prices (when you print, save or share)
          </label>
        </div>
        <div className="card card-pad">
          <h4>3. Look</h4>
          <div className="grid2">
            <Field label="Size">
              <select className="input" value={spec.size} onChange={(e) => set({ size: e.target.value })}>
                {Object.entries(SIZES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Items per poster">
              <select className="input" value={spec.perPage} onChange={(e) => set({ perPage: Number(e.target.value) })}>
                {[1, 2, 4, 6].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </Field>
          </div>
          <div className="small" style={{ fontWeight: 600, margin: '6px 0 4px' }}>
            Languages (the first ticked is the big headline)
          </div>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {Object.entries(POSTER_LANGS).map(([k, v]) => (
              <button
                key={k}
                className={'chip' + (spec.langs.includes(k) ? ' on' : '')}
                aria-pressed={spec.langs.includes(k)}
                onClick={() => toggleLang(k)}
              >
                {spec.langs.includes(k) ? `${spec.langs.indexOf(k) + 1}. ` : ''}
                {v}
              </button>
            ))}
          </div>
          {spec.langs.length > 1 && (
            <div className="seg" style={{ margin: '8px 0' }}>
              <button className={!spec.split ? 'on' : ''} onClick={() => set({ split: false })}>
                All on one poster
              </button>
              <button className={spec.split ? 'on' : ''} onClick={() => set({ split: true })}>
                One poster per language
              </button>
            </div>
          )}
          <Field label="Headline">
            <select
              className="input"
              value={spec.headIdx}
              onChange={(e) => set({ headIdx: Number(e.target.value), heads: {} })}
            >
              {T.heads.map((x, i) => (
                <option key={i} value={i}>
                  {spec.langs.map((l) => L[l].heads[i]).join(' / ')}
                </option>
              ))}
              <option value={-1}>Type my own…</option>
            </select>
          </Field>
          {spec.headIdx === -1 &&
            spec.langs.map((l) => (
              <Field key={l} label={`Headline — ${POSTER_LANGS[l]}`}>
                <input
                  className="input"
                  value={spec.heads[l] || ''}
                  onChange={(e) => set({ heads: { ...spec.heads, [l]: e.target.value } })}
                  style={l === 'ar' ? { direction: 'rtl' } : undefined}
                />
              </Field>
            ))}
          <Field label="Small line under it (optional)">
            <input className="input" value={spec.sub} onChange={(e) => set({ sub: e.target.value })} />
          </Field>
          <button className="btn" disabled={!entries.length || ideas === '…' || !aiReady(cloud)} onClick={suggest}>
            <Sparkles size={16} />
            {ideas === '…' ? 'Thinking…' : 'Headline ideas (AI)'}
          </button>
          {Array.isArray(ideas) && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {ideas.map((o, i) => (
                <button
                  key={i}
                  className="chip"
                  onClick={() =>
                    set({ headIdx: -1, heads: Object.fromEntries(spec.langs.map((l) => [l, o.texts?.[l] || ''])) })
                  }
                >
                  {spec.langs
                    .map((l) => o.texts?.[l])
                    .filter(Boolean)
                    .join(' / ')}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="poster-preview">
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className="btn primary" onClick={print}>
            <Printer size={16} />
            PRINT
          </button>
          <button className="btn" disabled={making} onClick={save}>
            <Download size={16} />
            {making ? 'Making picture…' : 'Save picture'}
          </button>
          {typeof navigator !== 'undefined' && navigator.share && (
            <button className="btn" disabled={making} onClick={share}>
              <Share2 size={16} />
              Share (WhatsApp…)
            </button>
          )}
          <span className="small muted">
            {pages.length} page{pages.length === 1 ? '' : 's'}
          </span>
        </div>
        {entries.some((e) => e.differs) && (
          <div className="rv-warn">
            <AlertTriangle size={16} />
            Some items have different prices in the chosen shops. The poster shows{' '}
            {db.stores.find((x) => x.id === shop0)?.name}'s price — make one poster per shop for those.
          </div>
        )}
        {!entries.length && (
          <div className="card card-pad empty">Search and add items on the left — the poster appears here.</div>
        )}
        {pages.map((p, i) => (
          <div key={i} className="card poster-sheet-view">
            <PosterPage
              spec={{ ...full, langs: p.langs }}
              entries={p.entries}
              pageNo={p.no}
              pages={p.of}
              svgRef={(el) => {
                refs.current[i] = el
              }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}
