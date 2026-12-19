// Festive looks for the customer display (second screen).
// A theme only changes colours, greetings, a few floating symbols and an optional promo line.
// Totals, change and the DuitNow QR keep their normal size and contrast in every theme.
//
// SCHEDULE: moon-sighted dates move every year, so they are listed per year below (approximate:
// check them against the official gazette each year, then edit WINDOWS). The first matching
// window wins, so put the more specific ones first. Fixed-date themes (Christmas, Merdeka) repeat every year.
// Staff can always force a theme or switch themes off in Back Office → Printer & display.
import { readJson, writeJson } from '../core/device.js'

export const THEMES = {
  christmas: {
    name: 'Christmas & New Year',
    main: '#b3202a',
    dark: '#8f1820',
    soft: '#fff5f3',
    accent: '#1f7a3d',
    glyphs: ['❄', '🎄', '⭐', '❄', '🎁'],
    hello: [
      { lang: 'en', hello: 'Merry Christmas!', sub: 'Wishing you joy at Sini Mart' },
      { lang: 'ms', hello: 'Selamat Hari Natal!', sub: 'Selamat datang ke Sini Mart' },
      { lang: 'zh', hello: '圣诞快乐！', sub: '欢迎来到 Sini Mart' },
    ],
    thanks: 'Merry Christmas!',
    badge: 'Merry Christmas',
    // 27 Dec – 2 Jan swaps to the New Year wording (same colours)
    variants: [
      {
        from: [12, 27],
        to: [1, 2],
        hello: [
          { lang: 'en', hello: 'Happy New Year!', sub: 'Thank you for shopping with us' },
          { lang: 'ms', hello: 'Selamat Tahun Baharu!', sub: 'Selamat datang ke Sini Mart' },
          { lang: 'zh', hello: '新年快乐！', sub: '欢迎来到 Sini Mart' },
        ],
        thanks: 'Happy New Year!',
        badge: 'Happy New Year',
        glyphs: ['✨', '🎆', '⭐', '✨', '🎉'],
      },
    ],
  },
  cny: {
    name: 'Chinese New Year',
    main: '#c8102e',
    dark: '#9e0c24',
    soft: '#fff4ef',
    accent: '#d4a017',
    glyphs: ['🏮', '🧧', '✨', '🏮', '🐐'],
    hello: [
      { lang: 'zh', hello: '恭喜发财！', sub: '欢迎光临 Sini Mart' },
      { lang: 'en', hello: 'Happy Chinese New Year!', sub: 'Wishing you prosperity' },
      { lang: 'ms', hello: 'Selamat Tahun Baru Cina!', sub: 'Gong Xi Fa Cai' },
    ],
    thanks: '谢谢惠顾 · Gong Xi Fa Cai!',
    badge: 'Gong Xi Fa Cai · 恭喜发财',
  },
  ramadan: {
    name: 'Ramadan',
    main: '#1b5e47',
    dark: '#134234',
    soft: '#f3f8f4',
    accent: '#c9a227',
    glyphs: ['☪', '✨', '🌙', '✨', '⭐'],
    hello: [
      { lang: 'ms', hello: 'Selamat Berpuasa!', sub: 'Ramadan Kareem dari Sini Mart' },
      { lang: 'ar', dir: 'rtl', hello: 'رمضان كريم', sub: 'مرحباً بكم في سيني مارت' },
      { lang: 'en', hello: 'Ramadan Kareem!', sub: 'Welcome to Sini Mart' },
    ],
    thanks: 'Ramadan Kareem!',
    badge: 'Ramadan Kareem',
  },
  raya: {
    name: 'Hari Raya Aidilfitri',
    main: '#0f6b3a',
    dark: '#0a4f2a',
    soft: '#f4faf2',
    accent: '#d4a017',
    glyphs: ['🌙', '✨', '⭐', '🏮', '✨'],
    hello: [
      { lang: 'ms', hello: 'Selamat Hari Raya!', sub: 'Maaf zahir dan batin' },
      { lang: 'en', hello: 'Eid Mubarak!', sub: 'Welcome to Sini Mart' },
      { lang: 'ar', dir: 'rtl', hello: 'عيد مبارك', sub: 'مرحباً بكم في سيني مارت' },
    ],
    thanks: 'Selamat Hari Raya!',
    badge: 'Selamat Hari Raya',
  },
  islamic: {
    name: 'Hari Raya Haji & Islamic days',
    main: '#1d6a5a',
    dark: '#14504a',
    soft: '#f1f8f6',
    accent: '#c9a227',
    glyphs: ['☪', '✨', '⭐', '✨'],
    hello: [
      { lang: 'ms', hello: 'Selamat Hari Raya Aidiladha!', sub: 'Selamat datang ke Sini Mart' },
      { lang: 'en', hello: 'Eid al-Adha Mubarak!', sub: 'Welcome to Sini Mart' },
    ],
    thanks: 'Terima kasih!',
    badge: 'Selamat Hari Raya Haji',
    variants: [
      {
        from: [6, 3],
        to: [6, 8],
        hello: [
          { lang: 'ms', hello: 'Selamat Menyambut Awal Muharram!', sub: 'Salam Maal Hijrah' },
          { lang: 'en', hello: 'Happy Islamic New Year!', sub: 'Welcome to Sini Mart' },
        ],
        badge: 'Awal Muharram',
        thanks: 'Salam Maal Hijrah!',
      },
      {
        from: [8, 11],
        to: [8, 16],
        hello: [
          { lang: 'ms', hello: 'Selamat Menyambut Maulidur Rasul!', sub: 'Selamat datang ke Sini Mart' },
          { lang: 'en', hello: 'Happy Mawlid al-Nabi!', sub: 'Welcome to Sini Mart' },
        ],
        badge: 'Maulidur Rasul',
        thanks: 'Terima kasih!',
      },
    ],
  },
  wesak: {
    name: 'Wesak',
    main: '#a8650c',
    dark: '#85500a',
    soft: '#fffaf0',
    accent: '#e0a020',
    glyphs: ['🪷', '✨', '🏮', '🪷'],
    hello: [
      { lang: 'en', hello: 'Happy Wesak Day!', sub: 'Peace and compassion to all' },
      { lang: 'ms', hello: 'Selamat Hari Wesak!', sub: 'Selamat datang ke Sini Mart' },
      { lang: 'zh', hello: '卫塞节快乐！', sub: '欢迎光临 Sini Mart' },
    ],
    thanks: 'Happy Wesak Day!',
    badge: 'Happy Wesak Day',
  },
  merdeka: {
    name: 'Merdeka & Malaysia Day',
    main: '#1a3d8f',
    dark: '#122c69',
    soft: '#f4f6fd',
    accent: '#d4a017',
    glyphs: ['⭐', '🌙', '✨', '⭐'],
    hello: [
      { lang: 'ms', hello: 'Selamat Hari Kebangsaan!', sub: 'Malaysia Madani — Merdeka!' },
      { lang: 'en', hello: 'Happy Merdeka Day!', sub: 'Welcome to Sini Mart' },
    ],
    thanks: 'Terima kasih, Malaysia!',
    badge: 'Selamat Hari Merdeka',
    variants: [
      {
        from: [9, 10],
        to: [9, 17],
        hello: [
          { lang: 'ms', hello: 'Selamat Hari Malaysia!', sub: 'Malaysia Madani' },
          { lang: 'en', hello: 'Happy Malaysia Day!', sub: 'Welcome to Sini Mart' },
        ],
        badge: 'Selamat Hari Malaysia',
        thanks: 'Terima kasih, Malaysia!',
      },
    ],
  },
  deepavali: {
    name: 'Deepavali',
    main: '#7a2a8c',
    dark: '#5c1f6a',
    soft: '#fcf5fd',
    accent: '#f2a007',
    glyphs: ['🪔', '✨', '🪔', '🌼', '✨'],
    hello: [
      { lang: 'en', hello: 'Happy Deepavali!', sub: 'May light fill your home' },
      { lang: 'ms', hello: 'Selamat Hari Deepavali!', sub: 'Selamat datang ke Sini Mart' },
      { lang: 'ta', hello: 'தீபாவளி நல்வாழ்த்துக்கள்!', sub: 'Sini Mart-க்கு வரவேற்கிறோம்' },
    ],
    thanks: 'Happy Deepavali!',
    badge: 'Happy Deepavali',
  },
}

// What the mascot wears (head = on the handle, hand = in its waving hand; colors = confetti when it lands from a hop).
// The mascot itself, and the Sini Mart orange around it, never change.
const MASCOT = {
  christmas: {
    head: 'santa',
    hand: 'cane',
    colors: ['#d8232a', '#ffffff', '#1f7a3d'],
    newYear: { head: 'party', hand: 'sparkler', colors: ['#f2c14e', '#ff7518', '#ffffff'] },
  },
  cny: { head: 'lantern', hand: 'angpao', colors: ['#d4a017', '#c8102e', '#ffffff'] },
  ramadan: { head: 'crescent', hand: 'fanous', colors: ['#d4a017', '#1b5e47', '#ffffff'] },
  raya: { head: 'songkok', hand: 'ketupat', colors: ['#d4a017', '#0f6b3a', '#ffffff'] },
  islamic: { head: 'crescent', hand: null, colors: ['#d4a017', '#1d6a5a', '#ffffff'] },
  wesak: { head: 'lotus', hand: 'fanous', colors: ['#f06fa4', '#e0a020', '#ffffff'] },
  merdeka: { head: null, hand: 'flag', colors: ['#cc0001', '#010066', '#ffcc00', '#ffffff'] },
  deepavali: { head: 'marigold', hand: 'diya', colors: ['#f2a007', '#7a2a8c', '#ff7518'] },
}

// [month, day] pairs; year = null means every year. Approximate, see note at the top.
const W = (theme, from, to, year = null) => ({ theme, from, to, year })
export const WINDOWS = [
  W('christmas', [12, 1], [1, 2]), // Christmas 1–26 Dec, New Year wording 27 Dec – 2 Jan
  W('merdeka', [8, 24], [9, 17]), // Merdeka 31 Aug, Malaysia Day 16 Sep
  // 2027 (approximate)
  W('cny', [1, 23], [2, 7], 2027), // Chinese New Year ~6–7 Feb
  W('ramadan', [2, 8], [2, 24], 2027), // Ramadan ~8 Feb – 9 Mar
  W('raya', [2, 25], [3, 20], 2027), // last 2 weeks of Ramadan + Hari Raya ~10–11 Mar
  W('islamic', [5, 10], [5, 17], 2027), // Hari Raya Haji ~17 May
  W('wesak', [5, 18], [5, 22], 2027), // Wesak ~20 May
  W('islamic', [6, 3], [6, 8], 2027), // Awal Muharram ~6 Jun
  W('islamic', [8, 11], [8, 16], 2027), // Maulidur Rasul ~15 Aug
  W('deepavali', [10, 18], [10, 31], 2027), // Deepavali ~28–29 Oct
]

const key = (m, d) => m * 100 + d
function inWindow(w, date) {
  if (w.year != null) {
    // a window that crosses new year belongs to the year it starts in
    const start = new Date(w.year, w.from[0] - 1, w.from[1])
    const end = new Date(w.year + (key(...w.to) < key(...w.from) ? 1 : 0), w.to[0] - 1, w.to[1], 23, 59, 59)
    return date >= start && date <= end
  }
  const k = key(date.getMonth() + 1, date.getDate()),
    a = key(...w.from),
    b = key(...w.to)
  return a <= b ? k >= a && k <= b : k >= a || k <= b
}
export function scheduledTheme(date = new Date()) {
  return WINDOWS.find((w) => inWindow(w, date))?.theme || null
}

// settings live on this device (each shop's screen can differ)
export const CFG_KEY = 'sinimart-cds-cfg'
export const DEFAULT_CFG = { theme: 'auto', promo: '', from: '', to: '' } // from / to (YYYY-MM-DD): only for a theme picked by hand
export const getCdsCfg = () => ({ ...DEFAULT_CFG, ...(readJson(CFG_KEY) || {}) })
const DAY = /^\d{4}-\d{2}-\d{2}$/
export const saveCdsCfg = (patch) => {
  const c = { ...getCdsCfg(), ...patch }
  c.promo = String(c.promo ?? '').slice(0, 70)
  c.from = DAY.test(c.from) ? c.from : ''
  c.to = DAY.test(c.to) ? c.to : ''
  if (c.from && c.to && c.to < c.from) c.to = c.from // the end can't come before the start
  writeJson(CFG_KEY, c)
  return c
}
const ymd = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
// a theme chosen by hand with dates only shows on those days; any other day the calendar (Auto) decides
export const manualActive = (cfg, date = new Date()) => {
  const t = ymd(date)
  return (!cfg.from || t >= cfg.from) && (!cfg.to || t <= cfg.to)
}

// What to draw right now: null = the normal Sini Mart look.
export function resolveTheme(cfg = DEFAULT_CFG, date = new Date()) {
  const manual = cfg && cfg.theme && cfg.theme !== 'auto' && cfg.theme !== 'off'
  // a theme picked by hand can be limited to dates: outside them the normal look is used
  const inDates = !manual || manualActive(cfg, date)
  const k = !inDates
    ? null
    : !cfg || cfg.theme === 'auto' || !cfg.theme
      ? scheduledTheme(date)
      : cfg.theme === 'off'
        ? null
        : cfg.theme
  const base = k && THEMES[k]
  if (!base) return null
  const kd = key(date.getMonth() + 1, date.getDate())
  const v = (base.variants || []).find((x) => {
    const a = key(...x.from),
      b = key(...x.to)
    return a <= b ? kd >= a && kd <= b : kd >= a || kd <= b
  })
  const m = MASCOT[k] || null
  const mascot = m && (k === 'christmas' && v?.badge === 'Happy New Year' ? m.newYear : m)
  return {
    key: k,
    ...base,
    mascot,
    ...(v
      ? {
          hello: v.hello || base.hello,
          thanks: v.thanks || base.thanks,
          badge: v.badge || base.badge,
          glyphs: v.glyphs || base.glyphs,
        }
      : {}),
  }
}

// Suggested dates when a theme is picked by hand: its current or next scheduled window (the owner can change or clear them).
const iso = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export function suggestDates(themeKey, date = new Date()) {
  const y = date.getFullYear(),
    found = []
  for (const w of WINDOWS) {
    if (w.theme !== themeKey) continue
    for (const yr of w.year != null ? [w.year] : [y - 1, y, y + 1]) {
      const from = new Date(yr, w.from[0] - 1, w.from[1]),
        to = new Date(yr + (key(...w.to) < key(...w.from) ? 1 : 0), w.to[0] - 1, w.to[1], 23, 59, 59)
      if (to >= date) found.push([from, to])
    }
  }
  found.sort((a, b) => a[0] - b[0])
  return found.length ? { from: iso(found[0][0]), to: iso(found[0][1]) } : { from: '', to: '' }
}
