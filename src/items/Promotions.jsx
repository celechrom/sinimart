// Back Office → Promotions.
import { useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { money, isoDay, fmtDate, uid, r2 } from '../core/format'
import { Toolbar, toast, askConfirm, Modal, Field, SwitchRow, rowButton } from '../core/ui'
import { searchItems } from './catalog'
import { promoState } from '../sales/promotions'
import { nameCase } from '../core/valid'
import { byId } from '../core/lookup'

const STATE = {
  active: ['Active', 'badge green'],
  scheduled: ['Scheduled', 'badge'],
  ended: ['Ended', 'badge gray'],
  off: ['Off', 'badge gray'],
  'not today': ['Not today', 'badge amber'],
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function Promotions({ db, setDb }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [edit, setEdit] = useState(null)
  const desc = (p) =>
    p.type === 'multibuy'
      ? `${p.qty} for ${m(p.price)}`
      : p.type === 'price'
        ? `Promo price ${m(p.price)}`
        : `${p.percent}% off`
  const scope = (p) =>
    [
      p.itemIds?.length ? `${p.itemIds.length} item${p.itemIds.length > 1 ? 's' : ''}` : '',
      p.categoryIds?.length ? p.categoryIds.map((c) => db.categories.find((x) => x.id === c)?.name).join(', ') : '',
    ]
      .filter(Boolean)
      .join(' + ') || '—'
  return (
    <>
      <Toolbar>
        <button
          className="btn primary"
          onClick={() =>
            setEdit({
              id: null,
              name: '',
              type: 'multibuy',
              qty: 2,
              price: '',
              percent: 10,
              itemIds: [],
              categoryIds: [],
              start: isoDay(new Date()),
              end: '',
              days: [],
              storeIds: [],
              memberOnly: false,
              active: true,
            })
          }
        >
          <Plus size={16} />
          ADD PROMOTION
        </button>
      </Toolbar>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Promotion</th>
              <th>Deal</th>
              <th className="hide-sm">Applies to</th>
              <th className="hide-sm">Dates</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(db.promotions || []).map((p) => {
              const st = promoState(p)
              return (
                <tr key={p.id} className="click" {...rowButton(() => setEdit(structuredClone(p)))}>
                  <td>
                    <b style={{ fontWeight: 600 }}>{p.name}</b>
                    {p.memberOnly && (
                      <span className="badge" style={{ marginLeft: 6 }}>
                        members
                      </span>
                    )}
                  </td>
                  <td>{desc(p)}</td>
                  <td className="hide-sm muted">{scope(p)}</td>
                  <td className="hide-sm small">
                    {p.start ? fmtDate(p.start) : 'now'} – {p.end ? fmtDate(p.end) : 'no end'}
                    {p.days?.length ? ` · ${p.days.map((d) => DAYS[d]).join(' ')}` : ''}
                  </td>
                  <td>
                    <span className={STATE[st][1]}>{STATE[st][0]}</span>
                  </td>
                </tr>
              )
            })}
            {!(db.promotions || []).length && (
              <tr>
                <td colSpan={5} className="muted">
                  No promotions yet. Example: "MILO 2 FOR RM40", "WEEKEND 10% OFF SNACKS", "MEMBER PRICE".
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Promotions apply automatically at the POS. If two could apply to one item, the customer gets the better one.
      </div>
      {edit && (
        <PromoModal
          db={db}
          p={edit}
          onClose={() => setEdit(null)}
          onSave={(p) => {
            setDb((d) => {
              d.promotions = d.promotions || []
              const i = d.promotions.findIndex((x) => x.id === p.id)
              if (i >= 0) d.promotions[i] = p
              else d.promotions.push({ ...p, id: uid('pr_') })
              for (const id of p.itemIds) {
                d.tagQueue = (d.tagQueue || []).filter((t) => t.id !== id)
                d.tagQueue.push({ id, at: Date.now() })
              }
              return d
            })
            setEdit(null)
            toast('Promotion saved')
          }}
          onDelete={async () => {
            if (await askConfirm(`Delete ${edit.name}?`)) {
              setDb((d) => {
                d.promotions = d.promotions.filter((x) => x.id !== edit.id)
                return d
              })
              setEdit(null)
            }
          }}
        />
      )}
    </>
  )
}
function PromoModal({ db, p: init, onClose, onSave, onDelete }) {
  const [p, setP] = useState(init)
  const [q, setQ] = useState('')
  const items = db.items.filter((i) => !i.parentId)
  const matches = searchItems(
    items.filter((i) => !p.itemIds.includes(i.id)),
    q,
    6,
  )
  // say what is missing, and stop deals that give stock away
  const qn = Number(p.qty),
    pr = Number(p.price),
    pc = Number(p.percent)
  const why = !p.name.trim()
    ? 'Type the name'
    : !(p.itemIds.length || p.categoryIds.length)
      ? 'Add items or tick a category'
      : p.type === 'multibuy' && !(Number.isInteger(qn) && qn >= 2 && qn <= 100)
        ? 'Buy 2 to 100 items'
        : p.type !== 'percent' && !(pr > 0)
          ? 'Type the price'
          : p.type !== 'percent' && pr > 99999
            ? 'Price too high'
            : p.type === 'percent' && !(pc >= 1 && pc <= 90)
              ? 'Percent off from 1 to 90'
              : p.end && p.start && p.end < p.start
                ? 'The end date is before the start'
                : ''
  const valid = !why
  // items in the deal and what each would sell for
  const inDeal = db.items.filter(
    (i) =>
      !i.hasVariants &&
      i.price != null &&
      (p.itemIds.includes(i.id) ||
        p.itemIds.includes(i.parentId) ||
        p.categoryIds.includes(i.categoryId) ||
        p.categoryIds.includes(byId(db.items).get(i.parentId)?.categoryId)),
  )
  const each = (i) => (p.type === 'multibuy' ? pr / (qn || 1) : p.type === 'price' ? pr : i.price * (1 - pc / 100))
  const belowCost = valid ? inDeal.filter((i) => i.cost > 0 && each(i) < i.cost) : []
  // Low: a "deal" that costs more than the normal price
  const dearer = valid && p.type !== 'percent' ? inDeal.filter((i) => i.price > 0 && each(i) > i.price + 0.004) : []
  const save = async () => {
    if (!valid) return
    if (
      dearer.length &&
      !(await askConfirm(
        <>
          <b>
            {dearer.length} item{dearer.length === 1 ? '' : 's'} would cost more in this deal
          </b>
          <p>
            e.g. {dearer[0].name}: normal {m(dearer[0].price)}, in the deal {m(each(dearer[0]))} each.
          </p>
          <p>Save anyway?</p>
        </>,
        { ok: 'SAVE ANYWAY' },
      ))
    )
      return
    if (belowCost.length) {
      const w = belowCost.sort((a, b) => b.cost - each(b) - (a.cost - each(a)))[0]
      if (
        !(await askConfirm(
          <>
            <b>
              {belowCost.length} item{belowCost.length === 1 ? '' : 's'} would sell below cost
            </b>
            <p>
              e.g. {w.name}: cost {m(w.cost)}, in this deal {m(each(w))} each — a loss of {m(w.cost - each(w))} on every
              one.
            </p>
            <p>Save anyway?</p>
          </>,
          { ok: 'SAVE ANYWAY' },
        ))
      )
        return
    }
    onSave({
      ...p,
      name: nameCase(db, p.name.trim()),
      qty: Number(p.qty),
      price: p.type === 'percent' ? null : r2(Number(p.price)),
      percent: Number(p.percent),
    })
  }
  const m = (n) => money(n, db.settings)
  return (
    <Modal
      guard
      wide
      title={p.id ? 'Edit promotion' : 'New promotion'}
      onClose={onClose}
      footer={
        <>
          {p.id && (
            <button className="btn danger" onClick={onDelete}>
              <Trash2 size={16} />
              Delete
            </button>
          )}
          <div style={{ flex: 1 }} />
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!valid} onClick={save}>
            SAVE
          </button>
        </>
      }
    >
      {dearer.length > 0 && (
        <div className="rv-warn">
          {dearer.length} item{dearer.length === 1 ? '' : 's'} would cost more in this deal than at the normal price.
        </div>
      )}
      {belowCost.length > 0 && (
        <div className="rv-warn red">
          {belowCost.length} item{belowCost.length === 1 ? '' : 's'} in this deal would sell below cost.
        </div>
      )}
      <Field label="Name (shown on receipt & price tags)">
        <input
          autoFocus
          className="input caps"
          value={p.name}
          onChange={(e) => setP({ ...p, name: nameCase(db, e.target.value) })}
          placeholder="e.g. MILO 2 FOR RM40"
        />
      </Field>
      <Field label="Deal">
        <div className="seg" style={{ alignSelf: 'flex-start' }}>
          {[
            ['multibuy', 'Buy X for RM'],
            ['price', 'Promo price'],
            ['percent', '% off'],
          ].map(([k, l]) => (
            <button key={k} className={p.type === k ? 'on' : ''} onClick={() => setP({ ...p, type: k })}>
              {l}
            </button>
          ))}
        </div>
      </Field>
      <div className="grid2">
        {p.type === 'multibuy' && (
          <Field label="Buy how many (items can be mixed)">
            <input
              className="input"
              type="number"
              min="2"
              value={p.qty}
              onChange={(e) => setP({ ...p, qty: e.target.value })}
            />
          </Field>
        )}
        {p.type !== 'percent' && (
          <Field
            label={
              p.type === 'multibuy'
                ? `For (${db.settings.currency}, total)`
                : `Promo price (${db.settings.currency} each)`
            }
          >
            <input
              className="input"
              type="number"
              step="0.01"
              value={p.price ?? ''}
              onChange={(e) => setP({ ...p, price: e.target.value })}
            />
          </Field>
        )}
        {p.type === 'percent' && (
          <Field label="Percent off">
            <input
              className="input"
              type="number"
              min="1"
              max="99"
              value={p.percent}
              onChange={(e) => setP({ ...p, percent: e.target.value })}
            />
          </Field>
        )}
      </div>
      <Field label="Items">
        <input className="input" placeholder="Search items to add" value={q} onChange={(e) => setQ(e.target.value)} />
        {matches.map((i) => (
          <div
            key={i.id}
            className="list-item"
            {...rowButton(() => {
              setP({ ...p, itemIds: [...p.itemIds, i.id] })
              setQ('')
            })}
          >
            <span className="grow">{i.name}</span>
            <Plus size={16} />
          </div>
        ))}
        <div className="row" style={{ flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
          {p.itemIds.map((id) => (
            <span
              key={id}
              className="badge"
              aria-label={'Remove ' + (byId(db.items).get(id)?.name || 'item')}
              style={{ cursor: 'pointer' }}
              {...rowButton(() => setP({ ...p, itemIds: p.itemIds.filter((x) => x !== id) }))}
            >
              {byId(db.items).get(id)?.name} <X size={12} aria-hidden="true" />
            </span>
          ))}
        </div>
      </Field>
      <Field label="Or whole categories">
        {db.categories.map((c) => (
          <label key={c.id} className="check" style={{ display: 'inline-flex', marginRight: 14 }}>
            <input
              type="checkbox"
              checked={p.categoryIds.includes(c.id)}
              onChange={(e) =>
                setP({
                  ...p,
                  categoryIds: e.target.checked ? [...p.categoryIds, c.id] : p.categoryIds.filter((x) => x !== c.id),
                })
              }
            />
            {c.name}
          </label>
        ))}
      </Field>
      <div className="grid2">
        <Field label="Start">
          <input
            className="input"
            type="date"
            value={p.start || ''}
            onChange={(e) => setP({ ...p, start: e.target.value })}
          />
        </Field>
        <Field
          label="End (empty = no end)"
          error={p.end && p.start && p.end < p.start ? 'Must be on or after the start' : ''}
        >
          <input
            className="input"
            type="date"
            min={p.start || undefined}
            value={p.end || ''}
            onChange={(e) => setP({ ...p, end: e.target.value })}
          />
        </Field>
      </div>
      <Field label="Only on these days (none = every day)">
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {DAYS.map((d, i) => (
            <button
              key={d}
              className={'btn sm' + (p.days.includes(i) ? ' primary' : '')}
              onClick={() => setP({ ...p, days: p.days.includes(i) ? p.days.filter((x) => x !== i) : [...p.days, i] })}
            >
              {d}
            </button>
          ))}
        </div>
      </Field>
      <Field label="Shops (none = all shops)">
        {db.stores.map((st) => (
          <label key={st.id} className="check" style={{ display: 'inline-flex', marginRight: 14 }}>
            <input
              type="checkbox"
              checked={p.storeIds.includes(st.id)}
              onChange={(e) =>
                setP({
                  ...p,
                  storeIds: e.target.checked ? [...p.storeIds, st.id] : p.storeIds.filter((x) => x !== st.id),
                })
              }
            />
            {st.name}
          </label>
        ))}
      </Field>
      <SwitchRow
        label="Members only"
        hint="Applies only when a customer is added to the ticket (member price)"
        checked={p.memberOnly}
        onChange={(v) => setP({ ...p, memberOnly: v })}
      />
      <SwitchRow label="Active" checked={p.active !== false} onChange={(v) => setP({ ...p, active: v })} />
    </Modal>
  )
}
