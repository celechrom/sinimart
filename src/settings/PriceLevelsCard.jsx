// Settings: price levels such as WHOLESALE.
import { useState } from 'react'
import { Tag, Trash2, Plus } from 'lucide-react'
import { askConfirm } from '../core/ui'
import { nameCase } from '../core/model'
import { uid } from '../core/format'

// Price levels
export function PriceLevelsCard({ db, setDb }) {
  const levels = db.settings.priceLevels || []
  const [name, setName] = useState('')
  return (
    <div className="card card-pad">
      <h4>
        <Tag size={16} /> Price levels (e.g. WHOLESALE)
      </h4>
      <div className="muted small" style={{ marginBottom: 10 }}>
        Give some customers their own prices. Set each item's level price in the item editor; give the customer the
        level in Customers. Items without a level price keep their normal price.
      </div>
      {levels.map((lv) => (
        <div key={lv.id} className="list-item" style={{ cursor: 'default' }}>
          <b className="grow">{lv.name}</b>
          <span className="muted small">
            {db.items.filter((i) => i.levelPrices?.[lv.id] != null).length} items ·{' '}
            {db.customers.filter((c) => c.priceLevelId === lv.id).length} customers
          </span>
          <button
            className="iconbtn"
            aria-label="Remove"
            onClick={async () => {
              if (await askConfirm(`Delete price level ${lv.name}? Its prices are removed from all items.`))
                setDb((d) => {
                  d.settings.priceLevels = levels.filter((x) => x.id !== lv.id)
                  for (const i of d.items) if (i.levelPrices) delete i.levelPrices[lv.id]
                  for (const c of d.customers) if (c.priceLevelId === lv.id) c.priceLevelId = null
                  return d
                })
            }}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <input
          className="input grow caps"
          placeholder="New level, e.g. WHOLESALE, RUNCIT, STAFF"
          value={name}
          onChange={(e) => setName(nameCase(db, e.target.value))}
        />
        <button
          className="btn"
          disabled={!name.trim()}
          onClick={() => {
            setDb((d) => {
              d.settings.priceLevels = [...levels, { id: uid('pl_'), name: name.trim() }]
              return d
            })
            setName('')
          }}
        >
          <Plus size={16} />
          Add
        </button>
      </div>
    </div>
  )
}
