// DESIGN TAG: what a price tag shows, in which order and how big.
import { useState } from 'react'
import { tagLayout, DEFAULT_TAG, TAG_NAMES, TAG_FIELDS, SIZES } from './tagLayout'
import { toast, Modal } from '../core/ui'
import { fmtDate, rightNow } from '../core/format'
import { ArrowUp, ArrowDown, Trash2, Plus } from 'lucide-react'
import { readText } from '../core/device'
import { LabelBody } from './LabelBody'

// the owner's tag designer: show / hide, order, size, own text lines
export function TagDesigner({ db, setDb, onClose }) {
  const [rows, setRows] = useState(() => tagLayout(db.settings).map((x) => ({ ...x })))
  const set = (i, p) => setRows((r) => r.map((x, k) => (k === i ? { ...x, ...p } : x)))
  const move = (i, d) =>
    setRows((r) => {
      const j = i + d
      if (j < 0 || j >= r.length) return r
      const n = [...r]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  const addText = () =>
    setRows((r) => [
      ...r,
      {
        id: 't' + Date.now().toString(36),
        type: 'text',
        text: 'Your text',
        show: true,
        size: 's',
        bold: true,
        align: 'center',
        band: false,
      },
    ])
  const addField = () =>
    setRows((r) => [
      ...r,
      {
        id: 'f' + Date.now().toString(36),
        type: 'field',
        field: 'category',
        text: '',
        show: true,
        size: 's',
        bold: false,
        align: 'left',
      },
    ])
  const save = () => {
    setDb((d) => {
      d.settings.tagLayout = rows
      return d
    })
    toast('Price tag design saved')
    onClose()
  }
  const reset = () => setRows(DEFAULT_TAG.map((x) => ({ ...x })))
  const sample = {
    name: 'SAMPLE ITEM 500G',
    price: 12.9,
    promo: null,
    extra: 'CARTON 12: RM 139.00',
    code: '9556001234567',
    sku: 'SKU-1',
    fields: {
      sku: 'SKU-1',
      category: 'Drinks',
      supplier: 'Yee Lee',
      description: 'Sample description',
      shop: db.stores[0]?.name || 'Shop',
      date: fmtDate(new Date(rightNow())),
    },
  }
  const s2 = { ...db.settings, tagLayout: rows }
  return (
    <Modal
      title="Design the price tag"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn ghost" onClick={reset}>
            Reset to standard
          </button>
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save}>
            Save design
          </button>
        </>
      }
    >
      <div className="row" style={{ gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 420px' }}>
          <div className="small muted" style={{ marginBottom: 8 }}>
            Tick what to show, move sections up or down, change the size, or add your own lines (e.g. “Halal”, “Fresh
            daily”, a slogan, or the supplier).
          </div>
          {rows.map((x, i) => (
            <div
              key={x.id}
              className="row"
              style={{
                gap: 6,
                alignItems: 'center',
                padding: '6px 0',
                borderBottom: '1px solid var(--line)',
                flexWrap: 'wrap',
              }}
            >
              <label className="tick">
                <input
                  type="checkbox"
                  checked={x.show !== false}
                  onChange={(e) => set(i, { show: e.target.checked })}
                  aria-label={'Show ' + (TAG_NAMES[x.type] || x.text || x.field)}
                />
              </label>
              <div style={{ flex: '1 1 140px', minWidth: 120 }}>
                {x.type === 'text' ? (
                  <input
                    className="input"
                    value={x.text}
                    onChange={(e) => set(i, { text: e.target.value })}
                    placeholder="Your text"
                    aria-label="Your text"
                  />
                ) : x.type === 'field' ? (
                  <div className="row" style={{ gap: 4 }}>
                    <input
                      className="input"
                      style={{ width: 90 }}
                      value={x.text}
                      onChange={(e) => set(i, { text: e.target.value })}
                      placeholder="Label:"
                      aria-label="Label before"
                    />
                    <select
                      className="input"
                      style={{ minWidth: 120, width: 'auto' }}
                      value={x.field}
                      onChange={(e) => set(i, { field: e.target.value })}
                      aria-label="Item information"
                    >
                      {Object.entries(TAG_FIELDS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <b className="small">{TAG_NAMES[x.type]}</b>
                )}
              </div>
              {x.type !== 'badge' && x.type !== 'barcode' && (
                <select
                  className="input"
                  style={{ width: 'auto' }}
                  value={x.size || 'm'}
                  onChange={(e) => set(i, { size: e.target.value })}
                  aria-label="Size"
                >
                  <option value="s">Small</option>
                  <option value="m">Medium</option>
                  <option value="l">Large</option>
                </select>
              )}
              <select
                className="input"
                style={{ width: 'auto' }}
                value={x.align || 'left'}
                onChange={(e) => set(i, { align: e.target.value })}
                aria-label="Align"
              >
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
              {(x.type === 'text' || x.type === 'name') && (
                <label className="small tick">
                  <input type="checkbox" checked={!!x.band} onChange={(e) => set(i, { band: e.target.checked })} />{' '}
                  Black band
                </label>
              )}
              <button className="iconbtn" aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp size={15} />
              </button>
              <button className="iconbtn" aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown size={15} />
              </button>
              {(x.type === 'text' || x.type === 'field') && (
                <button
                  className="iconbtn"
                  aria-label="Remove"
                  onClick={() => setRows((r) => r.filter((_, k) => k !== i))}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={addText}>
              <Plus size={15} />
              Add a text line
            </button>
            <button className="btn" onClick={addField}>
              <Plus size={15} />
              Add item information
            </button>
          </div>
        </div>
        <div style={{ flex: '0 0 auto' }}>
          <div className="small muted" style={{ marginBottom: 6 }}>
            Preview ({SIZES[readText('sinimart-label-size', 'tag-50x30')]?.label || ''})
          </div>
          {(() => {
            const z = SIZES[readText('sinimart-label-size', 'tag-50x30')] || SIZES['tag-50x30']
            return (
              <div className="lb-preview" style={{ zoom: 1.6 }}>
                <div
                  className="lb-cell"
                  style={{
                    width: z.w + 'mm',
                    height: z.h + 'mm',
                    background: '#fff',
                    color: '#000',
                    boxShadow: 'var(--shadow)',
                    borderRadius: 3,
                  }}
                >
                  <LabelBody l={sample} kind="tag" s={s2} />
                </div>
              </div>
            )
          })()}
          <div className="small muted" style={{ marginTop: 8, maxWidth: 260 }}>
            If the tag looks full, hide a section or make the sizes smaller — what you see here is what prints.
          </div>
        </div>
      </div>
    </Modal>
  )
}
