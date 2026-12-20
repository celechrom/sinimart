// The selling screen: the bar above the shelf (which shelf, edit), the editing bar, and the shelf of tiles itself.
import { ChevronDown, Plus, Pencil, ScanBarcode, Search, Settings2, X, Check } from 'lucide-react'

// (part of POS)
export function ShelfBar({
  shelfMenu,
  shelf,
  shelves,
  canLayout,
  setShelfMenu,
  setShelfId,
  setEditing,
  setSelSlot,
  setModal,
  editing,
  openSearch,
}) {
  return (
    <div className="shelfbar">
      <div className="shelfpick">
        <button
          className="shelfname"
          aria-haspopup="menu"
          aria-expanded={shelfMenu}
          aria-label={shelf ? 'Shelf: ' + shelf.name : 'Shelves'}
          disabled={!shelves.length && !canLayout}
          onClick={() => setShelfMenu(!shelfMenu)}
        >
          <span className="nm">{shelf ? shelf.name : 'Shelves'}</span>
          <ChevronDown size={18} />
        </button>
        {shelfMenu && (
          <>
            <div className="shelfmenu-back" onClick={() => setShelfMenu(false)} />
            <div className="shelfmenu card" role="menu">
              {shelves.map((p) => (
                <button
                  key={p.id}
                  role="menuitem"
                  className={p.id === shelf?.id ? 'on' : ''}
                  onClick={() => {
                    setShelfId(p.id)
                    setShelfMenu(false)
                    setEditing(false)
                    setSelSlot(null)
                  }}
                >
                  <span className="grow">{p.name}</span>
                  {p.storeId && <span className="muted small">this shop only</span>}
                </button>
              ))}
              {canLayout && (
                <button
                  role="menuitem"
                  className="add"
                  onClick={() => {
                    setShelfMenu(false)
                    setModal({ type: 'newpage' })
                  }}
                >
                  <Plus size={16} /> New shelf
                </button>
              )}
            </div>
          </>
        )}
      </div>
      {canLayout && shelf && !editing && (
        <button
          className="iconbtn"
          aria-label="Edit shelf"
          title="Edit shelf"
          onClick={() => {
            setEditing(true)
            setSelSlot(null)
          }}
        >
          <Pencil size={18} />
        </button>
      )}
      <span className="sep" />
      <button
        className="iconbtn"
        onClick={() => setModal({ type: 'scan' })}
        aria-label="Scan"
        title="Scan a barcode with the camera"
      >
        <ScanBarcode size={22} />
      </button>
      <button
        className="iconbtn search-btn"
        onClick={() => openSearch('all', true)}
        aria-label="Search"
        title="Find any item, category or discount"
      >
        <Search size={22} />
      </button>
    </div>
  )
}

// (part of POS)
export function ShelfArea({
  shelf,
  editing,
  narrow,
  cols,
  shelfTile,
  rows,
  slotTap,
  selSlot,
  canLayout,
  setEditing,
  setSelSlot,
  setModal,
  db,
}) {
  return (
    <div className="shelf-area">
      {shelf && (editing || Object.keys(shelf.tiles || {}).length) ? (
        narrow && !editing && cols > 3 ? (
          // phone: the shelf's tiles in order, 3 to a row, scrolling
          <div className="shelf shelf-compact">
            {Object.keys(shelf.tiles || {})
              .map(Number)
              .sort((a, b) => a - b)
              .map((i) => shelfTile(shelf.tiles[i], i))}
          </div>
        ) : (
          <div
            className={'shelf' + (editing ? ' editing' : '')}
            style={{
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
            }}
          >
            {Array.from({ length: cols * rows }, (_, i) => {
              const t = shelf.tiles?.[i]
              const el = t ? (
                shelfTile(t, i)
              ) : editing ? (
                <button key={i} className="tile slot-empty" aria-label="Empty square" onClick={() => slotTap(i)}>
                  <Plus size={22} />
                </button>
              ) : (
                <div key={i} className="tile slot-blank" />
              )
              return editing && selSlot === i ? (
                <div key={i} className="slot-sel">
                  {el}
                </div>
              ) : (
                el
              )
            })}
          </div>
        )
      ) : (
        <div className="shelf-empty">
          {shelf ? (
            <p>{canLayout ? 'Put your most sold items on this shelf for fast access.' : 'This shelf is empty.'}</p>
          ) : (
            <p>{canLayout ? 'Add a shelf with your most sold items for fast access.' : 'No shelves yet.'}</p>
          )}
          {canLayout ? (
            shelf ? (
              <button
                className="btn primary big"
                onClick={() => {
                  setEditing(true)
                  setSelSlot(null)
                }}
              >
                EDIT SHELF
              </button>
            ) : (
              <button className="btn primary big" onClick={() => setModal({ type: 'newpage' })}>
                ADD A SHELF
              </button>
            )
          ) : null}
          {!db.items.length ? (
            <p className="small">
              <b>No items yet.</b> Add them in Menu → Item list.
            </p>
          ) : (
            <p className="small muted">Use search to find any item, or scan a barcode.</p>
          )}
        </div>
      )}
    </div>
  )
}

// (part of POS)
export function ShelfEditBar({ shelf, editing, setModal, fillShelf, db, selSlot, editShelf, setSelSlot, doneEditing }) {
  return (
    shelf &&
    editing && (
      <div className="page-edit">
        <button className="btn sm" onClick={() => setModal({ type: 'shelfset' })}>
          <Settings2 size={14} />
          Shelf settings
        </button>
        <select
          className="input sm"
          aria-label="Fill empty squares"
          value=""
          onChange={(e) => {
            fillShelf(e.target.value)
            e.target.value = ''
          }}
        >
          <option value="">Fill empty squares…</option>
          <option value="best">Best sellers (last 30 days)</option>
          {db.categories.map((c) => (
            <option key={c.id} value={'cat:' + c.id}>
              Category: {c.name}
            </option>
          ))}
          <option value="cats">One tile per category</option>
        </select>
        {selSlot != null && (
          <button
            className="btn sm"
            onClick={() => {
              editShelf(shelf.id, (p) => {
                p.tiles = { ...p.tiles }
                delete p.tiles[selSlot]
              })
              setSelSlot(null)
            }}
          >
            <X size={14} />
            Remove tile
          </button>
        )}
        <span className="grow" />
        <button className="btn sm primary" onClick={doneEditing}>
          <Check size={14} />
          Done
        </button>
        <span className="small muted hint">
          {selSlot != null
            ? 'Tap another square to move the tile there'
            : 'Tap + to add · tap a tile, then another square, to move it'}
        </span>
      </div>
    )
  )
}
