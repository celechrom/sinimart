// How an item looks on the selling screen.
import { memo } from 'react'
import { useImage } from '../core/images'
import { initials } from '../core/ui'

// One item as a tile (the shelves, search results) or as a row (search results shown as a list).
// The screen works out what is shown besides the item itself and hands it over as plain values:
//   color · price (text) · promo (text, or null) · low (stock at or under the alert level)
//   sets (how many of a bundle can be made, or null) · options (how many sizes, for an item with sizes)
// so a tile is drawn again only when one of them changes, not at every tap on another item.
// onTap(item, slot) must be the same function from one draw to the next for that to work.
export const ItemTile = memo(function ItemTile({ item, color, price, promo, low, sets, options, onTap, slot }) {
  return (
    <button
      className={'tile' + (promo != null ? ' has-promo' : '')}
      style={{ '--c': color }}
      aria-label={`${item.name}, ${price}`}
      onClick={() => onTap(item, slot)}
    >
      <TileArt item={item} color={color} />
      {item.trackStock && !item.hasVariants && (
        <span className={'stockpill' + (item.stock <= 0 ? ' out' : low ? ' low' : '')}>
          {item.stock <= 0 ? 'OUT' : item.stock}
        </span>
      )}
      {sets != null && <span className="stockpill">{sets} sets</span>}
      {item.hasVariants && <span className="stockpill">{options} options</span>}
      {promo != null && <span className="promopill">{promo}</span>}
      {(item.units || []).some((u) => u.price != null && u.price !== '') && <span className="unitpill">PACKS</span>}
      <div className="meta">
        <div className="n">{item.name}</div>
        <div className="p">{price}</div>
      </div>
    </button>
  )
})
export const ItemRow = memo(function ItemRow({ item, color, price, promo, low, options, onTap }) {
  return (
    <button className="irow" aria-label={`${item.name}, ${price}`} onClick={() => onTap(item)}>
      <span className="dot" style={{ width: 10, height: 10, background: color }} />
      <span className="grow">
        {item.name}
        {promo != null && (
          <span className="badge" style={{ marginLeft: 6 }}>
            {promo}
          </span>
        )}
        {item.hasVariants && <span className="muted small"> · {options} options</span>}
      </span>
      {item.trackStock && !item.hasVariants && <span className={'small ' + (low ? 'neg' : 'muted')}>{item.stock}</span>}
      <b className="tnum">{price}</b>
    </button>
  )
})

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
