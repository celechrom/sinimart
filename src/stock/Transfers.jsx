// Stock transfers between shops and requests for stock: the list, sending, receiving (Back Office and the till).
import { useState } from 'react'
import { Plus, Trash2, Send, PackageCheck, Truck, ArrowRight, Download } from 'lucide-react'
import { money, r2, uid, fmtDT } from '../core/format'
import { Modal, Field, toast, askConfirm, rowButton } from '../core/ui'
import { useStore } from '../core/store'
import { logAudit } from '../core/audit'
import { findCode, searchItems } from '../items/catalog'
import { ScanButton } from '../devices/Scanner'
import { showForSale } from './stockRules'
import { bigMoneyOk } from '../staff/ManagerPin'
import { pad } from './poRules'
import { storeName, ALL } from '../core/shops'
import { addStock, holdsStock } from './levels'
import { availOf } from './onTickets'
import { byId } from '../core/lookup'

// Transfers between shops
const TO_STATUS = {
  requested: ['Requested', 'badge gray'],
  declined: ['Declined', 'badge'],
  in_transit: ['In transit', 'badge amber'],
  received: ['Received', 'badge green'],
  received_short: ['Received short', 'badge red'],
  cancelled: ['Cancelled', 'badge'],
}
// posMode (the counter app): stock is sent FROM this shop only, a transfer is received at the shop it is going TO,
// only the sending shop can cancel it, and transfers on their way here are listed first.
export function Transfers({ db, setDb, user, posMode }) {
  const { storeId } = useStore()
  const [edit, setEdit] = useState(null)
  const [recv, setRecv] = useState(null)
  const canRecv = (t) => !posMode || t.to === storeId
  const canCancel = (t) => !posMode || t.from === storeId
  const canAnswer = (t) => !posMode || t.from === storeId // the shop that was asked can send or decline
  const canWithdraw = (t) => !posMode || t.to === storeId // the shop that asked can take the request back
  const comingHere = (t) =>
    posMode && ((t.status === 'in_transit' && t.to === storeId) || (t.status === 'requested' && t.from === storeId))
      ? 1
      : 0
  const list = db.transfers
    .filter((t) => storeId === ALL || t.from === storeId || t.to === storeId)
    .sort((a, b) => comingHere(b) - comingHere(a) || b.createdAt - a.createdAt)
  const send = (t) => {
    setDb((d) => {
      const now = Date.now()
      const lines = t.lines
        .filter((l) => Number(l.qty) > 0)
        .map((l) => ({ itemId: l.itemId, qty: r2(Number(l.qty)), received: 0 }))
      if (!lines.length) return d
      // answering a request: the request itself becomes the transfer (it must still be waiting)
      const asked = t.id ? d.transfers.find((y) => y.id === t.id) : null
      if (t.id && asked?.status !== 'requested') {
        toast('That request is no longer open')
        return d
      }
      const no = 'TO-' + pad(d.counters.to++)
      for (const l of lines) {
        const it = d.items.find((i) => i.id === l.itemId)
        addStock(it, t.from, -l.qty)
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: t.from,
          qty: -l.qty,
          reason: 'Transfer out',
          note: `${no} → ${storeName(d, t.to)}`,
          by: user.id,
        })
      }
      if (asked)
        Object.assign(asked, {
          no,
          note: t.note,
          lines,
          status: 'in_transit',
          requestNo: asked.no,
          requestedAt: asked.createdAt,
          requestedBy: asked.createdBy,
          createdAt: now,
          createdBy: user.id,
        })
      else
        d.transfers.push({
          id: uid('to_'),
          no,
          from: t.from,
          to: t.to,
          note: t.note,
          lines,
          status: 'in_transit',
          createdAt: now,
          createdBy: user.id,
        })
      return d
    })
    setEdit(null)
    toast('Transfer sent — stock is on its way')
  }
  // ask another shop for stock: nothing moves until that shop sends it
  const request = (t) => {
    setDb((d) => {
      const lines = t.lines
        .filter((l) => Number(l.qty) > 0)
        .map((l) => ({ itemId: l.itemId, qty: r2(Number(l.qty)), received: 0 }))
      if (!lines.length) return d
      d.counters.rq = d.counters.rq || 1
      d.transfers.push({
        id: uid('to_'),
        no: 'RQ-' + pad(d.counters.rq++),
        from: t.from,
        to: t.to,
        note: t.note,
        lines,
        status: 'requested',
        createdAt: Date.now(),
        createdBy: user.id,
      })
      return d
    })
    setEdit(null)
    toast(`Request sent to ${storeName(db, t.from)}`)
  }
  const answerNo = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Decline {t.no}?</b>
          <p>
            {storeName(db, t.to)} asked for {r2(t.lines.reduce((a, l) => a + l.qty, 0))} units. Nothing is sent.
          </p>
        </>,
        { ok: 'DECLINE', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id)
      if (x?.status === 'requested')
        Object.assign(x, { status: 'declined', declinedAt: Date.now(), declinedBy: user.id })
      return d
    })
    toast(`${t.no} declined`)
  }
  const withdraw = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Cancel request {t.no}?</b>
          <p>{storeName(db, t.from)} will not be asked to send it.</p>
        </>,
        { ok: 'CANCEL REQUEST', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id)
      if (x?.status === 'requested')
        Object.assign(x, { status: 'cancelled', cancelledAt: Date.now(), cancelledBy: user.id })
      return d
    })
    toast(`${t.no} cancelled`)
  }
  // a transfer still in transit can be cancelled: the stock goes back to the shop it came from
  const cancel = async (t) => {
    if (
      !(await askConfirm(
        <>
          <b>Cancel {t.no}?</b>
          <p>
            {t.lines.length
              ? `${r2(t.lines.reduce((a, l) => a + l.qty, 0))} units go back to ${storeName(db, t.from)}.`
              : 'It has no items.'}
          </p>
        </>,
        { ok: 'CANCEL TRANSFER', cancel: 'Keep it' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id),
        now = Date.now()
      if (!x || x.status !== 'in_transit') return d
      if (!x.lines.length) {
        d.transfers = d.transfers.filter((y) => y !== x)
        return d
      } // an empty transfer is simply deleted
      for (const l of x.lines) {
        const it = d.items.find((i) => i.id === l.itemId)
        if (it) addStock(it, x.from, l.qty)
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: x.from,
          qty: l.qty,
          reason: 'Transfer cancelled',
          note: x.no,
          by: user.id,
        })
      }
      x.status = 'cancelled'
      x.cancelledAt = now
      x.cancelledBy = user.id
      return d
    })
    toast(t.lines.length ? `${t.no} cancelled — stock is back at ${storeName(db, t.from)}` : `${t.no} deleted`)
  }
  const receive = async (t, q) => {
    // a short delivery is confirmed with what is missing, and the transfer says "Received short"
    const missing = t.lines
      .map((l) => {
        const n = Math.min(l.qty, Math.max(0, r2(Number(q[l.itemId]) || 0)))
        const it = db.items.find((i) => i.id === l.itemId)
        return { name: it?.name || '?', short: r2(l.qty - n), value: r2((l.qty - n) * (Number(it?.cost) || 0)) }
      })
      .filter((x) => x.short > 0)
    if (
      missing.length &&
      !(await askConfirm(
        <>
          <b>
            {r2(missing.reduce((a, x) => a + x.short, 0))} unit
            {missing.reduce((a, x) => a + x.short, 0) === 1 ? '' : 's'} missing — cost{' '}
            {money(r2(missing.reduce((a, x) => a + x.value, 0)), db.settings)}
          </b>
          {missing.slice(0, 5).map((x) => (
            <p key={x.name}>
              {x.name}: {x.short} short
            </p>
          ))}
          <p>{storeName(db, t.from)} sent them, but they did not arrive. Save as received short?</p>
        </>,
        { ok: 'YES, RECEIVED SHORT' },
      ))
    )
      return
    // more arrived than was recorded as sent (the sender counted wrong): the receiving shop gets everything that arrived and the extra comes off the sending shop's stock
    const extra = t.lines
      .map((l) => {
        const n = Math.max(0, r2(Number(q[l.itemId]) || 0))
        const it = db.items.find((i) => i.id === l.itemId)
        return {
          name: it?.name || '?',
          sent: l.qty,
          arrived: n,
          over: r2(n - l.qty),
          value: r2((n - l.qty) * (Number(it?.cost) || 0)),
        }
      })
      .filter((x) => x.over > 0)
    const overAll = r2(extra.reduce((a, x) => a + x.over, 0))
    if (
      extra.length &&
      !(await askConfirm(
        <>
          <b>
            {overAll} unit{overAll === 1 ? '' : 's'} more than sent
          </b>
          {extra.slice(0, 5).map((x) => (
            <p key={x.name}>
              {x.name}: {x.arrived} arrived, {x.sent} sent
            </p>
          ))}
          <p>
            {storeName(db, t.from)}'s stock goes down by the extra {overAll}, because they sent more than was recorded.
            Save as received?
          </p>
        </>,
        { ok: 'YES, RECEIVED MORE' },
      ))
    )
      return
    setDb((d) => {
      const x = d.transfers.find((y) => y.id === t.id),
        now = Date.now()
      for (const l of x.lines) {
        const n = Math.max(0, r2(Number(q[l.itemId]) || 0))
        if (!n) continue
        const it = d.items.find((i) => i.id === l.itemId)
        addStock(it, x.to, n)
        showForSale(d, it)
        l.received = n
        d.stockMoves.push({
          id: uid('m_'),
          date: now,
          itemId: l.itemId,
          storeId: x.to,
          qty: n,
          reason: 'Transfer in',
          note: `${x.no} ← ${storeName(d, x.from)}`,
          by: user.id,
        })
        const over = r2(n - l.qty)
        if (over > 0) {
          addStock(it, x.from, -over)
          l.extra = over
          d.stockMoves.push({
            id: uid('m_'),
            date: now,
            itemId: l.itemId,
            storeId: x.from,
            qty: -over,
            reason: 'Transfer extra',
            note: `${x.no} → ${storeName(d, x.to)}: ${n} arrived, ${l.qty} recorded as sent`,
            by: user.id,
          })
        }
        const short = r2(l.qty - n)
        if (short > 0)
          d.stockMoves.push({
            id: uid('m_'),
            date: now,
            itemId: l.itemId,
            storeId: x.to,
            qty: 0,
            reason: 'Transfer short',
            note: `${x.no}: ${short} missing`,
            by: user.id,
          })
      }
      x.status = missing.length ? 'received_short' : 'received'
      x.receivedAt = now
      x.receivedBy = user.id
      if (extra.length)
        logAudit(d, {
          type: 'transfer_extra',
          storeId: x.to,
          employeeId: user.id,
          detail:
            `${x.no}: ` +
            extra
              .map(
                (m) => `${m.arrived} × ${m.name} arrived, ${m.sent} sent — ${m.over} taken off ${storeName(d, x.from)}`,
              )
              .join(', '),
          amount: r2(extra.reduce((a, m) => a + m.value, 0)),
        })
      if (missing.length)
        logAudit(d, {
          type: 'transfer_short',
          storeId: x.to,
          employeeId: user.id,
          detail: `${x.no}: ` + missing.map((m) => `${m.short} × ${m.name}`).join(', '),
          amount: -r2(missing.reduce((a, m) => a + m.value, 0)),
        })
      return d
    })
    setRecv(null)
    toast(
      missing.length
        ? 'Transfer received short — logged'
        : extra.length
          ? 'Transfer received — the extra was taken off the sending shop'
          : 'Transfer received',
    )
  }
  return (
    <>
      <div className="toolbar">
        <button
          className="btn primary"
          onClick={() =>
            setEdit({
              from: storeId === ALL ? db.stores[0].id : storeId,
              to: db.stores.find((x) => x.id !== (storeId === ALL ? db.stores[0].id : storeId))?.id,
              note: '',
              lines: [],
            })
          }
        >
          <Plus size={16} />
          NEW TRANSFER
        </button>
        <button
          className="btn"
          onClick={() => {
            const me = storeId === ALL ? db.stores[0].id : storeId
            setEdit({ mode: 'request', to: me, from: db.stores.find((x) => x.id !== me)?.id, note: '', lines: [] })
          }}
        >
          <Download size={16} />
          REQUEST STOCK
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Transfer</th>
              <th>Date</th>
              <th>From → To</th>
              <th className="num">Items</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {list.map((t) => (
              <tr key={t.id}>
                <td>
                  <b style={{ fontWeight: 600 }}>{t.no}</b>
                </td>
                <td>{fmtDT(t.createdAt)}</td>
                <td>
                  {storeName(db, t.from)} <ArrowRight size={12} /> {storeName(db, t.to)}
                </td>
                <td className="num">
                  {t.status === 'received_short'
                    ? `${r2(t.lines.reduce((a, l) => a + (l.received || 0), 0))} of ${r2(t.lines.reduce((a, l) => a + l.qty, 0))}`
                    : r2(t.lines.reduce((a, l) => a + l.qty, 0))}
                </td>
                <td>
                  <span className={TO_STATUS[t.status][1]}>{TO_STATUS[t.status][0]}</span>
                </td>
                <td className="right">
                  {t.status === 'requested' && (
                    <>
                      {canAnswer(t) && (
                        <button
                          className="btn sm primary"
                          onClick={() =>
                            setEdit({
                              ...t,
                              mode: 'answer',
                              lines: t.lines.map((l) => ({
                                itemId: l.itemId,
                                qty: String(
                                  Math.min(
                                    l.qty,
                                    Math.max(
                                      0,
                                      availOf(
                                        db,
                                        db.items.find((i) => i.id === l.itemId),
                                        t.from,
                                      ),
                                    ),
                                  ),
                                ),
                              })),
                            })
                          }
                        >
                          <Truck size={14} />
                          Send
                        </button>
                      )}{' '}
                      {canAnswer(t) && (
                        <button className="btn sm ghost" onClick={() => answerNo(t)}>
                          Decline
                        </button>
                      )}{' '}
                      {canWithdraw(t) && (
                        <button className="btn sm ghost" onClick={() => withdraw(t)}>
                          Cancel request
                        </button>
                      )}
                    </>
                  )}
                  {t.status === 'in_transit' && (
                    <>
                      {canRecv(t) && (
                        <button className="btn sm" onClick={() => setRecv(t)}>
                          <PackageCheck size={14} />
                          Receive
                        </button>
                      )}{' '}
                      {canCancel(t) && (
                        <button className="btn sm ghost" onClick={() => cancel(t)}>
                          {t.lines.length ? 'Cancel' : 'Delete'}
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No transfers yet
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <TransferEditor
          db={db}
          user={user}
          t={edit}
          lockFrom={posMode && edit.mode !== 'request'}
          lockTo={posMode && edit.mode === 'request'}
          onClose={() => setEdit(null)}
          onSend={edit.mode === 'request' ? request : send}
        />
      )}
      {recv && <ReceiveTransfer db={db} t={recv} onClose={() => setRecv(null)} onSave={(q) => receive(recv, q)} />}
    </>
  )
}
// mode: undefined = send stock, 'request' = ask another shop for stock, 'answer' = send what another shop asked for
function TransferEditor({ db, user, t: init, lockFrom, lockTo, onClose, onSend }) {
  const [t, setT] = useState(init)
  const req = t.mode === 'request',
    answer = t.mode === 'answer'
  const [q, setQ] = useState('')
  // an item with one combined stock for all shops has nothing to move between shops
  const items = db.items.filter((i) => holdsStock(i) && !i.sharedStock)
  const matches = searchItems(
    items.filter((i) => !t.lines.some((l) => l.itemId === i.id)),
    q,
    8,
  )
  // one line per item, the item added last on top: an item that is already on the list gets one more and moves to the top
  const add = (i) => {
    setT((x) => {
      const old = x.lines.find((l) => l.itemId === i.id)
      const line = old ? { ...old, qty: r2((Number(old.qty) || 0) + 1) } : { itemId: i.id, qty: 1 }
      return { ...x, lines: [line, ...x.lines.filter((l) => l.itemId !== i.id)] }
    })
    setQ('')
  }
  // an item already on the list is not offered in the list below, but its barcode or full name still counts one more
  const enter = (text) => {
    const ex = findCode(items, text)?.item || searchItems(items, text, 1)[0]
    if (ex) add(ex)
    return ex
  }
  // the camera read a barcode: a code no item here has stays in the box, so the person sees what was read
  const scanned = (code) => {
    const hit = findCode(items, code)?.item
    if (hit) return add(hit)
    setQ(code)
    toast('Item not found: ' + code)
  }
  // whole numbers for pieces, at least 1, never more than the source shop has
  const lineErr = (l) => {
    const it = db.items.find((i) => i.id === l.itemId)
    const n = Number(l.qty)
    const src = availOf(db, it, t.from)
    return l.qty === '' || isNaN(n)
      ? 'Type a quantity'
      : n <= 0
        ? 'At least 1'
        : it?.soldBy !== 'weight' && !Number.isInteger(n)
          ? 'Whole number'
          : !req && n > src
            ? `Only ${src} at ${storeName(db, t.from)}`
            : ''
  }
  const errs = t.lines.map(lineErr)
  const why =
    t.from === t.to
      ? 'Choose two different shops'
      : !t.lines.length
        ? 'Add at least one item'
        : errs.find(Boolean)
          ? 'Fix the quantities marked in red'
          : ''
  const units = r2(t.lines.reduce((a, l) => a + (Number(l.qty) || 0), 0))
  const value = r2(
    t.lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(byId(db.items).get(l.itemId)?.cost) || 0), 0),
  )
  const sendNow = async () => {
    if (why) return
    if (req) return onSend(t)
    if (
      (await askConfirm(
        <>
          <b>
            Send {units} unit{units === 1 ? '' : 's'} ({t.lines.length} item{t.lines.length === 1 ? '' : 's'}, cost{' '}
            {money(value, db.settings)})?
          </b>
          <p>
            From {storeName(db, t.from)} to {storeName(db, t.to)}. The stock leaves {storeName(db, t.from)} now.
          </p>
        </>,
        { ok: 'SEND' },
      )) &&
      (await bigMoneyOk(db, user, value, `Sending stock worth ${money(value, db.settings)}`))
    )
      onSend(t)
  }
  return (
    <Modal
      wide
      guard
      title={req ? 'Request stock' : answer ? `Send ${t.no}` : 'New transfer'}
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={sendNow}>
            {req ? (
              <>
                <Send size={16} />
                SEND REQUEST
              </>
            ) : (
              <>
                <Truck size={16} />
                SEND
              </>
            )}
          </button>
        </>
      }
    >
      {req && (
        <div className="muted small" style={{ marginBottom: 8 }}>
          Ask another shop to send you stock. Nothing moves until that shop sends it.
        </div>
      )}
      {answer && (
        <div className="muted small" style={{ marginBottom: 8 }}>
          {storeName(db, t.to)} asked for these. Change a quantity if you can send less. The stock leaves{' '}
          {storeName(db, t.from)} when you press SEND.
        </div>
      )}
      <div className="grid2">
        <Field label={req ? 'Ask shop' : 'From shop'}>
          <select
            className="input"
            value={t.from}
            disabled={!!lockFrom || answer}
            onChange={(e) => setT({ ...t, from: e.target.value })}
          >
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={req ? 'Deliver to' : 'To shop'}>
          <select
            className="input"
            value={t.to}
            disabled={!!lockTo || answer}
            onChange={(e) => setT({ ...t, to: e.target.value })}
          >
            {db.stores.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field label="Add item (search or scan)">
        <div className="row">
          <input
            aria-label="Add item (search or scan)"
            className="input grow"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && q.trim()) enter(q)
            }}
          />
          <ScanButton onCode={scanned} />
        </div>
        {matches.map((i) => (
          <div key={i.id} className="list-item" {...rowButton(() => add(i))}>
            <span className="grow">{i.name}</span>
            <span className="muted small">{availOf(db, i, t.from)} at source</span>
          </div>
        ))}
      </Field>
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">At source</th>
            <th className="num">At destination</th>
            <th className="num">{req ? 'Ask for' : 'Send'}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, k) => {
            const it = byId(db.items).get(l.itemId)
            const src = availOf(db, it, t.from)
            return (
              <tr key={l.itemId}>
                <td>{it?.name}</td>
                <td className="num">{src}</td>
                <td className="num">{availOf(db, it, t.to)}</td>
                <td className="num">
                  <input
                    className="input rv-n"
                    type="number"
                    min="1"
                    step={it?.soldBy === 'weight' ? 'any' : 1}
                    aria-label={(req ? 'Ask for ' : 'Send ') + (it?.name || '')}
                    aria-invalid={!!errs[k]}
                    value={l.qty}
                    style={errs[k] ? { borderColor: 'var(--danger)' } : null}
                    onChange={(e) =>
                      setT({ ...t, lines: t.lines.map((x, j) => (j === k ? { ...x, qty: e.target.value } : x)) })
                    }
                  />
                  {errs[k] && <div className="field-err">{errs[k]}</div>}
                </td>
                <td>
                  <button
                    className="iconbtn"
                    aria-label="Remove"
                    onClick={() => setT({ ...t, lines: t.lines.filter((_, j) => j !== k) })}
                  >
                    <Trash2 size={16} />
                  </button>
                </td>
              </tr>
            )
          })}
          {!t.lines.length && (
            <tr>
              <td colSpan={5} className="muted">
                No items added
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {t.from === t.to && <div className="rv-warn red">Choose two different shops.</div>}
      <Field label="Note">
        <input className="input" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} />
      </Field>
    </Modal>
  )
}
function ReceiveTransfer({ db, t, onClose, onSave }) {
  const [q, setQ] = useState(() => Object.fromEntries(t.lines.map((l) => [l.itemId, l.qty])))
  const err = (l) => {
    const v = q[l.itemId],
      n = Number(v)
    return v === '' || isNaN(n)
      ? 'Type a number'
      : n < 0
        ? "Can't be below 0"
        : db.items.find((i) => i.id === l.itemId)?.soldBy !== 'weight' && !Number.isInteger(n)
          ? 'Whole number'
          : ''
  }
  const why = t.lines.map(err).find(Boolean) ? 'Fix the quantities marked in red' : ''
  return (
    <Modal
      guard
      title={`Receive ${t.no} at ${storeName(db, t.to)}`}
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={() => onSave(q)}>
            <PackageCheck size={16} />
            RECEIVE
          </button>
        </>
      }
    >
      <div className="muted small" style={{ marginBottom: 8 }}>
        Change a quantity if a different amount arrived than was sent. If more arrived, the extra is taken off the shop
        that sent it.
      </div>
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Sent</th>
            <th className="num">Arrived</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l) => (
            <tr key={l.itemId}>
              <td>{byId(db.items).get(l.itemId)?.name}</td>
              <td className="num">{l.qty}</td>
              <td className="num">
                <input
                  className="input rv-n"
                  type="number"
                  step="any"
                  min="0"
                  aria-label="Arrived"
                  aria-invalid={!!err(l)}
                  value={q[l.itemId]}
                  onChange={(e) => setQ({ ...q, [l.itemId]: e.target.value })}
                />
                {err(l) && <div className="field-err">{err(l)}</div>}
                {!err(l) && Number(q[l.itemId]) > l.qty && (
                  <div className="small muted">{`+${r2(Number(q[l.itemId]) - l.qty)} more than sent — taken off ${storeName(db, t.from)}`}</div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
  )
}
