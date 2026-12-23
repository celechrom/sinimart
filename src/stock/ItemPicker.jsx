// Pick the item an invoice line means, or make a new one from the line.
import { useState, useMemo } from 'react'
import { matchesText, searchItems } from '../items/catalog'
import { nameScore, MATCH_OK } from './ocr/match'
import { Modal, rowButton } from '../core/ui'
import { Plus } from 'lucide-react'
import { ALL } from '../core/shops'
import { stockOf, holderOf } from './levels'

export function ItemPicker({ db, row, isManager, onClose, onPick, onCreate }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    if (q.trim())
      // what the search finds, best first, then names that only look like it
      return [
        ...searchItems(db.items, q).map((i) => ({ i, s: 1 })),
        ...db.items
          .filter((i) => !matchesText(i, q))
          .map((i) => ({ i, s: nameScore(q, i.name) }))
          .filter((x) => x.s > 0.3)
          .sort((a, b) => b.s - a.s),
      ].slice(0, 30)
    return (row.candidates || [])
      .map((c) => ({ i: db.items.find((x) => x.id === c.itemId), s: c.score }))
      .filter((x) => x.i)
  }, [q, db.items, row])
  return (
    <Modal
      title="Choose item"
      onClose={onClose}
      footer={
        isManager && (
          <button className="btn" onClick={onCreate}>
            <Plus size={16} />
            Create new item from this line
          </button>
        )
      }
    >
      <div className="small muted" style={{ marginBottom: 8 }}>
        Invoice says: <b>{row.desc || '—'}</b>
        {row.code ? ` · ${row.code}` : ''}
        {row.barcode ? ` · ${row.barcode}` : ''}
      </div>
      <input autoFocus className="input" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
      {!q && list.length > 0 && (
        <div className="small muted" style={{ margin: '10px 0 0' }}>
          Best matches
        </div>
      )}
      {list.map(({ i, s }) => (
        <div key={i.id} className="list-item" {...rowButton(() => onPick(i.id))}>
          <div className="grow">
            <b style={{ fontWeight: 500 }}>{i.name}</b>
            <div className="small muted">
              {i.sku}
              {i.barcode ? ' · ' + i.barcode : ''} · in stock {stockOf(holderOf(db.items, i), ALL)} · cost{' '}
              {i.cost?.toFixed(2)}
            </div>
          </div>
          {!q && <span className={'badge ' + (s >= MATCH_OK ? 'green' : 'amber')}>{Math.round(s * 100)}%</span>}
        </div>
      ))}
      {!list.length && (
        <div className="empty">No match — try another word{isManager ? ' or create a new item' : ''}</div>
      )}
    </Modal>
  )
}
