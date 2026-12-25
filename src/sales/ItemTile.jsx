// How an item looks on the selling screen.
import { memo } from 'react'
import { useImage } from '../core/images'
import { initials } from '../core/ui'
import { softVars } from '../core/soft'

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
      {promo != null && <span className="promopill">{promo}</span>}
      {(item.units || []).some((u) => u.price != null && u.price !== '') && <span className="unitpill">PACKS</span>}
      <div className="meta">
        <div className="n">{item.name}</div>
        <div className="p">
          <span className="pr">{price}</span>
          {item.trackStock && !item.hasVariants && (
            <span className={'stockpill' + (item.stock <= 0 ? ' out' : low ? ' low' : '')}>
              {item.stock <= 0 ? (
                'OUT'
              ) : (
                <>
                  {item.stock}
                  <span className="w"> left</span>
                </>
              )}
            </span>
          )}
          {sets != null && <span className="stockpill">{sets} sets</span>}
          {item.hasVariants && <span className="stockpill">{options} options</span>}
        </div>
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
    <div className="swatch soft" style={softVars(color)} aria-hidden="true">
      {initials(item.name)}
    </div>
  )
}
