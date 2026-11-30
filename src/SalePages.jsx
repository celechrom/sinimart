// Sales screen shelves: the owner arranges favourite tiles (items, categories,
// discounts) on named shelves. Shelves sync to every POS (all shops or one shop).
import { useState } from 'react'
import { matchOrder } from './sorted'
import { Search, Tag, Layers, Package } from 'lucide-react'
import { Modal } from './ui'
import { money } from './lib'
import { codesOf } from './extras'

// Shelves: the sales screen's front page. Each shelf is a cols × rows grid
// that is stretched to fill the screen; tiles are keyed by square number
// (row * cols + column).
export const MIN_COLS = 2, MAX_COLS = 8, MIN_ROWS = 2, MAX_ROWS = 10
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
// shelves made before shelves had a size: 4 across, enough rows for their tiles
export function shelfSize(p) {
  if (p?.cols && p?.rows) return { cols: p.cols, rows: p.rows }
  const used = Object.keys(p?.tiles || {}).map(Number).filter((n) => n >= 0)
  const cols = 4
  return { cols, rows: clamp(used.length ? Math.ceil((Math.max(...used) + 1) / cols) : 5, 5, MAX_ROWS) }
}
// a good size for a new shelf on this screen (squares of about 120 × 130 px)
export function sizeFor(box) {
  const w = box?.width || 360, h = box?.height || 560
  return { cols: clamp(Math.round(w / 120), 3, MAX_COLS), rows: clamp(Math.round(h / 130), 3, MAX_ROWS) }
}
// change a shelf's size: tiles keep their row and column; tiles that fall off
// move to the first free squares. null = not enough squares for every tile.
export function resizeTiles(tiles = {}, from, to) {
  const out = {}, homeless = []
  for (const [k, t] of Object.entries(tiles)) {
    const i = Number(k), r = Math.floor(i / from.cols), c = i % from.cols
    if (r < to.rows && c < to.cols) out[r * to.cols + c] = t
    else homeless.push([i, t])
  }
  homeless.sort((a, b) => a[0] - b[0])
  for (let i = 0; homeless.length && i < to.cols * to.rows; i++) if (!out[i]) out[i] = homeless.shift()[1]
  return homeless.length ? null : out
}
export const pagesFor = (db, storeId) => (db.salePages || []).filter((p) => !p.storeId || p.storeId === storeId).sort((a, b) => (a.order || 0) - (b.order || 0))

const LAYOUT = 'sinimart-item-layout', TAB = 'sinimart-pos-tab'
export const getItemLayout = () => { try { return localStorage.getItem(LAYOUT) || 'grid' } catch { return 'grid' } }
export const setItemLayout = (v) => { try { localStorage.setItem(LAYOUT, v) } catch { /* */ } }
export const getLastTab = () => { try { return localStorage.getItem(TAB) || 'all' } catch { return 'all' } }
export const setLastTab = (v) => { try { localStorage.setItem(TAB, v) } catch { /* */ } }

// Choose what goes on a square
export function TilePicker({ db, items, onPick, onClose }) {
  const [tab, setTab] = useState('items')
  const [q, setQ] = useState('')
  const m = (n) => money(n, db.settings)
  const ql = q.trim().toLowerCase()
  const list = tab === 'items'
    ? items.filter((i) => !i.parentId && i.available !== false && (!ql || (i.name + ' ' + (i.sku || '') + ' ' + codesOf(i).join(' ')).toLowerCase().includes(ql))).sort(matchOrder(ql)).slice(0, 60).map((i) => ({ kind: 'item', id: i.id, name: i.name, sub: i.hasVariants ? 'variants' : i.price == null ? 'Variable' : m(i.price) }))
    : tab === 'categories' ? db.categories.filter((c) => !ql || c.name.toLowerCase().includes(ql)).map((c) => ({ kind: 'category', id: c.id, name: c.name, sub: `${db.items.filter((i) => i.categoryId === c.id).length} items`, color: c.color }))
    : db.discounts.filter((d) => !ql || d.name.toLowerCase().includes(ql)).map((d) => ({ kind: 'discount', id: d.id, name: d.name, sub: d.type === 'percent' ? d.value + '%' : m(d.value) }))
  return (
    <Modal title="Put on this square" onClose={onClose}>
      <div className="seg" style={{ marginBottom: 8 }}>{[['items', 'Items', Package], ['categories', 'Categories', Layers], ['discounts', 'Discounts', Tag]].map(([k, l, Ic]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Ic size={14} /> {l}</button>)}</div>
      <div className="row" style={{ position: 'relative', marginBottom: 6 }}><Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} /><input autoFocus className="input grow" style={{ paddingLeft: 32 }} placeholder="Search or scan" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && list.length) onPick({ kind: list[0].kind, id: list[0].id }) }} /></div>
      <div style={{ maxHeight: 420, overflow: 'auto' }}>
        {list.map((x) => <div key={x.kind + x.id} className="list-item" onClick={() => onPick({ kind: x.kind, id: x.id })}>{x.color && <span className="dot" style={{ background: x.color, width: 14, height: 14 }} />}<span className="grow">{x.name}</span><span className="muted small">{x.sub}</span></div>)}
        {!list.length && <div className="empty">Nothing found</div>}
      </div>
    </Modal>
  )
}
