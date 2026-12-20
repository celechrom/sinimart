// Review of a scanned invoice before it is accepted: each line matched to an item, quantities, costs, warnings.
import { money, r2, uid, fmtDT } from '../core/format'
import { useState, useMemo } from 'react'
import { makeRow } from './ocr/match'
import { askConfirm, toast } from '../core/ui'
import { autoSkus } from '../core/data'
import { findDuplicate, applyReceiving, STATUS } from './receiving'
import { ArrowLeft, CircleCheck, X, Check } from 'lucide-react'
import { ItemPicker } from './ItemPicker'
import { ItemModal } from '../items/ItemModal'
import { nameCase } from '../core/valid'
import { ReviewHeader, ReviewLines, ReviewActions } from './ReviewParts'

// Review screen
export function Review({ db, setDb, user, isManager, draft, onClose }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [d, setD] = useState(draft)
  const [page, setPage] = useState(0)
  const [hover, setHover] = useState(null)
  const [pick, setPick] = useState(null) // row key
  const [newItem, setNewItem] = useState(null)
  const readOnly = d.status === 'accepted' || d.status === 'rejected'
  const itemById = useMemo(() => Object.fromEntries(db.items.map((i) => [i.id, i])), [db.items])

  const refresh = (row) => {
    const it = itemById[row.itemId]
    const unitCost = row.unitPrice != null ? row.unitPrice / (Number(row.packSize) || 1) : null
    const priceOk = it && it.cost && unitCost != null ? Math.abs(unitCost - it.cost) / it.cost <= 0.35 : null
    return makeRow({ ...row, priceOk })
  }
  const newItemFor = (row) => {
    const unitCost = row.unitCost ? r2(row.unitCost) : ''
    return {
      id: null,
      name: nameCase(db, row.itemName ? row.itemName : titleCase(row.desc)),
      categoryId: null,
      description: '',
      price: row.unitCost ? Math.ceil(row.unitCost * 1.25 * 10) / 10 : '',
      cost: unitCost,
      sku: row.code || '',
      barcode: row.barcode || '',
      trackStock: true,
      stockBy: {},
      priceBy: {},
      lowStock: 5,
      soldBy: 'each',
      taxIds: [],
      color: null,
      available: true,
      addedAt: Date.now(),
      image: null,
    }
  }
  const createUnmatched = async () => {
    const todo = inc.filter((r) => !r.itemId && (r.itemName || r.desc))
    if (!todo.length) return
    const made = todo.map((r) => ({ r, it: newItemFor(r) }))
    if (
      !(await askConfirm(
        <>
          <b>
            Create {made.length} new item{made.length === 1 ? '' : 's'}?
          </b>
          <p>
            {made
              .map(
                ({ it }) =>
                  `${it.name} — cost ${it.cost === '' ? '?' : m(it.cost)} each, selling ${it.price === '' ? 'price not set' : m(it.price)}`,
              )
              .join(' · ')}
          </p>
          <p className="small">Selling price is cost + 25%, rounded up. Change it later under Item list.</p>
        </>,
        { ok: 'Create' },
      ))
    )
      return
    const ids = made.map(() => uid('i_'))
    setDb((db2) => {
      made.forEach(({ it }, i) =>
        db2.items.push({
          ...it,
          id: ids[i],
          price: it.price === '' ? null : r2(Number(it.price)),
          cost: r2(Number(it.cost) || 0),
          stockBy: {},
          lowStock: 5,
        }),
      )
      autoSkus(db2)
      return db2
    })
    made.forEach(({ r }, i) => upd(r.key, { itemId: ids[i], confirmed: true, score: 1, how: 'new' }))
    toast(`${made.length} item${made.length === 1 ? '' : 's'} created`)
  }
  const upd = (key, patch) =>
    setD((x) => ({ ...x, rows: x.rows.map((r) => (r.key === key ? refresh({ ...r, ...patch }) : r)) }))
  const rows = d.rows
  const inc = rows.filter((r) => r.include)
  const sum = r2(inc.reduce((a, r) => a + (r.amount || 0), 0))
  const unmatched = inc.filter((r) => !r.itemId).length
  const toCheck = inc.filter((r) => r.flags.length && r.itemId).length
  const dup = findDuplicate(db, d)
  const totalDiff = d.invoiceTotal != null && d.invoiceTotal !== '' ? r2(Number(d.invoiceTotal) - sum) : null
  const po = d.poId ? db.purchaseOrders.find((p) => p.id === d.poId) : null
  const poLine = (id) => po?.lines.find((l) => l.itemId === id)
  const poHits = po ? po.lines.filter((l) => rows.some((r) => r.include && r.itemId === l.itemId)).length : 0
  const badQty = inc.filter((r) => !Number.isFinite(r.stockQty) || r.stockQty === 0) // negative = returned to supplier (credit line), allowed
  const returns = inc.filter((r) => r.stockQty < 0)
  const badPrice = inc.filter((r) => r.unitPrice != null && r.unitPrice !== '' && Number(r.unitPrice) < 0)
  const aboveSell = inc.filter((r) => {
    const it = itemById[r.itemId]
    return it && it.price > 0 && r.unitCost != null && r.unitCost > it.price
  })
  const canAccept = isManager && inc.length > 0 && unmatched === 0 && !badQty.length && !badPrice.length

  const strip = (x) => {
    // eslint-disable-next-line no-unused-vars
    const { previews, ...rest } = x
    return { ...rest, images: (x.images || []).slice(0, 4) }
  }
  const savePending = () => {
    setDb((db2) => {
      const rec = strip({ ...d, status: 'pending' })
      const i = db2.receivings.findIndex((r) => r.id === d.id)
      if (i >= 0) db2.receivings[i] = rec
      else db2.receivings.push(rec)
      return db2
    })
    toast(isManager ? 'Saved — waiting for approval' : 'Sent to manager for approval')
    onClose()
  }
  const accept = async () => {
    if (
      dup &&
      !(await askConfirm(
        `Invoice ${d.invoiceNo} from ${d.supplier} was already recorded on ${fmtDT(dup.createdAt)}. Receive it again?`,
      ))
    )
      return
    if (
      aboveSell.length &&
      !(await askConfirm(
        <>
          <b>Cost is higher than the selling price</b>
          <p>
            {aboveSell
              .map(
                (r) =>
                  `${itemById[r.itemId].name}: cost ${m(r.unitCost)} each, sells for ${m(itemById[r.itemId].price)}`,
              )
              .join(' · ')}
            . Check the invoice (pack size? total instead of unit price?) or update the selling price.
          </p>
        </>,
        { ok: 'Accept anyway' },
      ))
    )
      return
    if (
      totalDiff != null &&
      Math.abs(totalDiff) > 0.05 &&
      !(await askConfirm(
        `Lines add up to ${m(sum)} but the invoice total is ${m(d.invoiceTotal)} (difference ${m(totalDiff)}). Accept anyway?`,
      ))
    )
      return
    setDb((db2) => {
      applyReceiving(db2, strip(d), user, d.updateCost)
      return db2
    })
    toast(
      returns.length
        ? `Stock updated: ${inc.length - returns.length} received, ${returns.length} returned`
        : `Stock updated: ${inc.length} item${inc.length === 1 ? '' : 's'} received`,
    )
    onClose()
  }
  const reject = async () => {
    if (!(await askConfirm('Reject this receiving? Stock will not change.'))) return
    setDb((db2) => {
      const r = db2.receivings.find((x) => x.id === d.id)
      if (r) {
        r.status = 'rejected'
        r.images = []
        r.rejectedBy = user.id
        r.rejectedAt = Date.now()
      }
      return db2
    })
    onClose()
  }
  const addRow = () =>
    setD((x) => ({
      ...x,
      rows: [
        ...x.rows,
        makeRow({
          key: uid('r'),
          include: true,
          desc: '',
          raw: '',
          qty: 1,
          packSize: 1,
          unitPrice: null,
          amount: null,
          itemId: null,
          score: 0,
          how: 'manual',
          candidates: [],
          confirmed: true,
        }),
      ],
    }))
  const img = d.previews?.[page]
  const hl = hover != null ? rows.find((r) => r.key === hover) : null

  return (
    <div className="payscreen" style={{ zIndex: 45 }}>
      <div className="topbar">
        <button className="iconbtn" aria-label="Back" onClick={onClose}>
          <ArrowLeft size={24} />
        </button>
        <div className="title">
          {readOnly ? 'Receiving' : d.source === 'manual' ? 'Receive stock' : 'Review scanned invoice'}
        </div>
        {d.status !== 'new' && (
          <span className="badge" style={{ background: '#fff' }}>
            {STATUS[d.status][0]}
          </span>
        )}
      </div>
      <div className="rv-body">
        {d.previews?.length > 0 && (
          <div className="rv-img">
            {d.previews.length > 1 && (
              <div className="seg" style={{ marginBottom: 8 }}>
                {d.previews.map((_, i) => (
                  <button key={i} className={page === i ? 'on' : ''} onClick={() => setPage(i)}>
                    Page {i + 1}
                  </button>
                ))}
              </div>
            )}
            <div style={{ position: 'relative' }}>
              <img src={img} alt="Invoice" style={{ width: '100%', display: 'block', borderRadius: 6 }} />
              {hl?.bbox && hl.page === page && (
                <div
                  className="rv-hl"
                  style={{
                    left: hl.bbox.x * 100 + '%',
                    top: hl.bbox.y * 100 + '%',
                    width: hl.bbox.w * 100 + '%',
                    height: hl.bbox.h * 100 + '%',
                  }}
                />
              )}
            </div>
          </div>
        )}
        <div className="rv-main">
          <ReviewHeader
            readOnly={readOnly}
            d={d}
            setD={setD}
            db={db}
            s={s}
            rows={rows}
            po={po}
            poHits={poHits}
            dup={dup}
          />

          <ReviewLines
            rows={rows}
            itemById={itemById}
            hover={hover}
            setHover={setHover}
            setPage={setPage}
            readOnly={readOnly}
            upd={upd}
            d={d}
            setPick={setPick}
            m={m}
            poLine={poLine}
            setD={setD}
            addRow={addRow}
          />

          <div className="card card-pad">
            <div className="rv-sum">
              <div>
                <div className="muted small">Lines to receive</div>
                <b>{inc.length}</b>
              </div>
              <div>
                <div className="muted small">Units into stock</div>
                <b>{r2(inc.reduce((a, r) => a + r.stockQty, 0))}</b>
              </div>
              <div>
                <div className="muted small">Lines total</div>
                <b>{m(sum)}</b>
              </div>
              <div>
                <div className="muted small">Invoice total</div>
                <b>{d.invoiceTotal != null && d.invoiceTotal !== '' ? m(d.invoiceTotal) : '—'}</b>
                {totalDiff != null &&
                  (Math.abs(totalDiff) <= 0.05 ? (
                    <div className="small" style={{ color: 'var(--ok)' }}>
                      <CircleCheck size={12} /> matches
                    </div>
                  ) : (
                    <div className="small" style={{ color: 'var(--danger)' }}>
                      diff {m(totalDiff)}
                    </div>
                  ))}
              </div>
            </div>
            <ReviewActions
              readOnly={readOnly}
              unmatched={unmatched}
              isManager={isManager}
              createUnmatched={createUnmatched}
              inc={inc}
              itemById={itemById}
              d={d}
              returns={returns}
              badQty={badQty}
              badPrice={badPrice}
              aboveSell={aboveSell}
              toCheck={toCheck}
              setD={setD}
            />
            {d.acceptedAt && (
              <div className="muted small">
                Accepted {fmtDT(d.acceptedAt)} by {db.employees.find((e) => e.id === d.acceptedBy)?.name}
              </div>
            )}
          </div>
        </div>
      </div>
      {!readOnly && (
        <div className="rv-foot">
          {d.status === 'pending' && isManager && (
            <button className="btn danger" onClick={reject}>
              <X size={16} />
              Reject
            </button>
          )}
          <div style={{ flex: 1 }} />
          {(() => {
            const why = !inc.length
              ? 'Tick at least one line'
              : unmatched
                ? `${unmatched} line${unmatched === 1 ? '' : 's'} still need an item (red)`
                : badQty.length
                  ? 'A quantity is missing or not valid'
                  : badPrice.length
                    ? 'A unit cost is not valid'
                    : ''
            return isManager && why ? (
              <span className="why">{why}</span>
            ) : !isManager && !inc.length ? (
              <span className="why">Tick at least one line</span>
            ) : null
          })()}
          {isManager ? (
            <>
              <button className="btn" onClick={savePending} disabled={!rows.length}>
                Save for later
              </button>
              <button className="btn primary" disabled={!canAccept} onClick={accept}>
                <Check size={18} />
                ACCEPT & ADD TO STOCK
              </button>
            </>
          ) : (
            <button className="btn primary" disabled={!inc.length} onClick={savePending}>
              <Check size={18} />
              SUBMIT FOR APPROVAL
            </button>
          )}
        </div>
      )}
      {pick &&
        (() => {
          const row = rows.find((r) => r.key === pick)
          return (
            <ItemPicker
              db={db}
              row={row}
              isManager={isManager}
              onClose={() => setPick(null)}
              onPick={(itemId) => {
                upd(pick, { itemId, confirmed: true, score: 1, how: 'manual' })
                setPick(null)
              }}
              onCreate={() => {
                setNewItem(row)
                setPick(null)
              }}
            />
          )
        })()}
      {newItem && (
        <ItemModal
          db={db}
          setDb={setDb}
          allowVariants={false}
          stockNote="from this delivery"
          item={newItemFor(newItem)}
          onClose={() => setNewItem(null)}
          onSave={(it) => {
            const id = it.id
            setDb((db2) => {
              db2.items.push({
                ...it,
                id,
                price: it.price === '' || it.price == null ? null : r2(Number(it.price)),
                cost: r2(Number(it.cost) || 0),
                stockBy: {},
                priceBy: Object.fromEntries(
                  Object.entries(it.priceBy || {})
                    .filter(([, v]) => v !== '' && v != null)
                    .map(([k, v]) => [k, r2(Number(v))]),
                ),
                lowStock: Number(it.lowStock) || 0,
              })
              autoSkus(db2)
              return db2
            })
            upd(newItem.key, { itemId: id, confirmed: true, score: 1, how: 'new' })
            setNewItem(null)
            toast('Item created')
          }}
        />
      )}
    </div>
  )
}

const titleCase = (t) =>
  (t || '')
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace(/\b(\d+)(ml|l|g|kg|s)\b/gi, (_, n, u) => n + u.toLowerCase())
