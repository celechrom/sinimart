// Price tags: label sizes, what a tag can show and in which order, text sizes.
export const SIZES = {
  'tag-50x30': { label: 'Label roll 50 × 30 mm', w: 50, h: 30 },
  'tag-40x30': { label: 'Label roll 40 × 30 mm', w: 40, h: 30 },
  'tag-60x40': { label: 'Label roll 60 × 40 mm', w: 60, h: 40 },
  'stk-38x25': { label: 'Sticker 38 × 25 mm', w: 38, h: 25 },
  'a4-24': { label: 'A4 sheet, 24 per page (70 × 37 mm)', w: 70, h: 37, sheet: { cols: 3, rows: 8, mx: 0, my: 0 } },
  'a4-40': {
    label: 'A4 sheet, 40 per page (52.5 × 29.7 mm)',
    w: 52.5,
    h: 29.7,
    sheet: { cols: 4, rows: 10, mx: 0, my: 0 },
  },
  'rcpt-80': { label: 'Receipt printer 80 mm', w: 72, h: 38, raster: true },
  'rcpt-58': { label: 'Receipt printer 58 mm', w: 48, h: 32, raster: true },
}

export function isEan13(c) {
  if (!/^\d{13}$/.test(c)) return false
  let s = 0
  for (let i = 0; i < 12; i++) s += +c[i] * (i % 2 ? 3 : 1)
  return (10 - (s % 10)) % 10 === +c[12]
}

// Shelf price tag layout: the owner picks which sections show, their order and size, and can add own text
export const TAG_FIELDS = {
  sku: 'SKU',
  category: 'Category',
  supplier: 'Supplier',
  description: 'Description',
  shop: 'Shop name',
  date: 'Date printed',
}

export const DEFAULT_TAG = [
  { id: 'name', type: 'name', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'price', type: 'price', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'badge', type: 'badge', show: true, size: 'm', bold: true, align: 'left' },
  { id: 'extra', type: 'extra', show: true, size: 'm', bold: false, align: 'left' },
  { id: 'barcode', type: 'barcode', show: true, size: 'm', bold: false, align: 'left' },
  { id: 'sku', type: 'field', field: 'sku', text: '', show: true, size: 's', bold: false, align: 'right' },
]

export const tagLayout = (s) => (Array.isArray(s?.tagLayout) && s.tagLayout.length ? s.tagLayout : DEFAULT_TAG)

export const TAG_NAMES = {
  name: 'Item name',
  price: 'Price',
  badge: 'Promo badge',
  extra: 'Carton / pack line',
  barcode: 'Barcode',
}

export const PT = { name: { s: 7, m: 8.5, l: 10.5 }, price: { s: 14, m: 20, l: 27 }, text: { s: 6, m: 7.5, l: 10 } }

export const PX = { name: { s: 20, m: 24, l: 30 }, price: { s: 48, m: 64, l: 84 }, text: { s: 15, m: 18, l: 24 } }

const fieldVal = (l, sec) => l.fields?.[sec.field] || ''

export const secText = (l, sec) =>
  sec.type === 'text'
    ? sec.text
    : sec.type === 'field'
      ? fieldVal(l, sec)
        ? (sec.text || '') + fieldVal(l, sec)
        : ''
      : ''
