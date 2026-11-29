// Sales screen pages: the owner arranges favourite tiles (items, categories,
// discounts) on named pages. Pages sync to every POS (all shops or one shop).
import { useState } from 'react'
import { Search, Tag, Layers, Package } from 'lucide-react'
import { Modal } from './ui'
import { money } from './lib'
import { codesOf } from './extras'

export const SLOTS = 30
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
    ? items.filter((i) => !i.parentId && i.available !== false && (!ql || (i.name + ' ' + (i.sku || '') + ' ' + codesOf(i).join(' ')).toLowerCase().includes(ql))).slice(0, 60).map((i) => ({ kind: 'item', id: i.id, name: i.name, sub: i.hasVariants ? 'variants' : i.price == null ? 'Variable' : m(i.price) }))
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
