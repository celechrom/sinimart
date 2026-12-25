// The selling screen: the grid of items (or discounts) shown while searching.
import { Tag, Search } from 'lucide-react'
import { can } from '../core/perms'
import { discLabel } from './ticket'
import { ItemRow, ItemTile } from './ItemTile'
import { softVars } from '../core/soft'

// (part of POS)
export function SearchGrid({
  itemLayout,
  q,
  cat,
  discounts,
  db,
  user,
  items,
  ticket,
  discountTap,
  m,
  shownItems,
  tileOf,
  onItemTap,
  setsOf,
  moreItems,
}) {
  return (
    <div className={'pos-grid' + (itemLayout === 'list' && (q || cat !== 'discounts') ? ' as-list' : '')}>
      {cat === 'discounts' && !q ? (
        !discounts.length ? (
          <div className="empty" style={{ gridColumn: '1/-1' }}>
            <Tag size={36} />
            No discounts yet{can(db, user, 'bo.items') ? ' — add them in Back Office → Discounts' : ''}
          </div>
        ) : (
          discounts.map((d) => {
            const on = ticket.discountIds.includes(d.id)
            return (
              <button
                key={d.id}
                className="tile"
                aria-pressed={on}
                onClick={() => discountTap(d)}
                style={on ? { outline: '3px solid var(--brand)' } : null}
              >
                <div className="swatch soft" style={softVars('#5d6b79')}>
                  <Tag size={34} />
                </div>
                <div className="meta">
                  <div className="n">{d.name}</div>
                  <div className="p">
                    {discLabel(d, on ? ticket.discountVals : null, m)}
                    {on ? ' · applied' : ''}
                  </div>
                </div>
              </button>
            )
          })
        )
      ) : items.length ? (
        [
          ...shownItems.map((it) =>
            itemLayout === 'list' ? (
              <ItemRow key={it.id} {...tileOf(it)} onTap={onItemTap} />
            ) : (
              <ItemTile key={it.id} {...tileOf(it)} sets={setsOf(it)} onTap={onItemTap} />
            ),
          ),
          moreItems,
        ]
      ) : (
        <div className="empty" style={{ gridColumn: '1/-1' }}>
          <Search size={36} />
          {!db.items.length
            ? `No items yet${can(db, user, 'bo.items') ? ' — add them in Back Office → Item list' : ''}`
            : q
              ? `No items match "${q}"`
              : 'No items in this category'}
        </div>
      )}
    </div>
  )
}
