// Back Office → Quotations, Invoices, Bills (owner and managers). The rules are in docRules.js.
import { useState } from 'react'
import { Plus, Building2, Search } from 'lucide-react'
import { money, r2, fmtDate, isoDay, addDays, rightNow } from '../core/format'
import { toast, rowButton } from '../core/ui'
import { useStore } from '../core/store'
import { KINDS, STATUS, docSettings, docTo, saveDoc } from './docRules'
import { DocView, makeInvoice } from './DocView'
import { DocEditor } from './DocEditor'
import { BusinessDetails } from './BusinessDetails'
import { ALL, storeName } from '../core/shops'
import { can } from '../core/perms'

export const Quotations = (p) => <DocumentsPage {...p} kind="quote" />
export const Invoices = (p) => <DocumentsPage {...p} kind="invoice" />
export const Bills = (p) => <DocumentsPage {...p} kind="bill" />

const INTRO = {
  quote: 'Prices offered to a customer. Nothing changes until it becomes an invoice or a bill.',
  invoice: "A sale on the customer's account: the stock goes out and the amount goes on their hutang until they pay.",
  bill: "For the customer to pay now. When it is paid it becomes a sale; cash goes into the shop's open shift.",
}
const FILTERS = {
  quote: [
    ['all', 'All'],
    ['open', 'Open'],
    ['done', 'Invoiced / billed'],
    ['cancelled', 'Cancelled'],
  ],
  invoice: [
    ['all', 'All'],
    ['unpaid', 'Not paid yet'],
    ['paid', 'Paid'],
  ],
  bill: [
    ['all', 'All'],
    ['unpaid', 'Unpaid'],
    ['paid', 'Paid'],
    ['cancelled', 'Cancelled'],
  ],
}
const inFilter = (d, f) =>
  f === 'all' ||
  (f === 'done'
    ? ['invoiced', 'billed'].includes(d.status)
    : f === 'unpaid'
      ? ['unpaid', 'part'].includes(d.status)
      : d.status === f)
const overdue = (d) =>
  d.kind === 'invoice' && ['unpaid', 'part'].includes(d.status) && d.dueDate && d.dueDate < isoDay(Date.now())
const badge = (d) =>
  overdue(d)
    ? 'red'
    : {
        open: 'amber',
        unpaid: 'amber',
        part: 'amber',
        paid: 'green',
        invoiced: 'green',
        billed: 'green',
        cancelled: '',
      }[d.status] || ''

function DocumentsPage({ db, setDb, user, kind }) {
  const s = db.settings,
    m = (n) => money(n, s),
    k = KINDS[kind]
  const { storeId } = useStore()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [edit, setEdit] = useState(null)
  const [viewId, setViewId] = useState(null)
  const [details, setDetails] = useState(false)
  const ds = docSettings(db)
  const mine = (db.documents || []).filter((d) => d.kind === kind && (storeId === ALL || d.storeId === storeId))
  const list = mine
    .filter((d) => inFilter(d, filter))
    .filter((d) => {
      const t = q.trim().toLowerCase()
      if (!t) return true
      const to = docTo(db, d)
      return [d.no, to.name, to.company, to.phone].some((x) =>
        String(x || '')
          .toLowerCase()
          .includes(t),
      )
    })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  const unpaid = mine.filter((d) => ['unpaid', 'part'].includes(d.status))
  const owed = r2(unpaid.reduce((t, d) => t + (d.total || 0) - (d.paid || 0), 0))
  const late = unpaid.filter(overdue)
  const blank = () => {
    const shop = storeId !== ALL ? storeId : db.stores[0]?.id
    return {
      kind,
      date: Date.now(),
      storeId: shop,
      customerId: null,
      to: { name: '', company: '', phone: '', address: '' },
      lines: [],
      discount: '',
      notes: '',
      validUntil: isoDay(addDays(Date.now(), Number(ds.validDays) || 14)),
      dueDate: isoDay(addDays(Date.now(), Number(ds.terms) || 30)),
    }
  }
  const view = viewId && (db.documents || []).find((d) => d.id === viewId)
  return (
    <div>
      <div className="toolbar" style={{ alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <b style={{ fontSize: 17 }}>{k.plural}</b>
          <div className="muted small">{INTRO[kind]}</div>
        </div>
        {can(db, user, 'bo.settings') && (
          <button className="btn" onClick={() => setDetails(true)}>
            <Building2 size={16} />
            Business details
          </button>
        )}
        <button className="btn primary" onClick={() => setEdit(blank())}>
          <Plus size={18} />
          NEW {k.name.toUpperCase()}
        </button>
      </div>
      {kind !== 'quote' && (
        <div className="card kpis">
          <div className="kpi">
            <div className="l">Not paid yet</div>
            <div className="v">{m(owed)}</div>
            <div className="small muted">
              {unpaid.length} {unpaid.length === 1 ? k.name.toLowerCase() : k.plural.toLowerCase()}
            </div>
          </div>
          {kind === 'invoice' && (
            <div className="kpi">
              <div className="l">Past the due date</div>
              <div className="v" style={{ color: late.length ? 'var(--danger)' : undefined }}>
                {m(r2(late.reduce((t, d) => t + d.total - (d.paid || 0), 0)))}
              </div>
              <div className="small muted">
                {late.length} invoice{late.length === 1 ? '' : 's'}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="toolbar">
        <div className="seg" role="tablist">
          {FILTERS[kind].map(([v, l]) => (
            <button
              key={v}
              role="tab"
              aria-selected={filter === v}
              className={filter === v ? 'on' : ''}
              onClick={() => setFilter(v)}
            >
              {l}
            </button>
          ))}
        </div>
        <div className="search-wrap" style={{ flex: 1, minWidth: 180, position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            aria-label={'Search ' + k.plural.toLowerCase()}
            placeholder="Number, customer, phone"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>No.</th>
              <th>Date</th>
              <th>For</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th className="num">Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {list.map((d) => {
              const to = docTo(db, d)
              return (
                <tr key={d.id} className="click" {...rowButton(() => setViewId(d.id))}>
                  <td>
                    <b>{d.no}</b>
                  </td>
                  <td>{fmtDate(d.date || d.createdAt)}</td>
                  <td className="wrap-words">
                    {to.name}
                    {to.company ? <div className="small muted">{to.company}</div> : null}
                  </td>
                  {storeId === ALL && <td className="hide-sm">{storeName(db, d.storeId)}</td>}
                  <td className="num">
                    {m(d.total || 0)}
                    {d.status === 'part' ? <div className="small muted">paid {m(d.paid)}</div> : null}
                  </td>
                  <td>
                    <span className={'badge ' + badge(d)}>{overdue(d) ? 'Overdue' : STATUS[d.status] || d.status}</span>
                    {d.kind === 'quote' && d.status === 'open' && d.validUntil && d.validUntil < isoDay(rightNow()) ? (
                      <div className="small muted">expired</div>
                    ) : null}
                  </td>
                </tr>
              )
            })}
            {!list.length && (
              <tr>
                <td colSpan={6} className="empty">
                  {mine.length
                    ? 'Nothing matches'
                    : `No ${k.plural.toLowerCase()} yet — press NEW ${k.name.toUpperCase()}`}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && <DocEditor db={db} doc0={edit} onClose={() => setEdit(null)} onSave={(doc) => save(doc)} />}
      {view && (
        <DocView
          db={db}
          setDb={setDb}
          user={user}
          doc={view}
          onClose={() => setViewId(null)}
          onEdit={() => {
            setEdit({ ...view, discount: view.discount || '' })
            setViewId(null)
          }}
          onOpen={setViewId}
        />
      )}
      {details && <BusinessDetails db={db} setDb={setDb} onClose={() => setDetails(false)} />}
    </div>
  )

  async function save(doc) {
    if (doc.kind === 'invoice') {
      const made = await makeInvoice(db, setDb, user, doc)
      if (made) {
        setEdit(null)
        setViewId(made.id)
      }
      return
    }
    // id and number are taken inside the change: a record that already existed can't be read after it
    let saved = null
    setDb((d) => {
      const { id, no } = saveDoc(d, doc, user)
      saved = { id, no }
      return d
    })
    setEdit(null)
    setViewId(saved.id)
    toast(`${KINDS[doc.kind].name} ${saved.no} saved`)
  }
}
