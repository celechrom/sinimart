// Soft colours for item squares, worked out from the colour picked for the item or its category: a pale fill with
// letters of the same colour, dark enough to read (and the other way round in dark mode).
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
const mix = (a, b, part) => a.map((v, i) => v * part + b[i] * (1 - part))
const light = (h) => {
  const [r, g, b] = rgb(h).map((v) => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a, b) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
// the colour moved towards black or white until it reads on the fill
function inkFor(c, fill, towards) {
  for (let part = 1; part > 0; part -= 0.05) {
    const ink = hex(mix(c, towards, part))
    if (contrast(fill, ink) >= 5) return ink
  }
  return hex(towards)
}
const WHITE = [255, 255, 255],
  BLACK = [0, 0, 0],
  CARD = [28, 28, 30] // a card in dark mode
const known = new Map()
export function softTones(colour) {
  const key = /^#[0-9a-f]{6}$/i.test(colour || '') ? colour.toLowerCase() : '#9e9e9e'
  let t = known.get(key)
  if (!t) {
    const c = rgb(key),
      pale = hex(mix(c, WHITE, 0.16)),
      deep = hex(mix(c, CARD, 0.3))
    t = { light: pale, lightInk: inkFor(c, pale, BLACK), dark: deep, darkInk: inkFor(c, deep, WHITE) }
    known.set(key, t)
  }
  return t
}
// for style={}: the class "soft" picks the pair that fits light or dark mode
export const softVars = (colour) => {
  const t = softTones(colour)
  return { '--sl': t.light, '--sli': t.lightInk, '--sd': t.dark, '--sdi': t.darkInk }
}
