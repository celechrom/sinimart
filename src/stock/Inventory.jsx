// Back Office → Stock & valuation, and stock adjustments.
import { useState } from 'react'
import { Plus, AlertTriangle, Trash2 } from 'lucide-react'
import { money, r2, uid, fmtDT } from '../core/format'
import { useMore } from '../core/more'
import { useStore } from '../core/store'
import { Toolbar, askConfirm, toast, Modal, Field, rowButton } from '../core/ui'
import { priceOf, stockPriceOf, searchItems, findCode } from '../items/catalog'
import { bigLimit, bigMoneyOk } from '../staff/ManagerPin'
import { addBatch } from './batches'
import { lowLevel } from './stockRules'
import { ALL, storeName } from '../core/shops'
import { can } from '../core/perms'
import { stockOf, addStock, holdsStock } from './levels'
import { onTickets, leftOf } from './onTickets'
import { byId } from '../core/lookup'

// Inventory (per shop)
const REASONS = ['Receive items', 'Inventory count', 'Loss', 'Damage', 'Expired', 'Return to supplier']
export function Inventory({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const showCost = can(db, user, 'bo.viewCost')
  const [tab, setTab] = useState('valuation')
  const [adj, setAdj] = useState(null)
  const one = storeId !== ALL
  const held = onTickets(db) // items on unpaid tickets are off the stock already
  const tracked = db.items.filter(holdsStock).map((i) => ({
    ...i,
    stock: leftOf(i, storeId, held),
    price: i.sharedVariants ? stockPriceOf(db.items, i, storeId) : storeId === ALL ? i.price : priceOf(i, storeId),
  }))
  const [shownTracked, moreTracked] = useMore(tracked, [storeId, db.items.length].join('|'))
  const low = tracked
    .filter((i) => i.stock <= (one ? lowLevel(i, storeId) : i.lowStock))
    .sort((a, b) => a.stock - b.stock)
  // every shop is valued on its own — stock below zero in one shop never hides real stock in another
  const shopsIn = one ? db.stores.filter((x) => x.id === storeId) : db.stores
  // an item with one combined stock for all shops is counted once, not once per shop
  const spots = (i) => (i.sharedStock ? shopsIn.slice(0, 1) : shopsIn)
  const onHand = (i) => r2(spots(i).reduce((a, x) => a + Math.max(0, leftOf(i, x.id, held)), 0))
  const val = r2(tracked.reduce((a, i) => a + onHand(i) * (i.cost || 0), 0))
  const retail = r2(
    tracked.reduce(
      (a, i) =>
        a +
        spots(i).reduce(
          (b, x) => b + Math.max(0, leftOf(i, x.id, held)) * ((stockPriceOf(db.items, i, x.id) ?? i.price) || 0),
          0,
        ),
      0,
    ),
  )
  const heldVal = r2(tracked.reduce((a, i) => a + held.of(i, storeId) * (i.cost || 0), 0))
  const below = tracked
    .flatMap((i) =>
      spots(i)
        .map((x) => ({ i, x, q: leftOf(i, x.id, held) }))
        .filter((r) => r.q < 0),
    )
    .sort((a, b) => a.q - b.q)
  const moves = db.stockMoves.filter((x) => storeId === ALL || x.storeId === storeId)
  // faulty / expired returns wait here — back to the shelf only if they are fine, or written off
  const damaged = (db.damaged || []).filter((x) => !x.done && (storeId === ALL || x.storeId === storeId))
  const settleDamaged = (x, back) =>
    setDb((d) => {
      const e = (d.damaged || []).find((y) => y.id === x.id)
      if (!e || e.done) return d
      e.done = back ? 'back' : 'written_off'
      e.doneAt = Date.now()
      e.doneBy = user.id
      const it = d.items.find((i) => i.id === e.itemId)
      if (back && it) {
        addStock(it, e.storeId, e.qty)
        d.stockMoves.push({
          id: uid('m_'),
          date: Date.now(),
          itemId: e.itemId,
          storeId: e.storeId,
          qty: e.qty,
          reason: 'Damaged return checked — back to stock',
          note: '#' + e.receiptNo,
          by: user.id,
        })
      } else
        d.stockMoves.push({
          id: uid('m_'),
          date: Date.now(),
          itemId: e.itemId,
          storeId: e.storeId,
          qty: 0,
          reason: 'Damaged return written off',
          note: `#${e.receiptNo} · ${e.qty} pcs`,
          by: user.id,
        })
      return d
    })
  return (
    <>
      <Toolbar>
        <div className="seg">
          {[
            ['valuation', 'Valuation'],
            ['low', `Low stock (${low.length})`],
            ['neg', `Below zero (${below.length})`],
            ['damaged', `Damaged (${damaged.length})`],
            ['history', 'History'],
          ].map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <div style={{ flex: 1 }} />
        {one ? (
          <>
            <button
              className="btn"
              onClick={() =>
                setAdj({ reason: 'Inventory count', note: '', lines: tracked.map((i) => ({ itemId: i.id, qty: '' })) })
              }
            >
              FULL STOCK COUNT
            </button>
            <button className="btn primary" onClick={() => setAdj({ reason: REASONS[0], note: '', lines: [] })}>
              <Plus size={16} />
              STOCK ADJUSTMENT
            </button>
          </>
        ) : (
          <span className="muted small">Choose a shop at the top to adjust or count stock</span>
        )}
      </Toolbar>
      {tab === 'valuation' && (
        <>
          {showCost && (
            <div className="card kpis">
              <div className="kpi">
                <div className="l">Inventory value (cost) · {storeName(db, storeId)}</div>
                <div className="v">{m(val)}</div>
                {heldVal > 0 && <div className="small muted">+ {m(heldVal)} on unpaid tickets</div>}
              </div>
              <div className="kpi">
                <div className="l">Retail value</div>
                <div className="v">{m(retail)}</div>
              </div>
              <div className="kpi">
                <div className="l">Potential profit</div>
                <div className="v">{m(retail - val)}</div>
              </div>
              <div className="kpi">
                <div className="l">Margin</div>
                <div className="v">{retail ? Math.round((1 - val / retail) * 100) : 0}%</div>
              </div>
            </div>
          )}
          <div className="card tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Item</th>
                  {!one &&
                    db.stores.map((x) => (
                      <th key={x.id} className="num hide-sm">
                        {x.name.replace(/^sini mart /i, '')}
                      </th>
                    ))}
                  <th className="num">In stock</th>
                  {showCost && (
                    <>
                      <th className="num">Cost</th>
                      <th className="num">Inventory value</th>
                    </>
                  )}
                  <th className="num hide-sm">Retail value</th>
                </tr>
              </thead>
              <tbody>
                {shownTracked.map((i) => (
                  <tr key={i.id}>
                    <td>{i.name}</td>
                    {!one &&
                      db.stores.map((x) => (
                        <td key={x.id} className="num hide-sm">
                          {leftOf(byId(db.items).get(i.id), x.id, held)}
                          {i.sharedStock && <div className="muted small">shared</div>}
                        </td>
                      ))}
                    <td className="num">
                      <b>{onHand(i)}</b>
                      {held.of(i, storeId) > 0 && (
                        <div className="small muted">+ {held.of(i, storeId)} on unpaid tickets</div>
                      )}
                      {spots(i).some((x) => leftOf(i, x.id, held) < 0) && (
                        <div className="small" style={{ color: 'var(--danger)' }}>
                          {one ? 'below zero' : 'some shops below zero'}
                        </div>
                      )}
                    </td>
                    {showCost && (
                      <>
                        <td className="num">{m(i.cost)}</td>
                        <td className="num">{m(onHand(i) * i.cost)}</td>
                      </>
                    )}
                    <td className="num hide-sm">{m(onHand(i) * (i.price || 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {moreTracked}
          </div>
        </>
      )}
      {tab === 'damaged' && (
        <div className="card tbl-wrap">
          <div className="card-pad small muted">
            Items customers brought back as faulty or expired. They are not in stock. Put them back only if they are
            fine to sell; otherwise write them off.
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>Item</th>
                {!one && <th className="hide-sm">Shop</th>}
                <th className="num">Qty</th>
                <th className="hide-sm">Why</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {damaged.map((x) => (
                <tr key={x.id}>
                  <td className="small nowrap">{fmtDT(x.at)}</td>
                  <td>{byId(db.items).get(x.itemId)?.name || '—'}</td>
                  {!one && <td className="hide-sm">{storeName(db, x.storeId)}</td>}
                  <td className="num">{x.qty}</td>
                  <td className="hide-sm small">
                    {x.reason} · #{x.receiptNo}
                  </td>
                  <td className="right nowrap">
                    <button
                      className="btn sm"
                      onClick={async () => {
                        if (
                          await askConfirm(`Put ${x.qty} back in stock? Only if they can be sold.`, {
                            ok: 'BACK TO STOCK',
                          })
                        )
                          settleDamaged(x, true)
                      }}
                    >
                      Back to stock
                    </button>{' '}
                    <button className="btn sm ghost" onClick={() => settleDamaged(x, false)}>
                      Write off
                    </button>
                  </td>
                </tr>
              ))}
              {!damaged.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    Nothing waiting
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'neg' && (
        <div className="card tbl-wrap">
          <div className="card-pad small muted">
            To do: the system shows less than nothing on the shelf. Count these items so stock and value are right
            again.
          </div>
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Shop</th>
                <th className="num">In system</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {below.map(({ i, x, q }) => (
                <tr key={i.id + x.id}>
                  <td>
                    <AlertTriangle size={14} color="var(--danger)" /> {i.name}
                  </td>
                  <td>{x.name}</td>
                  <td className="num" style={{ color: 'var(--danger)', fontWeight: 700 }}>
                    {q}
                  </td>
                  <td className="right">
                    {one ? (
                      <button
                        className="btn sm"
                        onClick={() =>
                          setAdj({ reason: 'Inventory count', note: 'Below zero', lines: [{ itemId: i.id, qty: '' }] })
                        }
                      >
                        Count it
                      </button>
                    ) : (
                      <span className="muted small">Choose {x.name} at the top to count</span>
                    )}
                  </td>
                </tr>
              ))}
              {!below.length && (
                <tr>
                  <td colSpan={4} className="muted">
                    Nothing below zero
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'low' && (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">In stock</th>
                <th className="num">Alert at</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {low.map((i) => (
                <tr key={i.id}>
                  <td>
                    <AlertTriangle size={14} color={i.stock <= 0 ? 'var(--danger)' : 'var(--warn)'} /> {i.name}
                  </td>
                  <td
                    className="num"
                    style={{ color: i.stock <= 0 ? 'var(--danger)' : 'var(--warn)', fontWeight: 700 }}
                  >
                    {i.stock}
                  </td>
                  <td className="num">{i.lowStock}</td>
                  <td className="right">
                    {one && (
                      <button
                        className="btn sm"
                        onClick={() =>
                          setAdj({ reason: 'Receive items', note: '', lines: [{ itemId: i.id, qty: '' }] })
                        }
                      >
                        Receive
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!low.length && (
                <tr>
                  <td colSpan={4} className="muted">
                    All good — nothing is low on stock
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'history' && (
        <div className="card tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                {!one && <th className="hide-sm">Shop</th>}
                <th>Item</th>
                <th>Reason</th>
                <th className="num">Change</th>
                <th className="hide-sm">Note</th>
              </tr>
            </thead>
            <tbody>
              {[...moves]
                .reverse()
                .slice(0, 400)
                .map((x) => (
                  <tr key={x.id}>
                    <td>{fmtDT(x.date)}</td>
                    {!one && <td className="hide-sm">{storeName(db, x.storeId)}</td>}
                    <td>{byId(db.items).get(x.itemId)?.name || '—'}</td>
                    <td>{x.reason}</td>
                    <td className="num" style={{ color: x.qty < 0 ? 'var(--danger)' : 'var(--ok)' }}>
                      {x.qty > 0 ? '+' : ''}
                      {x.qty}
                    </td>
                    <td className="hide-sm muted">{x.note}</td>
                  </tr>
                ))}
              {!moves.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No stock movements yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {adj && (
        <AdjustModal
          db={db}
          storeId={storeId}
          adj={adj}
          showCost={showCost}
          onClose={() => setAdj(null)}
          onSave={async (a) => {
            // work out every change and its value first; big swings get a second look (and a manager above the limit)
            const plan = a.lines
              .map((l) => {
                const it = db.items.find((i) => i.id === l.itemId)
                const q = Number(l.qty)
                if (!it || isNaN(q) || l.qty === '') return null
                const cur = leftOf(it, storeId, held)
                const delta =
                  a.reason === 'Inventory count' ? r2(q - cur) : a.reason === 'Receive items' ? q : -Math.abs(q)
                return delta ? { it, cur, delta, value: r2(Math.abs(delta) * (Number(it.cost) || 0)) } : null
              })
              .filter(Boolean)
            if (!plan.length) {
              toast('No changes')
              return
            }
            const value = r2(plan.reduce((x, p) => x + (p.delta < 0 ? -p.value : p.value), 0))
            const swings = plan.filter(
              (p) => Math.abs(p.delta) >= 20 && Math.abs(p.delta) > Math.max(1, Math.abs(p.cur)) * 0.5,
            )
            const lost = r2(plan.filter((p) => p.delta < 0).reduce((x, p) => x + p.value, 0))
            if (swings.length || lost > bigLimit(db)) {
              const ok = await askConfirm(
                <>
                  <b>
                    {plan.length} item{plan.length === 1 ? '' : 's'} change — stock value {value < 0 ? '−' : '+'}
                    {m(Math.abs(value))}
                  </b>
                  {swings.slice(0, 4).map((p) => (
                    <p key={p.it.id}>
                      {p.it.name}: {p.cur} → {r2(p.cur + p.delta)} ({p.delta > 0 ? '+' : ''}
                      {p.delta}
                      {showCost ? `, ${m(p.value)}` : ''})
                    </p>
                  ))}
                  {swings.length > 4 && <p>…and {swings.length - 4} more big changes.</p>}
                  <p>Is this right?</p>
                </>,
                { ok: 'YES, SAVE' },
              )
              if (!ok) return
            }
            if (lost > bigLimit(db) && !(await bigMoneyOk(db, user, lost, `Writing off ${m(lost)} of stock`))) return
            let changed = 0
            setDb((d) => {
              const now = onTickets(d)
              for (const l of a.lines) {
                const it = d.items.find((i) => i.id === l.itemId)
                const q = Number(l.qty)
                if (!it || isNaN(q) || l.qty === '') continue
                const cur = leftOf(it, storeId, now)
                const delta =
                  a.reason === 'Inventory count' ? r2(q - cur) : a.reason === 'Receive items' ? q : -Math.abs(q)
                if (!delta) continue
                if (a.reason === 'Receive items' && Number(l.cost) > 0) {
                  const have = Math.max(0, stockOf(it, ALL))
                  it.cost = have + q > 0 ? r2((have * it.cost + q * Number(l.cost)) / (have + q)) : Number(l.cost)
                }
                addStock(it, storeId, delta)
                changed++
                if (a.reason === 'Receive items' && l.expiry)
                  addBatch(d, { itemId: it.id, storeId, expiry: l.expiry, qty: q, source: a.note })
                d.stockMoves.push({
                  id: uid('m_'),
                  date: Date.now(),
                  itemId: it.id,
                  storeId,
                  qty: delta,
                  reason: a.reason,
                  note: a.note,
                  by: user.id,
                })
              }
              return d
            })
            setAdj(null)
            toast(changed ? `Stock updated (${changed} item${changed === 1 ? '' : 's'})` : 'No changes')
          }}
        />
      )}
    </>
  )
}
function AdjustModal({ db, storeId, adj, showCost, onClose, onSave }) {
  const [a, setA] = useState(adj)
  const [q, setQ] = useState('')
  const tracked = db.items.filter(holdsStock)
  const matches = searchItems(
    tracked.filter((i) => !a.lines.some((l) => l.itemId === i.id)),
    q,
    6,
  )
  const add = (i) => {
    setA({ ...a, lines: [...a.lines, { itemId: i.id, qty: '', cost: '' }] })
    setQ('')
  }
  const held = onTickets(db)
  const count = a.reason === 'Inventory count'
  const qtyLabel = count ? 'Counted' : a.reason === 'Receive items' ? 'Add qty' : 'Remove qty'
  // quantities are 0 or more (a loss of 5 is typed as 5), whole numbers for items sold by the piece
  const lineErr = (l) => {
    if (l.qty === '') return ''
    const n = Number(l.qty),
      it = db.items.find((i) => i.id === l.itemId)
    return !isFinite(n)
      ? 'Not a number'
      : n < 0
        ? count
          ? "Can't be below 0"
          : 'Type it without a minus'
        : it?.soldBy !== 'weight' && !Number.isInteger(n)
          ? 'Whole number'
          : n > 100000
            ? 'Too big'
            : ''
  }
  const why = !a.lines.length
    ? 'Add at least one item'
    : a.lines.some(lineErr)
      ? 'Fix the quantity marked in red'
      : !a.lines.some((l) => l.qty !== '')
        ? 'Type at least one quantity'
        : ''
  return (
    <Modal
      guard
      wide
      title={`${count ? 'Stock count' : 'Stock adjustment'} · ${storeName(db, storeId)}`}
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={() => onSave(a)}>
            {count ? 'SAVE COUNT' : 'ADJUST'}
          </button>
        </>
      }
    >
      <div className="grid2">
        <Field label="Reason">
          <select className="input" value={a.reason} onChange={(e) => setA({ ...a, reason: e.target.value })}>
            {REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
        </Field>
        <Field label="Note">
          <input
            className="input"
            value={a.note}
            onChange={(e) => setA({ ...a, note: e.target.value })}
            placeholder="Supplier, invoice no…"
          />
        </Field>
      </div>
      <Field label="Add item (search or scan barcode)">
        <input
          aria-label="Add item (search or scan barcode)"
          className="input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const ex = findCode(tracked, q)?.item || matches[0]
              if (ex) add(ex)
            }
          }}
        />
        {matches.map((i) => (
          <div key={i.id} className="list-item" {...rowButton(() => add(i))}>
            <span className="grow">{i.name}</span>
            <span className="muted small">in stock {leftOf(i, storeId, held)}</span>
          </div>
        ))}
      </Field>
      {count && (
        <div className="muted small" style={{ marginBottom: 6 }}>
          Leave a line empty to skip it. Only counted items change. Items on unpaid tickets are already taken off, so do
          not count anything put aside for a customer.
        </div>
      )}
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Expected</th>
            <th>{qtyLabel}</th>
            {count && <th className="num">Difference</th>}
            {a.reason === 'Receive items' && showCost && <th>Unit cost</th>}
            {a.reason === 'Receive items' && <th>Expiry</th>}
            <th />
          </tr>
        </thead>
        <tbody>
          {a.lines.map((l, k) => {
            const it = db.items.find((i) => i.id === l.itemId)
            const exp = leftOf(it, storeId, held)
            const upd = (p) => setA({ ...a, lines: a.lines.map((x, j) => (j === k ? { ...x, ...p } : x)) })
            const diff = l.qty === '' ? null : r2(Number(l.qty) - exp)
            return (
              <tr key={l.itemId}>
                <td>{it?.name}</td>
                <td className="num">{exp}</td>
                <td>
                  <input
                    className="input"
                    style={{ width: 100 }}
                    type="number"
                    min="0"
                    step={it?.soldBy === 'weight' ? 'any' : 1}
                    aria-label={qtyLabel + ' ' + (it?.name || '')}
                    aria-invalid={!!lineErr(l)}
                    value={l.qty}
                    onChange={(e) => upd({ qty: e.target.value })}
                  />
                  {lineErr(l) && <div className="field-err">{lineErr(l)}</div>}
                </td>
                {count && (
                  <td
                    className="num"
                    style={{
                      color: diff == null ? undefined : diff < 0 ? 'var(--danger)' : diff > 0 ? 'var(--ok)' : undefined,
                    }}
                  >
                    {diff == null ? '' : (diff > 0 ? '+' : '') + diff}
                  </td>
                )}
                {a.reason === 'Receive items' && showCost && (
                  <td>
                    <input
                      className="input"
                      style={{ width: 100 }}
                      type="number"
                      step="0.01"
                      placeholder={String(it?.cost)}
                      value={l.cost}
                      onChange={(e) => upd({ cost: e.target.value })}
                    />
                  </td>
                )}
                {a.reason === 'Receive items' && (
                  <td>
                    {it?.trackExpiry ? (
                      <input
                        aria-label="Expiry date"
                        className="input"
                        style={{ width: 140, padding: 7 }}
                        type="date"
                        value={l.expiry || ''}
                        onChange={(e) => upd({ expiry: e.target.value })}
                      />
                    ) : (
                      <span className="muted small">—</span>
                    )}
                  </td>
                )}
                <td>
                  <button
                    className="iconbtn"
                    aria-label="Remove"
                    onClick={() => setA({ ...a, lines: a.lines.filter((_, j) => j !== k) })}
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            )
          })}
          {!a.lines.length && (
            <tr>
              <td colSpan={5} className="muted">
                No items added
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </Modal>
  )
}
