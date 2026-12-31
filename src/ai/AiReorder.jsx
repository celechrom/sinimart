// Stock → AI reorder: what to order from each supplier, from sales, stock and what is on its way.
import { useStore } from '../core/store'
import { useState, useMemo } from 'react'
import { incomingOf } from '../stock/poRules'
import { soldQty } from '../stock/salesSpeed'
import { lowLevel } from '../stock/stockRules'
import { r2, uid, isoDay } from '../core/format'
import { aiCall, aiReady } from './ai'
import { toast } from '../core/ui'
import { pad4, NotReady, ShopNeeded, Err, copy } from './aiParts'
import { Sparkles, Copy, AlertCircle } from 'lucide-react'
import { ALL } from '../core/shops'
import { holdsStock } from '../stock/levels'
import { availOf } from '../stock/onTickets'

// AI reorder
export function AiReorder({ db, setDb, user, cloud, go }) {
  const { storeId } = useStore()
  const [cover, setCover] = useState(14),
    [busy, setBusy] = useState(false),
    [lines, setLines] = useState(null),
    [err, setErr] = useState('')
  const supName = (i) => db.suppliers.find((x) => x.id === i.supplierId)?.name || ''
  const rows = useMemo(
    () =>
      storeId === ALL
        ? []
        : db.items
            .filter((i) => holdsStock(i) && !i.bundle?.length)
            .map((i) => {
              const st = availOf(db, i, storeId),
                inc = incomingOf(db, i.id, storeId),
                s7 = soldQty(db, i.id, storeId, 7),
                s28 = soldQty(db, i.id, storeId, 28),
                low = lowLevel(i, storeId)
              return {
                k: i.id,
                item: i.name,
                supplier: supName(i),
                stock: r2(st),
                incoming: r2(inc),
                sold7: r2(s7),
                sold28: r2(s28),
                low,
                cost: i.cost || 0,
                packs: (i.units || []).map((u) => ({ name: u.name, qty: u.qty })),
              }
            })
            .filter(
              (r) =>
                (r.sold28 > 0 || r.stock <= r.low) &&
                r.stock + r.incoming < Math.max(r.low, (r.sold28 / 28) * cover * 1.5),
            )
            .sort((a, b) => b.sold28 * b.cost - a.sold28 * a.cost)
            .slice(0, 250),
    [db.items, db.receipts, db.purchaseOrders, db.stockMoves, db.openTickets, storeId, cover], // eslint-disable-line
  )
  const ask = async () => {
    setBusy(true)
    setErr('')
    setLines(null)
    try {
      const r = await aiCall(cloud, 'reorder', { rows, cover })
      setLines(
        (r.lines || [])
          .map((l) => {
            const row = rows.find((x) => x.k === l.k)
            if (!row || !(l.pieces > 0)) return null
            const pk = l.packName && l.packs > 0 && row.packs.some((x) => x.name === l.packName) ? l.packName : ''
            return { ...l, packName: pk, row, on: true, qty: pk ? l.packs : l.pieces }
          })
          .filter(Boolean),
      )
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const groups = useMemo(() => {
    const g = new Map()
    for (const l of lines || []) {
      const k = l.row.supplier || 'No supplier set'
      if (!g.has(k)) g.set(k, [])
      g.get(k).push(l)
    }
    return [...g.entries()]
  }, [lines])
  const edit = (k, patch) => setLines((ls) => ls.map((l) => (l.k === k ? { ...l, ...patch } : l)))
  const unit = (l) => l.packName || 'pcs'
  const textOf = (sup, list) =>
    [`*ORDER — ${sup}*`, ...list.filter((l) => l.on).map((l) => `• ${l.row.item} — ${l.qty} ${unit(l)}`)].join('\n')
  const makePO = (sup, list) => {
    const pick = list.filter((l) => l.on && Number(l.qty) > 0)
    if (!pick.length) return toast('Tick at least one line')
    let no = ''
    setDb((d) => {
      no = 'PO-' + pad4(d.counters.po++)
      d.purchaseOrders.push({
        id: uid('po_'),
        no,
        supplier: sup === 'No supplier set' ? '' : sup,
        storeId,
        date: isoDay(new Date()),
        expected: '',
        notes: 'Suggested by AI',
        status: 'draft',
        createdAt: Date.now(),
        createdBy: user.id,
        extra: [],
        lines: pick.map((l) => {
          const it = d.items.find((i) => i.id === l.row.k)
          const u = l.packName ? (it.units || []).find((x) => x.name === l.packName) : null
          const uq = u?.qty || 1
          return {
            itemId: it.id,
            qty: Number(l.qty),
            unitId: u?.id,
            unitQty: uq,
            cost: r2((it.cost || 0) * uq),
            received: 0,
          }
        }),
      })
      return d
    })
    toast(`Draft purchase order created for ${sup}`)
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <NotReady cloud={cloud} />
      <ShopNeeded storeId={storeId} />
      <div className="card card-pad">
        <b>AI reorder</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          The AI looks at what each item sold in the last 7 and 28 days, what is on the shelf and already on order, and
          the pack sizes, then proposes what to order from each supplier. You check it, then make a purchase order or
          copy it to WhatsApp.
        </div>
        <div className="row" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <label className="small">
            Stock should last{' '}
            <select
              className="input"
              style={{ width: 'auto', display: 'inline-block' }}
              value={cover}
              onChange={(e) => setCover(Number(e.target.value))}
            >
              {[7, 14, 21, 30].map((n) => (
                <option key={n} value={n}>
                  {n} days
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn primary"
            disabled={busy || !aiReady(cloud) || storeId === ALL || !rows.length}
            onClick={ask}
          >
            <Sparkles size={16} />
            {busy ? 'Thinking…' : 'Suggest what to order'}
          </button>
          <span className="muted small">
            {storeId === ALL ? '' : `${rows.length} item${rows.length === 1 ? '' : 's'} look low or are selling fast`}
          </span>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 8 }}>
            Working it out… (about 20 seconds)
          </div>
        )}
      </div>
      <Err text={err} />
      {lines && !lines.length && <div className="card card-pad muted">Nothing needs ordering right now.</div>}
      {groups.map(([sup, list]) => (
        <div className="card card-pad" key={sup} style={{ marginTop: 12 }}>
          <div className="row" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <b className="grow">{sup}</b>
            <button className="btn" onClick={() => copy(textOf(sup, list))}>
              <Copy size={15} />
              Copy for WhatsApp
            </button>
            <button className="btn primary" onClick={() => makePO(sup, list)}>
              Create draft purchase order
            </button>
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th />
                  <th>Item</th>
                  <th className="num">Order</th>
                  <th className="num hide-sm">Stock</th>
                  <th className="num hide-sm">Sold 7d / 28d</th>
                  <th>Why</th>
                </tr>
              </thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.k}>
                    <td>
                      <label className="tick">
                        <input
                          type="checkbox"
                          checked={l.on}
                          onChange={(e) => edit(l.k, { on: e.target.checked })}
                          aria-label="Include"
                        />
                      </label>
                    </td>
                    <td>
                      {l.urgent && (
                        <>
                          <AlertCircle size={14} color="var(--danger)" aria-label="Urgent" />{' '}
                        </>
                      )}
                      {l.row.item}
                    </td>
                    <td className="num">
                      <input
                        className="input short"
                        style={{ width: 70, padding: '2px 6px' }}
                        inputMode="numeric"
                        value={l.qty}
                        onChange={(e) => edit(l.k, { qty: e.target.value })}
                        aria-label="Quantity"
                      />{' '}
                      {unit(l)}
                    </td>
                    <td className="num hide-sm">
                      {l.row.stock}
                      {l.row.incoming ? ` (+${l.row.incoming})` : ''}
                    </td>
                    <td className="num hide-sm">
                      {l.row.sold7} / {l.row.sold28}
                    </td>
                    <td className="small">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {lines?.length > 0 && (
        <div className="muted small" style={{ marginTop: 8 }}>
          Purchase orders are saved as drafts — find them under{' '}
          <button className="btn ghost sm" onClick={() => go?.('purchase')}>
            Stock → Purchase orders
          </button>
          .
        </div>
      )}
    </div>
  )
}
