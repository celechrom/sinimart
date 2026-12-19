// How an item looks on the selling screen.
import { useImage } from '../core/images'
import { initials } from '../core/ui'

export function TileArt({ item, color }) {
  const img = useImage(item.image)
  if (img) return <div className="photo" style={{ backgroundImage: `url(${img})` }} />
  return (
    <div className="swatch" style={{ background: color, color: inkOn(color) }} aria-hidden="true">
      {initials(item.name)}
    </div>
  )
}

// white letters on dark tiles, dark letters on light ones (yellow, lime…), so they stay readable
export function inkOn(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '')
  if (!m) return '#fff'
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = parseInt(m[1].slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return 1.05 / (L + 0.05) >= 3 ? '#fff' : '#1a1a1a'
}
