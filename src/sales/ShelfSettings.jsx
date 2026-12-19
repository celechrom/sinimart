// Shelf settings on the selling screen: name, which shop shows it, its size, its place in the list, delete.
import { Columns3, Rows3, Minus, Plus, ChevronUp, ChevronDown, Trash2 } from 'lucide-react'
import { Modal, Field, askConfirm } from '../core/ui'
import { MIN_COLS, MAX_COLS, MIN_ROWS, MAX_ROWS } from './shelf'

// onEdit(fn): fn changes the shelf's record · onResize(columns more, rows more) · onMove(-1 up the list, 1 down)
export function ShelfSettings({ shelf, shelves, cols, rows, stores, onEdit, onResize, onMove, onDelete, onClose }) {
  // a shelf never stays without a name
  const close = () => {
    if (!shelf.name.trim())
      onEdit((p) => {
        p.name = 'FAVOURITES'
      })
    onClose()
  }
  return (
    <Modal
      title="Shelf settings"
      onClose={close}
      footer={
        <button className="btn primary" onClick={close}>
          DONE
        </button>
      }
    >
      <Field label="Shelf name">
        <input
          className="input caps"
          style={{ borderColor: shelf.name.trim() ? undefined : 'var(--danger)' }}
          placeholder="Shelf name"
          value={shelf.name}
          onChange={(e) =>
            onEdit((p) => {
              p.name = e.target.value.toUpperCase()
            })
          }
        />
      </Field>
      <Field label="Show at">
        <select
          className="input"
          value={shelf.storeId || ''}
          onChange={(e) =>
            onEdit((p) => {
              p.storeId = e.target.value || null
            })
          }
        >
          <option value="">All shops</option>
          {stores.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name} only
            </option>
          ))}
        </select>
      </Field>
      <div className="field">
        <label>Size — the shelf always fills the screen</label>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
          <span className="stepper">
            <Columns3 size={15} /> Across
            <button
              className="btn sm"
              aria-label="Fewer columns"
              disabled={cols <= MIN_COLS}
              onClick={() => onResize(-1, 0)}
            >
              <Minus size={14} />
            </button>
            <b className="tnum">{cols}</b>
            <button
              className="btn sm"
              aria-label="More columns"
              disabled={cols >= MAX_COLS}
              onClick={() => onResize(1, 0)}
            >
              <Plus size={14} />
            </button>
          </span>
          <span className="stepper">
            <Rows3 size={15} /> Down
            <button
              className="btn sm"
              aria-label="Fewer rows"
              disabled={rows <= MIN_ROWS}
              onClick={() => onResize(0, -1)}
            >
              <Minus size={14} />
            </button>
            <b className="tnum">{rows}</b>
            <button
              className="btn sm"
              aria-label="More rows"
              disabled={rows >= MAX_ROWS}
              onClick={() => onResize(0, 1)}
            >
              <Plus size={14} />
            </button>
          </span>
        </div>
        <div className="small muted" style={{ marginTop: 4 }}>
          {cols * rows} squares. Every till shows the same {cols} × {rows} grid, stretched to its screen.
        </div>
      </div>
      {shelves.length > 1 && (
        <div className="field">
          <label>Place in the shelf list</label>
          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn sm"
              aria-label="Move shelf up the list"
              disabled={shelves[0]?.id === shelf.id}
              onClick={() => onMove(-1)}
            >
              <ChevronUp size={14} />
              Up
            </button>
            <button
              className="btn sm"
              aria-label="Move shelf down the list"
              disabled={shelves[shelves.length - 1]?.id === shelf.id}
              onClick={() => onMove(1)}
            >
              <ChevronDown size={14} />
              Down
            </button>
            <span className="small muted">
              {shelves.findIndex((x) => x.id === shelf.id) + 1} of {shelves.length}
            </span>
          </div>
        </div>
      )}
      <button
        className="btn danger"
        style={{ marginTop: 6 }}
        onClick={async () => {
          if (await askConfirm(`Delete shelf ${shelf.name}? Items themselves are not deleted.`, { ok: 'Delete shelf' }))
            onDelete()
        }}
      >
        <Trash2 size={14} />
        Delete this shelf
      </button>
    </Modal>
  )
}
