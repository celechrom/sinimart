// The customer pop-up of the selling screen: put a customer on the ticket or add a new one,
// their points, hutang and prepaid balance.
import { useState } from 'react'
import { CreditHistory } from './TicketLog'
import { r2, rightNow, money, phoneOk, emailOk, uid, phoneMsg } from '../core/format'
import { openShiftOf } from '../core/shifts'
import { askConfirm, toast, Modal, Field, rowButton, initials } from '../core/ui'
import { isCashPay } from '../money/payKinds'
import { isManagerUser, askManagerPin, bigMoneyOk } from '../staff/ManagerPin'
import { reverseCreditPayment, receiveCreditPayment } from '../money/money'
import { balanceOf } from '../customers/credit'
import { History, Undo2, Plus } from 'lucide-react'
import { cashOk, NAME_MAX } from '../core/valid'
import { withLog } from './ticketEvents'

export function CustomerModal({ db, setDb, ticket, setTicket, onClose, user, storeId, applyLevel, billNoPoints = 0 }) {
  const [hist, setHist] = useState(false)
  const pick = (c) => {
    setTicket((t) =>
      withLog({ ...t, customerId: c.id, pointsRedeemedPts: 0, custBy: user.id }, user, {
        type: 'customer',
        name: c.name,
      }),
    )
    if (c.priceLevelId) applyLevel(c.priceLevelId)
    else if (
      ticket.priceLevelId &&
      db.customers.find((x) => x.id === ticket.customerId)?.priceLevelId === ticket.priceLevelId
    )
      applyLevel(null)
    onClose()
  }
  const [pay, setPay] = useState(null)
  const s = db.settings
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ name: '', phone: '', email: '' })
  const cur = db.customers.find((c) => c.id === ticket.customerId)
  const [redeem, setRedeem] = useState(String(ticket.pointsRedeemedPts || ''))
  const list = db.customers.filter(
    (c) =>
      !q ||
      c.name.toLowerCase().includes(q.toLowerCase()) ||
      (c.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '') || '###'),
  )
  // the latest payment / top up from the last 24 h can be reversed (wrong amount, wrong customer)
  const lastTop =
    cur &&
    (db.creditTx || []).filter((t) => t.customerId === cur.id && t.type === 'payment').sort((a, b) => b.at - a.at)[0]
  // only while nothing has been bought with it since (balance no higher than right after it),
  // in the same open shift of this shop (or within 30 minutes when no shift is open)
  const reverseWhy = (() => {
    if (!lastTop || !(lastTop.amount > 0) || lastTop.reversed) return null
    const all = (db.creditTx || []).filter((t) => t.customerId === cur.id).sort((a, b) => a.at - b.at)
    let run = 0,
      after = 0
    for (const t of all) {
      run = r2(run + (t.type === 'payment' ? -t.amount : t.amount))
      if (t.id === lastTop.id) after = run
    }
    const sh = openShiftOf(db, storeId)
    if (run > after + 0.004) return 'used since — give a refund instead'
    if (sh ? lastTop.at < sh.openedAt || lastTop.storeId !== storeId : rightNow() - lastTop.at > 30 * 60000)
      return 'too late — only in the same shift'
    return ''
  })()
  const lastTopOk = reverseWhy === '' ? lastTop : null
  const reverseTop = async (t) => {
    if (
      (await askConfirm(
        <>
          <b>
            Reverse {money(t.amount, s)} {t.note === 'Top up' ? 'top up' : 'payment'} at{' '}
            {new Date(t.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}?
          </b>
          <p>
            {cur.name}'s balance goes back by {money(t.amount, s)}.
            {isCashPay(s, t.method) ? ' The cash is taken out of the drawer.' : ''}
          </p>
        </>,
        { ok: 'REVERSE' },
      )) !== true
    )
      return
    const by = isManagerUser(db, user)
      ? user
      : await askManagerPin({ db, title: 'Manager approval', why: 'Reversing a payment needs a manager or the owner.' })
    if (!by) return
    setDb((d) => {
      reverseCreditPayment(d, { tx: t, customer: cur, storeId, user, approvedBy: by })
      return d
    })
    toast(`${money(t.amount, s)} reversed`)
  }
  if (cur && !adding) {
    // never more points than this bill needs
    const pv = Number(s.pointValue) || 0.01
    const need = Math.max(0, Math.ceil(Math.max(0, billNoPoints) / pv - 1e-9))
    const maxPts = Math.min(cur.points, need)
    const typed = Math.floor(Number(redeem) || 0)
    const redeemErr =
      redeem === ''
        ? ''
        : !(Number(redeem) >= 0) || !Number.isInteger(Number(redeem))
          ? 'Whole points, 0 or more'
          : typed > cur.points
            ? `${cur.name} has only ${cur.points} points`
            : typed > need
              ? `This bill needs at most ${need} points`
              : ''
    return (
      <Modal
        title={cur.name}
        onClose={onClose}
        footer={
          <>
            <button
              className="btn danger"
              onClick={() => {
                const hadLevel = cur.priceLevelId && cur.priceLevelId === ticket.priceLevelId
                setTicket((t) =>
                  withLog({ ...t, customerId: null, pointsRedeemedPts: 0 }, user, {
                    type: 'customer_removed',
                    name: cur.name,
                  }),
                )
                if (hadLevel) applyLevel(null)
                onClose()
              }}
            >
              Remove from ticket
            </button>
            <div style={{ flex: 1 }} />
            {redeemErr && <span className="why">{redeemErr}</span>}
            <button
              className="btn primary"
              disabled={!!redeemErr}
              onClick={() => {
                const p = Math.max(0, Math.min(maxPts, Math.floor(Number(redeem) || 0)))
                setTicket((t) =>
                  p === (t.pointsRedeemedPts || 0)
                    ? t
                    : withLog({ ...t, pointsRedeemedPts: p }, user, { type: 'points', pts: p }),
                )
                onClose()
              }}
            >
              DONE
            </button>
          </>
        }
      >
        <div className="grid2">
          <Field label="Phone">
            <div>{cur.phone || '-'}</div>
          </Field>
          <Field label="Points">
            <div>
              <b>{cur.points}</b> <span className="muted small">≈ {money(cur.points * s.pointValue, s)}</span>
            </div>
          </Field>
          <Field label="Visits">
            <div>{cur.visits}</div>
          </Field>
          <Field label="Total spent">
            <div>{money(cur.spent, s)}</div>
          </Field>
        </div>
        {(s.creditEnabled !== false || balanceOf(db, cur.id) !== 0) &&
          (() => {
            const bal = balanceOf(db, cur.id)
            return (
              <div className="card card-pad" style={{ background: 'var(--brand-50)', marginBottom: 14 }}>
                <div className="row">
                  <div className="grow">
                    <div className="small muted">
                      {bal < 0 ? 'Prepaid balance (can be spent)' : 'Credit (hutang) owed'}
                    </div>
                    <b style={{ fontSize: 20, color: bal < 0 ? 'var(--ok)' : undefined }}>{money(Math.abs(bal), s)}</b>
                    <div className="small muted">
                      {cur.creditLimit > 0
                        ? 'Credit limit ' + money(cur.creditLimit, s)
                        : 'No credit limit — can only spend prepaid money'}
                    </div>
                  </div>
                  <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                    {!pay && (
                      <button
                        className="btn"
                        onClick={() => setPay({ amount: bal > 0 ? String(bal) : '', type: s.paymentTypes[0] })}
                      >
                        {bal > 0 ? 'Receive payment' : 'Top up'}
                      </button>
                    )}
                    {(db.creditTx || []).some((t) => t.customerId === cur.id) && (
                      <button className="btn ghost" onClick={() => setHist(!hist)}>
                        <History size={16} />
                        {hist ? 'Hide history' : 'Hutang history'}
                      </button>
                    )}
                  </div>
                </div>
                {hist && (
                  <div style={{ marginTop: 10, maxHeight: 420, overflow: 'auto' }}>
                    <div className="muted small" style={{ marginBottom: 6 }}>
                      Tap a purchase to see who added each item and when. Staff only — the customer doesn't see this.
                    </div>
                    <CreditHistory db={db} customerId={cur.id} />
                  </div>
                )}
                {pay &&
                  (() => {
                    // a top up / repayment is checked, confirmed with the numbers, and big ones need a manager
                    const amt = r2(Number(pay.amount)),
                      cash = isCashPay(s, pay.type)
                    const err =
                      pay.amount === ''
                        ? 'Type the amount'
                        : !(Number(pay.amount) > 0)
                          ? 'More than 0'
                          : Math.abs(Number(pay.amount) * 100 - Math.round(Number(pay.amount) * 100)) > 1e-6
                            ? 'Whole sen only'
                            : amt > 10000
                              ? 'At most RM 10,000 at a time'
                              : cash && !cashOk(amt, Number(s.cashRounding) || 0)
                                ? 'Cash goes in 5 sen steps'
                                : cash &&
                                    s.cashNeedsShift !== false &&
                                    !db.shifts.some((x) => !x.closedAt && x.storeId === storeId)
                                  ? 'Open a shift first — cash is counted in the shift'
                                  : ''
                    const after = r2(bal - amt)
                    const save = async () => {
                      if (err) return
                      const ok = await askConfirm(
                        <>
                          <b>
                            {bal > 0 ? 'Receive' : 'Top up'} {money(amt, s)} for {cur.name}?
                          </b>
                          <p>
                            Paid by {pay.type}.{' '}
                            {after < 0
                              ? `Prepaid balance after this: ${money(-after, s)}.`
                              : `Still owed after this: ${money(after, s)}.`}
                            {bal > 0 && amt > bal ? ` ${money(amt - bal, s)} more than owed becomes prepaid.` : ''}
                          </p>
                        </>,
                        { ok: 'YES, PAID' },
                      )
                      if (!ok) return
                      const by = await bigMoneyOk(
                        db,
                        user,
                        amt,
                        (bal > 0 ? 'This payment' : 'This top up') + ' of ' + money(amt, s),
                        { storeId, customerId: cur.id },
                      )
                      if (!by) return
                      // cash goes into this shop's open shift as a pay-in
                      setDb((d) => {
                        receiveCreditPayment(d, {
                          customer: cur,
                          amount: amt,
                          method: pay.type,
                          storeId,
                          user,
                          approvedBy: by,
                        })
                        return d
                      })
                      setPay(null)
                      toast(`${money(amt, s)} received`)
                    }
                    return (
                      <div style={{ marginTop: 10 }}>
                        <div className="row" style={{ flexWrap: 'wrap' }}>
                          <input
                            className="input"
                            style={{ width: 120 }}
                            type="number"
                            min="0"
                            step={cash ? s.cashRounding || 0.01 : 0.01}
                            autoFocus
                            placeholder="Amount"
                            aria-label="Top up amount"
                            aria-invalid={!!err && pay.amount !== ''}
                            value={pay.amount}
                            onChange={(e) => setPay({ ...pay, amount: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') save()
                            }}
                          />
                          <select
                            aria-label="Payment type"
                            className="input"
                            style={{ width: 'auto' }}
                            value={pay.type}
                            onChange={(e) => setPay({ ...pay, type: e.target.value })}
                          >
                            {s.paymentTypes.map((t) => (
                              <option key={t}>{t}</option>
                            ))}
                          </select>
                          <button className="btn primary" disabled={!!err} onClick={save}>
                            SAVE
                          </button>
                          <button className="btn ghost" onClick={() => setPay(null)}>
                            Cancel
                          </button>
                        </div>
                        {err && pay.amount !== '' && <div className="field-err">{err}</div>}
                        {!err && amt > 0 && (
                          <div className="small muted" style={{ marginTop: 4 }}>
                            {after < 0 ? `Prepaid after: ${money(-after, s)}` : `Still owed after: ${money(after, s)}`}
                            {amt > (Number(s.bigMoneyLimit) || 500) && !isManagerUser(db, user)
                              ? ' · needs a manager PIN'
                              : ''}
                          </div>
                        )}
                      </div>
                    )
                  })()}
                {!pay && lastTop && reverseWhy && (
                  <div className="small muted" style={{ marginTop: 8 }}>
                    Last {lastTop.note === 'Top up' ? 'top up' : 'payment'} ({money(lastTop.amount, s)}) can't be
                    reversed: {reverseWhy}.
                  </div>
                )}
                {!pay && lastTopOk && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className="btn sm ghost" onClick={() => reverseTop(lastTopOk)}>
                      <Undo2 size={14} />
                      Reverse last {lastTopOk.note === 'Top up' ? 'top up' : 'payment'} ({money(lastTopOk.amount, s)})
                    </button>
                  </div>
                )}
              </div>
            )
          })()}
        {s.loyaltyEnabled && (
          <Field
            label={`Redeem points (1 pt = ${money(s.pointValue, s)})`}
            error={redeemErr}
            hint={`This bill can use up to ${maxPts} points (${money(maxPts * pv, s)}).`}
          >
            <div className="row">
              <input
                className="input grow"
                type="number"
                min="0"
                step="1"
                max={maxPts}
                aria-label="Points to redeem"
                value={redeem}
                onChange={(e) => setRedeem(e.target.value)}
              />
              <button className="btn" onClick={() => setRedeem(String(maxPts))}>
                Max
              </button>
            </div>
          </Field>
        )}
      </Modal>
    )
  }
  if (adding) {
    return (
      <Modal
        title="New customer"
        onEnter={() => document.querySelector('.modal-foot .btn.primary:not(:disabled)')?.click()}
        onClose={onClose}
        footer={
          <>
            {!f.name.trim() && <span className="why">Type the name</span>}
            <button
              className="btn primary"
              disabled={!f.name.trim() || !phoneOk(f.phone) || !emailOk(f.email)}
              onClick={() => {
                const c = {
                  id: uid('cu_'),
                  ...f,
                  name: f.name.trim(),
                  phone: f.phone.trim(),
                  email: f.email.trim(),
                  points: 0,
                  visits: 0,
                  spent: 0,
                  note: '',
                  createdAt: Date.now(),
                }
                setDb((d) => {
                  d.customers.push(c)
                  return d
                })
                pick(c)
                toast('Customer added')
              }}
            >
              SAVE
            </button>
          </>
        }
      >
        <Field label="Name">
          <input
            autoFocus
            className="input"
            maxLength={NAME_MAX}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </Field>
        <Field label="Phone">
          <input
            className="input"
            type="tel"
            inputMode="tel"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
          {!phoneOk(f.phone) && (
            <span className="small" style={{ color: 'var(--danger)' }}>
              {phoneMsg(f.phone)}
            </span>
          )}
        </Field>
        <Field label="Email">
          <input
            className="input"
            type="email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
          {!emailOk(f.email) && (
            <span className="small" style={{ color: 'var(--danger)' }}>
              Not a valid email, e.g. name@gmail.com
            </span>
          )}
        </Field>
        <Field label="Member card (optional) — scan to link">
          <input className="input" value={f.code || ''} onChange={(e) => setF({ ...f, code: e.target.value.trim() })} />
        </Field>
      </Modal>
    )
  }
  return (
    <Modal
      title="Add customer to ticket"
      onClose={onClose}
      footer={
        <button
          className="btn primary"
          onClick={() => {
            setAdding(true)
            setF({ name: /\d/.test(q) ? '' : q, phone: /\d/.test(q) ? q : '', email: '' })
          }}
        >
          <Plus size={16} />
          NEW CUSTOMER
        </button>
      }
    >
      <input
        autoFocus
        className="input"
        placeholder="Search name or phone"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div style={{ marginTop: 8 }}>
        {list.slice(0, 50).map((c) => (
          <div key={c.id} className="list-item" {...rowButton(() => pick(c))}>
            <div
              className="dot"
              style={{
                width: 36,
                height: 36,
                background: 'var(--brand-100)',
                color: 'var(--brand-700)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 700,
                fontSize: 13,
              }}
            >
              {initials(c.name)}
            </div>
            <div style={{ flex: 1 }}>
              <b>{c.name}</b>
              <div className="small muted">{c.phone || c.email || '—'}</div>
            </div>
            {balanceOf(db, c.id) > 0 && <span className="badge red">owes {money(balanceOf(db, c.id), s)}</span>}
            {balanceOf(db, c.id) < 0 && <span className="badge green">prepaid {money(-balanceOf(db, c.id), s)}</span>}
            {c.priceLevelId && (
              <span className="badge">
                {(db.settings.priceLevels || []).find((x) => x.id === c.priceLevelId)?.name}
              </span>
            )}
            <span className="badge">{c.points} pts</span>
          </div>
        ))}
        {!list.length && (
          <div className="empty">
            {db.customers.length ? 'No customers match' : 'No customers yet — tap NEW CUSTOMER'}
          </div>
        )}
      </div>
    </Modal>
  )
}
