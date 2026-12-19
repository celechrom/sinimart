// Sales screen shelves: the owner arranges favourite tiles (items, categories,
// discounts) on named shelves. Shelves sync to every POS (all shops or one shop).
import { useState } from 'react'
import { discLabel } from './ticket'
import { matchOrder } from '../core/sorted'
import { Search, Tag, Layers, Package } from 'lucide-react'
import { Modal, rowButton } from '../core/ui'
import { money } from '../core/format'
import { readText, writeText } from '../core/device'
import { matchesText } from '../items/catalog'

const LAYOUT = 'sinimart-item-layout',
  TAB = 'sinimart-pos-tab'
export const getItemLayout = () => readText(LAYOUT, 'grid')
export const setItemLayout = (v) => writeText(LAYOUT, v)
export const getLastTab = () => readText(TAB, 'all')
export const setLastTab = (v) => writeText(TAB, v)

// Choose what goes on a square
export function TilePicker({ db, items, onPick, onClose }) {
  const [tab, setTab] = useState('items')
  const [q, setQ] = useState('')
  const m = (n) => money(n, db.settings)
  const ql = q.trim().toLowerCase()
  const list =
    tab === 'items'
      ? items
          .filter((i) => !i.parentId && i.available !== false && matchesText(i, ql))
          .sort(matchOrder(ql))
          .slice(0, 60)
          .map((i) => ({
            kind: 'item',
            id: i.id,
            name: i.name,
            sub: i.hasVariants ? 'variants' : i.price == null ? 'Variable' : m(i.price),
          }))
      : tab === 'categories'
        ? db.categories
            .filter((c) => !ql || c.name.toLowerCase().includes(ql))
            .map((c) => ({
              kind: 'category',
              id: c.id,
              name: c.name,
              sub: `${db.items.filter((i) => i.categoryId === c.id).length} items`,
              color: c.color,
            }))
        : db.discounts
            .filter((d) => !ql || d.name.toLowerCase().includes(ql))
            .map((d) => ({ kind: 'discount', id: d.id, name: d.name, sub: discLabel(d, null, m) }))
  return (
    <Modal title="Put on this square" onClose={onClose}>
      <div className="seg" style={{ marginBottom: 8 }}>
        {[
          ['items', 'Items', Package],
          ['categories', 'Categories', Layers],
          ['discounts', 'Discounts', Tag],
        ].map(([k, l, Ic]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            <Ic size={14} /> {l}
          </button>
        ))}
      </div>
      <div className="row" style={{ position: 'relative', marginBottom: 6 }}>
        <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
        <input
          autoFocus
          className="input grow"
          style={{ paddingLeft: 32 }}
          placeholder="Search or scan"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && list.length) onPick({ kind: list[0].kind, id: list[0].id })
          }}
        />
      </div>
      <div style={{ maxHeight: 420, overflow: 'auto' }}>
        {list.map((x) => (
          <div key={x.kind + x.id} className="list-item" {...rowButton(() => onPick({ kind: x.kind, id: x.id }))}>
            {x.color && <span className="dot" style={{ background: x.color, width: 14, height: 14 }} />}
            <span className="grow">{x.name}</span>
            <span className="muted small">{x.sub}</span>
          </div>
        ))}
        {!list.length && <div className="empty">Nothing found</div>}
      </div>
    </Modal>
  )
}
