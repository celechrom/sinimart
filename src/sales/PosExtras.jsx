// POS extras: price check (handy on the Sunmi V3 Plus scanner)
import { useEffect, useMemo, useRef, useState } from 'react'
import { ScanSearch, Package, CalendarClock } from 'lucide-react'
import { money } from '../core/format'
import { findCode, viewItems, codesOf, levelsOf, searchItems } from '../items/catalog'
import { unitsOf, fmtQty } from '../items/units'
import { promoPriceFor } from './promotions'
import { batchesLeft, daysTo } from '../stock/batches'
import { isBundle, bundleAvail } from '../stock/stockRules'
import { ItemThumb } from '../items/Items'
import { rowButton } from '../core/ui'
import { storeName } from '../core/shops'
import { can } from '../core/perms'
import { holderOf } from '../stock/levels'
import { onTickets, leftOf } from '../stock/onTickets'
import { loadDraft } from './ticketDraft'

export function PriceCheck({ db, storeId, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [q, setQ] = useState('')
  const [hit, setHit] = useState(null)
  const ref = useRef()
  const shopItems = viewItems(db, storeId)
  const items = useMemo(() => shopItems.filter((i) => !i.hasVariants), [shopItems])
  const matches = q.trim().length >= 2 && !/^\d{6,}$/.test(q.trim()) ? searchItems(items, q, 8) : []
  // keep the box focused so the scanner always types into it
  useEffect(() => {
    const t = setInterval(() => {
      if (document.activeElement?.tagName !== 'INPUT' && !document.querySelector('.modal-wrap')) ref.current?.focus()
    }, 800)
    return () => clearInterval(t)
  }, [])
  const look = (code) => {
    const c = String(code).trim()
    if (!c) return
    let h = findCode(items, c)
    if (!h && /^2\d{12}$/.test(c)) {
      const it = items.find((i) => i.barcode && i.barcode.startsWith('2' + c.slice(1, 6)))
      if (it) h = { item: it, unit: null, weight: Number(c.slice(7, 12)) / 1000 }
    }
    if (!h && matches.length === 1) h = { item: matches[0], unit: null }
    setHit(h || { notFound: c })
    setQ('')
  }
  const it = hit?.item
  const full = it && db.items.find((x) => x.id === it.id)
  const held = full && holderOf(db.items, full) // a variant of a shared stock reads the item's number
  // less what is on tickets: the saved ones, and the one left on the selling screen
  const [draft] = useState(() => loadDraft(storeId))
  const onTicket = onTickets(db, { storeId, openId: draft?.openId, lines: draft?.lines })
  const mine = held && it.trackStock ? onTicket.of(held, storeId) : 0
  const promo = it && it.price != null ? promoPriceFor(db, it, storeId, it.price) : null
  const showCost = can(db, user, 'pos.viewCost')
  return (
    <div style={{ maxWidth: 720 }}>
      <div className="card card-pad">
        <div className="row">
          <ScanSearch size={22} color="var(--brand)" />
          <input
            ref={ref}
            autoFocus
            className="input grow"
            style={{ fontSize: 20, padding: 14 }}
            placeholder="Scan a barcode or type a name"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && look(q)}
          />
        </div>
        {matches.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {matches.map((i) => (
              <div
                key={i.id}
                className="list-item"
                {...rowButton(() => {
                  setHit({ item: i, unit: null })
                  setQ('')
                })}
              >
                <span className="grow">{i.name}</span>
                <b className="tnum">{i.price == null ? 'Variable' : m(i.price)}</b>
              </div>
            ))}
          </div>
        )}
      </div>
      {hit?.notFound && (
        <div className="card card-pad">
          <div className="empty">
            <Package size={36} />
            No item with code <b>{hit.notFound}</b>
          </div>
        </div>
      )}
      {it && (
        <div className="card card-pad">
          <div className="row pc-head" style={{ alignItems: 'flex-start', gap: 14 }}>
            <ItemThumb db={db} item={it} size={72} />
            <div className="grow">
              <div style={{ fontSize: 20, fontWeight: 700 }}>{it.name}</div>
              <div className="small muted">
                {db.categories.find(
                  (c) =>
                    c.id ===
                    (full?.parentId ? db.items.find((x) => x.id === full.parentId)?.categoryId : it.categoryId),
                )?.name || ''}
                {it.sku ? ' · ' + it.sku : ''}
                {codesOf(it).length ? ' · ' + codesOf(it).join(', ') : ''}
              </div>
            </div>
            <div className="pc-price" style={{ textAlign: 'right' }}>
              <div className="pay-amount tnum" style={{ fontSize: 34 }}>
                {hit.unit ? m(Number(hit.unit.price)) : it.price == null ? 'Variable' : m(it.price)}
                {it.soldBy === 'weight' && !hit.unit ? <span className="small">/kg</span> : null}
              </div>
              {hit.unit && (
                <div className="muted">
                  {hit.unit.name} of {hit.unit.qty}
                </div>
              )}
              {hit.weight ? (
                <div className="muted">
                  {hit.weight} kg = <b>{m(hit.weight * it.price)}</b>
                </div>
              ) : null}
              {promo && (
                <div className="promopill" style={{ position: 'static', display: 'inline-block', marginTop: 4 }}>
                  {promo.multi ? promo.label : 'PROMO ' + m(promo.price)}
                </div>
              )}
            </div>
          </div>
          <div className="grid2" style={{ marginTop: 16 }}>
            <div>
              <h4>Prices</h4>
              {unitsOf(it)
                .filter((u) => u.id === 'base' || (u.price != null && u.price !== ''))
                .map((u) => (
                  <div
                    key={u.id}
                    className="row small"
                    style={{ padding: '5px 0', borderBottom: '1px solid var(--line)' }}
                  >
                    <span className="grow">
                      {u.name}
                      {u.qty > 1 ? ` × ${u.qty}` : ''}
                    </span>
                    <b className="tnum">
                      {u.price == null || u.price === '' ? '—' : m(Number(u.id === 'base' ? it.price : u.price))}
                    </b>
                  </div>
                ))}
              {levelsOf(db)
                .filter((lv) => full?.levelPrices?.[lv.id] != null)
                .map((lv) => (
                  <div
                    key={lv.id}
                    className="row small"
                    style={{ padding: '5px 0', borderBottom: '1px solid var(--line)' }}
                  >
                    <span className="grow">{lv.name} price</span>
                    <b className="tnum">{m(full.levelPrices[lv.id])}</b>
                  </div>
                ))}
              {showCost && (
                <div className="row small muted" style={{ padding: '5px 0' }}>
                  <span className="grow">Cost</span>
                  <span className="tnum">{it.costPct > 0 ? `${it.costPct}% of price` : m(it.cost)}</span>
                </div>
              )}
            </div>
            <div>
              <h4>Stock</h4>
              {isBundle(it) ? (
                db.stores.map((st) => (
                  <div
                    key={st.id}
                    className="row small"
                    style={{
                      padding: '5px 0',
                      borderBottom: '1px solid var(--line)',
                      fontWeight: st.id === storeId ? 700 : 400,
                    }}
                  >
                    <span className="grow">{storeName(db, st.id)}</span>
                    <span className="tnum">{bundleAvail(db, it, st.id, onTicket) ?? '—'} sets</span>
                  </div>
                ))
              ) : !it.trackStock ? (
                <div className="muted small">Stock not tracked</div>
              ) : held?.sharedStock ? (
                <div className="row small" style={{ padding: '5px 0', borderBottom: '1px solid var(--line)' }}>
                  <span className="grow">All shops (one combined stock)</span>
                  <span
                    className="tnum"
                    style={{ color: leftOf(held, storeId, onTicket) <= 0 ? 'var(--danger)' : undefined }}
                  >
                    {fmtQty(it, leftOf(held, storeId, onTicket))}
                  </span>
                </div>
              ) : (
                db.stores.map((st) => (
                  <div
                    key={st.id}
                    className="row small"
                    style={{
                      padding: '5px 0',
                      borderBottom: '1px solid var(--line)',
                      fontWeight: st.id === storeId ? 700 : 400,
                    }}
                  >
                    <span className="grow">{storeName(db, st.id)}</span>
                    <span
                      className="tnum"
                      style={{ color: leftOf(held, st.id, onTicket) <= 0 ? 'var(--danger)' : undefined }}
                    >
                      {fmtQty(it, leftOf(held, st.id, onTicket))}
                    </span>
                  </div>
                ))
              )}
              {mine > 0 && (
                <div className="row small muted" style={{ padding: '5px 0' }}>
                  {`${fmtQty(it, mine)} on unpaid tickets, already taken off`}
                </div>
              )}
              {it.trackStock &&
                batchesLeft(db, it.id, storeId)
                  .slice(0, 3)
                  .map((b) => (
                    <div key={b.id} className="row small" style={{ padding: '5px 0' }}>
                      <CalendarClock size={14} />
                      <span className="grow">Expires {b.expiry}</span>
                      <span
                        style={{ color: daysTo(b.expiry) <= (s.expiryWarnDays || 30) ? 'var(--danger)' : undefined }}
                      >
                        {b.left} left · {daysTo(b.expiry)} days
                      </span>
                    </div>
                  ))}
            </div>
          </div>
        </div>
      )}
      {!hit && (
        <div className="muted small">
          Scan any barcode (also carton barcodes and scale labels) to see the price, promotions and stock in every shop.
        </div>
      )}
    </div>
  )
}
