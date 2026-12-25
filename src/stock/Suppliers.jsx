// Back Office → Suppliers.
import { useState } from 'react'
import { Plus, Send, Trash2 } from 'lucide-react'
import { money, r2, fmtDate, uid } from '../core/format'
import { Toolbar, Modal, askConfirm, toast, Field, rowButton } from '../core/ui'
import { normText } from './ocr/parse'
import { searchItems } from '../items/catalog'
import { itemsOfSupplier, tagSupplier, untagSupplier, lastBuyFrom, pricesBySupplier } from './supplierItems'

export function Suppliers({ db, setDb, go }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [edit, setEdit] = useState(null)
  const [listFor, setListFor] = useState(null) // supplier id whose items are shown
  const stats = (sp) => {
    const n = normText(sp.name)
    const pos = db.purchaseOrders.filter((p) => normText(p.supplier) === n)
    const inv = db.receivings.filter((r) => r.status === 'accepted' && normText(r.supplier) === n)
    const spent =
      pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + (l.received || 0) * l.cost, 0), 0) +
      inv
        .filter((r) => !r.poId)
        .reduce((a, r) => a + r.rows.filter((x) => x.include).reduce((x, y) => x + (y.amount || 0), 0), 0)
    const items = itemsOfSupplier(db, sp.id).length
    const last = Math.max(0, ...pos.map((p) => p.createdAt), ...inv.map((r) => r.acceptedAt || 0))
    return { orders: pos.length + inv.length, spent: r2(spent), items, last }
  }
  const wa = (phone) =>
    'https://wa.me/' +
    String(phone || '')
      .replace(/\D/g, '')
      .replace(/^0/, '60')
  return (
    <>
      <Toolbar>
        <button
          className="btn primary"
          onClick={() =>
            setEdit({ id: null, name: '', contact: '', phone: '', email: '', address: '', terms: '', note: '' })
          }
        >
          <Plus size={16} />
          ADD SUPPLIER
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Supplier</th>
              <th className="hide-sm">Contact</th>
              <th className="num">Items</th>
              <th className="num hide-sm">Orders</th>
              <th className="num">Purchases</th>
              <th className="hide-sm">Last order</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {db.suppliers.map((sp) => {
              const st = stats(sp)
              return (
                <tr key={sp.id} className="click" onClick={() => setEdit({ ...sp })}>
                  <td>
                    <button
                      type="button"
                      className="row-open"
                      onClick={(e) => {
                        e.stopPropagation()
                        setEdit({ ...sp })
                      }}
                    >
                      {sp.name}
                    </button>
                    {sp.terms && <div className="small muted">{sp.terms}</div>}
                  </td>
                  <td className="hide-sm small">{[sp.contact, sp.phone].filter(Boolean).join(' · ') || '—'}</td>
                  <td className="num">{st.items}</td>
                  <td className="num hide-sm">{st.orders}</td>
                  <td className="num">{m(st.spent)}</td>
                  <td className="hide-sm small">{st.last ? fmtDate(st.last) : '—'}</td>
                  <td className="right" onClick={(e) => e.stopPropagation()}>
                    <button className="btn sm" onClick={() => setListFor(sp.id)}>
                      ITEMS
                    </button>{' '}
                    {sp.phone && (
                      <a className="btn sm" href={wa(sp.phone)} target="_blank" rel="noopener">
                        <Send size={13} />
                        WhatsApp
                      </a>
                    )}{' '}
                    <button className="btn sm" onClick={() => go?.('purchase')}>
                      New PO
                    </button>
                  </td>
                </tr>
              )
            })}
            {!db.suppliers.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No suppliers yet — they are also added automatically from scanned invoices and purchase orders.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {listFor && <SupplierItems db={db} setDb={setDb} spId={listFor} onClose={() => setListFor(null)} />}
      {edit && (
        <Modal
          guard
          title={edit.id ? 'Edit supplier' : 'Add supplier'}
          onClose={() => setEdit(null)}
          footer={
            <>
              {edit.id && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (await askConfirm(`Delete ${edit.name}?`)) {
                      setDb((d) => {
                        d.suppliers = d.suppliers.filter((x) => x.id !== edit.id)
                        d.items.forEach((i) => untagSupplier(i, edit.id))
                        return d
                      })
                      setEdit(null)
                    }
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              )}
              <div style={{ flex: 1 }} />
              <button
                className="btn primary"
                disabled={!edit.name.trim()}
                onClick={() => {
                  setDb((d) => {
                    if (edit.id)
                      Object.assign(
                        d.suppliers.find((x) => x.id === edit.id),
                        edit,
                      )
                    else d.suppliers.push({ ...edit, id: uid('sp_') })
                    return d
                  })
                  setEdit(null)
                  toast('Supplier saved')
                }}
              >
                SAVE
              </button>
            </>
          }
        >
          <Field label="Company name">
            <input
              autoFocus
              className="input"
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </Field>
          <div className="grid2">
            <Field label="Contact person">
              <input
                className="input"
                value={edit.contact}
                onChange={(e) => setEdit({ ...edit, contact: e.target.value })}
              />
            </Field>
            <Field label="Phone / WhatsApp">
              <input
                className="input"
                value={edit.phone}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
              />
            </Field>
            <Field label="Email">
              <input
                className="input"
                value={edit.email}
                onChange={(e) => setEdit({ ...edit, email: e.target.value })}
              />
            </Field>
            <Field label="Payment terms">
              <input
                className="input"
                value={edit.terms}
                onChange={(e) => setEdit({ ...edit, terms: e.target.value })}
                placeholder="e.g. COD, 30 days"
              />
            </Field>
          </div>
          <Field label="Address">
            <textarea
              className="input"
              rows={2}
              value={edit.address}
              onChange={(e) => setEdit({ ...edit, address: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} />
          </Field>
        </Modal>
      )}
    </>
  )
}

// What can be bought from one supplier: tag items to it, and see the last price paid to it
function SupplierItems({ db, setDb, spId, onClose }) {
  const sp = db.suppliers.find((x) => x.id === spId)
  const [q, setQ] = useState('')
  if (!sp) return null
  const cur = db.settings.currency || 'RM'
  const list = itemsOfSupplier(db, spId).sort((a, b) => a.name.localeCompare(b.name))
  const matches = q.trim()
    ? searchItems(
        db.items.filter((i) => !i.hasVariants && !list.some((l) => l.id === i.id)),
        q,
        8,
      )
    : []
  const add = (it) => {
    setDb((d) => {
      tagSupplier(
        d.items.find((x) => x.id === it.id),
        spId,
      )
      return d
    })
    setQ('')
  }
  const remove = (it) =>
    setDb((d) => {
      const x = d.items.find((y) => y.id === it.id)
      // a variant gets its suppliers from the product it belongs to
      const own = x && (x.supplierId === spId || (x.supplierIds || []).includes(spId))
      untagSupplier(own ? x : d.items.find((p) => p.id === x?.parentId), spId)
      return d
    })
  const price = (v) =>
    Number(v)
      .toFixed(4)
      .replace(/0{1,2}$/, '')
  return (
    <Modal
      title={`Items from ${sp.name}`}
      onClose={onClose}
      footer={
        <>
          <div style={{ flex: 1 }} />
          <button className="btn primary" onClick={onClose}>
            DONE
          </button>
        </>
      }
    >
      <div style={{ position: 'relative', marginBottom: 10 }}>
        <input
          autoFocus
          className="input"
          aria-label="Add an item to this supplier"
          placeholder="Add an item — search by name, SKU or barcode"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {matches.length > 0 && (
          <div
            className="card"
            style={{ position: 'absolute', left: 0, right: 0, top: 46, zIndex: 5, padding: '4px 0' }}
          >
            {matches.map((i) => (
              <div key={i.id} className="list-item" style={{ padding: '10px 12px' }} {...rowButton(() => add(i))}>
                <span className="grow">{i.name}</span>
                <span className="muted small">{i.sku}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="tbl-wrap" style={{ maxHeight: 420 }}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th className="num">Last price</th>
              <th className="hide-sm">When</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((it) => {
              const last = lastBuyFrom(db, it.id, sp.name)
              const others = pricesBySupplier(db, it).filter((r) => r.last)
              const lowest = last && others.length > 1 && last.value <= Math.min(...others.map((r) => r.last.value))
              return (
                <tr key={it.id}>
                  <td>
                    {it.name}
                    <div className="small muted">{it.sku}</div>
                  </td>
                  <td className="num">
                    {last ? (
                      <>
                        <b>
                          {cur} {price(last.value)}
                        </b>
                        {lowest && (
                          <span className="badge green" style={{ marginLeft: 6 }}>
                            Lowest
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="muted small">no price yet</span>
                    )}
                  </td>
                  <td className="hide-sm small muted">{last ? fmtDate(last.at) : ''}</td>
                  <td className="right">
                    <button className="iconbtn" aria-label={'Remove ' + it.name} onClick={() => remove(it)}>
                      <Trash2 size={16} />
                    </button>
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={4} className="muted">
                  Nothing is tagged to this supplier yet. Search above to add the items you buy from {sp.name}. Items
                  you receive from them are added by themselves.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  )
}
