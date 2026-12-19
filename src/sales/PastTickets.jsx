// Past tickets: every copy of a saved ticket that was ever kept (saved, replaced, deleted, merged,
// cleared, paid), newest first. Open a copy to see its items and what changed, and bring it back.
import { useState } from 'react'
import { RotateCcw, Search } from 'lucide-react'
import { money, addDays, rightNow } from '../core/format'
import { askConfirm, toast, rowButton } from '../core/ui'
import { WHY, shrank, restoreTicket } from './ticketArchive'
import { ALL, storeName } from '../core/shops'
import { describeEvent, when } from './ticketEvents'

const BADGE = {
  save: 'gray',
  replaced: 'gray',
  delete: 'red',
  merged: 'amber',
  merge: 'gray',
  clear: 'amber',
  paid: 'green',
}
const FILTERS = [
  ['all', 'Everything'],
  ['save', 'Saved'],
  ['delete', 'Deleted'],
  ['clear', 'Cleared'],
  ['merged', 'Merged'],
  ['paid', 'Paid'],
]

export function PastTickets({ db, setDb, user, storeId, onRestored }) {
  const m = (n) => money(n, db.settings)
  const [q, setQ] = useState(''),
    [days, setDays] = useState(7),
    [kind, setKind] = useState('all'),
    [open, setOpen] = useState(null),
    [limit, setLimit] = useState(100)
  const name = (id) => db.employees.find((e) => e.id === id)?.name || (id ? 'Former staff' : '—')
  const since = addDays(new Date(rightNow()), -days).getTime()
  const needle = q.trim().toLowerCase()
  const all = (db.ticketHistory || [])
    .filter((h) => h.at >= since && (storeId === ALL || !storeId || h.storeId === storeId))
    .filter(
      (h) =>
        kind === 'all' ||
        h.why === kind ||
        (kind === 'save' && h.why === 'replaced') ||
        (kind === 'merged' && h.why === 'merge'),
    )
    .filter(
      (h) =>
        !needle ||
        [
          h.name,
          h.comment,
          name(h.by),
          name(h.owner),
          h.receiptNo ? '#' + h.receiptNo : '',
          ...h.lines.map((l) => l.name),
        ]
          .join(' ')
          .toLowerCase()
          .includes(needle),
    )
    .sort((a, b) => b.at - a.at)
  const list = all.slice(0, limit)

  const restore = async (h) => {
    if (
      !(await askConfirm(
        `Bring back "${h.name || 'this ticket'}" with ${h.n} item${h.n === 1 ? '' : 's'} (${m(h.total)})? It comes back as a new saved ticket.`,
        { ok: 'Bring back' },
      ))
    )
      return
    let made = null
    setDb((d) => {
      made = restoreTicket(d, h, user, h.storeId || storeId)
      return d
    })
    if (made) {
      toast(`Brought back as "${made.name}"`)
      onRestored?.(made)
    }
  }

  return (
    <>
      <div className="toolbar">
        <div className="row" style={{ flex: '1 1 220px', minWidth: 0, position: 'relative' }}>
          <input
            className="input"
            style={{ width: '100%' }}
            aria-label="Search past tickets"
            placeholder="Search name, item, staff, receipt no."
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Search size={15} style={{ position: 'absolute', right: 10, color: 'var(--muted)', pointerEvents: 'none' }} />
        </div>
        <select aria-label="Period" className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[1, 2, 7, 14, 30, 90].map((d) => (
            <option key={d} value={d}>
              {d === 1 ? 'Last 24 hours' : `Last ${d} days`}
            </option>
          ))}
        </select>
        <select aria-label="What happened" className="input" value={kind} onChange={(e) => setKind(e.target.value)}>
          {FILTERS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="muted small" style={{ marginBottom: 8 }}>
        A copy is kept every time a ticket is saved, deleted, cleared, merged or paid. Tap one to see its items and what
        changed.
      </div>
      {list.map((h) => {
        const was = shrank(db, h)
        const isOpen = open === h.id
        return (
          <div key={h.id} className="ta-row" style={{ borderBottom: '1px solid var(--line)' }}>
            <div
              className="list-item"
              style={{ borderBottom: 'none' }}
              aria-expanded={isOpen}
              {...rowButton(() => setOpen(isOpen ? null : h.id))}
            >
              <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <b>{h.name || 'Ticket'}</b>
                <span className={'badge ' + (BADGE[h.why] || 'gray')} style={{ marginLeft: 6 }}>
                  {WHY[h.why] || h.why}
                </span>
                {was && (
                  <span className="badge red" style={{ marginLeft: 6 }}>
                    smaller than before
                  </span>
                )}
                <div className="small muted">
                  {when(h.at)} · {name(h.by)}
                  {storeId === ALL ? ' · ' + storeName(db, h.storeId) : ''} · {h.n} item{h.n === 1 ? '' : 's'}
                  {h.receiptNo ? ` · receipt #${h.receiptNo}` : ''}
                  {h.into ? ` · into "${h.into}"` : ''}
                </div>
                {was && (
                  <div className="small" style={{ color: 'var(--danger)' }}>
                    Before: {was.n} item{was.n === 1 ? '' : 's'} · {m(was.total)} ({when(was.at)}, {name(was.by)})
                  </div>
                )}
              </div>
              <b className="tnum" style={{ flex: 'none' }}>
                {m(h.total)}
              </b>
            </div>
            {isOpen && (
              <div style={{ padding: '0 4px 12px' }}>
                <div className="ih-list">
                  {h.lines.map((l, i) => (
                    <div key={l.key || i} className="ih-item">
                      <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
                        <b className="grow">{l.name}</b>
                        <span className="tnum">× {Math.abs(l.qty)}</span>
                        <span className="tnum muted">{m(l.price * l.qty)}</span>
                      </div>
                      {l.addedBy && (
                        <div className="small muted">
                          Added by {name(l.addedBy)}
                          {l.addedAt ? ' · ' + when(l.addedAt) : ''}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                {h.comment && (
                  <div className="small" style={{ marginTop: 8 }}>
                    Note: {h.comment}
                  </div>
                )}
                {h.changes?.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <div className="small muted" style={{ marginBottom: 4 }}>
                      What happened since the copy before
                    </div>
                    {h.changes.map((e, i) => (
                      <div
                        key={i}
                        className="small ih-step"
                        style={{ paddingLeft: 12, borderLeft: '2px solid var(--line)', marginTop: 3 }}
                      >
                        {describeEvent(e, m)} · <b>{name(e.by)}</b> · {when(e.at)}
                      </div>
                    ))}
                  </div>
                )}
                {h.why !== 'paid' ? (
                  <div style={{ marginTop: 10 }}>
                    <button className="btn primary" onClick={() => restore(h)}>
                      <RotateCcw size={16} />
                      Bring back as a saved ticket
                    </button>
                  </div>
                ) : (
                  <div className="small muted" style={{ marginTop: 10 }}>
                    This ticket was paid{h.receiptNo ? ` (receipt #${h.receiptNo})` : ''}. Find the sale under Receipts.
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}
      {!list.length && (
        <div className="empty" style={{ height: 'auto' }}>
          {(db.ticketHistory || []).length
            ? 'No tickets match'
            : 'Nothing kept yet. Tickets saved from now on are kept here.'}
        </div>
      )}
      {all.length > list.length && (
        <div style={{ textAlign: 'center', padding: 12 }}>
          <button className="btn" onClick={() => setLimit(limit + 100)}>
            Show more ({all.length - list.length} more)
          </button>
        </div>
      )}
    </>
  )
}
