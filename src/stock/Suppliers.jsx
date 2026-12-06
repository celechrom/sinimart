// Back Office → Suppliers.
import { useState } from 'react'
import { Plus, Send, Trash2 } from 'lucide-react'
import { money, r2, fmtDate, uid } from '../core/format'
import { Toolbar, Modal, askConfirm, toast, Field } from '../core/ui'
import { normText } from './ocr/parse'

// ---------------- Suppliers ----------------
export function Suppliers({ db, setDb, go }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [edit, setEdit] = useState(null)
  const stats = (sp) => {
    const n = normText(sp.name)
    const pos = db.purchaseOrders.filter((p) => normText(p.supplier) === n)
    const inv = db.receivings.filter((r) => r.status === 'accepted' && normText(r.supplier) === n)
    const spent = pos.reduce((a, p) => a + p.lines.reduce((x, l) => x + (l.received || 0) * l.cost, 0), 0) + inv.filter((r) => !r.poId).reduce((a, r) => a + r.rows.filter((x) => x.include).reduce((x, y) => x + (y.amount || 0), 0), 0)
    const items = db.items.filter((i) => i.supplierId === sp.id).length
    const last = Math.max(0, ...pos.map((p) => p.createdAt), ...inv.map((r) => r.acceptedAt || 0))
    return { orders: pos.length + inv.length, spent: r2(spent), items, last }
  }
  const wa = (phone) => 'https://wa.me/' + String(phone || '').replace(/\D/g, '').replace(/^0/, '60')
  return (
    <>
      <Toolbar><button className="btn primary" onClick={() => setEdit({ id: null, name: '', contact: '', phone: '', email: '', address: '', terms: '', note: '' })}><Plus size={16} />ADD SUPPLIER</button></Toolbar>
      <div className="card tbl-wrap"><table className="tbl"><thead><tr><th>Supplier</th><th className="hide-sm">Contact</th><th className="num">Items</th><th className="num hide-sm">Orders</th><th className="num">Purchases</th><th className="hide-sm">Last order</th><th /></tr></thead>
        <tbody>{db.suppliers.map((sp) => { const st = stats(sp); return (
          <tr key={sp.id} className="click" onClick={() => setEdit({ ...sp })}><td><b style={{ fontWeight: 600 }}>{sp.name}</b>{sp.terms && <div className="small muted">{sp.terms}</div>}</td><td className="hide-sm small">{[sp.contact, sp.phone].filter(Boolean).join(' · ') || '—'}</td>
            <td className="num">{st.items}</td><td className="num hide-sm">{st.orders}</td><td className="num">{m(st.spent)}</td><td className="hide-sm small">{st.last ? fmtDate(st.last) : '—'}</td>
            <td className="right" onClick={(e) => e.stopPropagation()}>{sp.phone && <a className="btn sm" href={wa(sp.phone)} target="_blank" rel="noopener"><Send size={13} />WhatsApp</a>} <button className="btn sm" onClick={() => go?.('purchase')}>New PO</button></td></tr>) })}
          {!db.suppliers.length && <tr><td colSpan={7} className="muted">No suppliers yet — they are also added automatically from scanned invoices and purchase orders.</td></tr>}</tbody></table></div>
      {edit && <Modal title={edit.id ? 'Edit supplier' : 'Add supplier'} onClose={() => setEdit(null)} footer={<>
        {edit.id && <button className="btn danger" onClick={async () => { if (await askConfirm(`Delete ${edit.name}?`)) { setDb((d) => { d.suppliers = d.suppliers.filter((x) => x.id !== edit.id); d.items.forEach((i) => { if (i.supplierId === edit.id) i.supplierId = null }); return d }); setEdit(null) } }}><Trash2 size={16} />Delete</button>}
        <div style={{ flex: 1 }} /><button className="btn primary" disabled={!edit.name.trim()} onClick={() => { setDb((d) => { if (edit.id) Object.assign(d.suppliers.find((x) => x.id === edit.id), edit); else d.suppliers.push({ ...edit, id: uid('sp_') }); return d }); setEdit(null); toast('Supplier saved') }}>SAVE</button></>}>
        <Field label="Company name"><input autoFocus className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
        <div className="grid2">
          <Field label="Contact person"><input className="input" value={edit.contact} onChange={(e) => setEdit({ ...edit, contact: e.target.value })} /></Field>
          <Field label="Phone / WhatsApp"><input className="input" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
          <Field label="Email"><input className="input" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
          <Field label="Payment terms"><input className="input" value={edit.terms} onChange={(e) => setEdit({ ...edit, terms: e.target.value })} placeholder="e.g. COD, 30 days" /></Field>
        </div>
        <Field label="Address"><textarea className="input" rows={2} value={edit.address} onChange={(e) => setEdit({ ...edit, address: e.target.value })} /></Field>
        <Field label="Notes"><input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
      </Modal>}
    </>
  )
}
