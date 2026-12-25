// Shifts: opening a shift, the list of shifts, money in or out of the drawer, and closing a shift.
import { Field, toast, rowButton, askConfirm, Modal } from '../core/ui'
import { floatDiffers, DENOMS } from './shiftSummary'
import { r2, uid, fmtDT } from '../core/format'
import { isManagerUser, askManagerPin, bigMoneyOk, askReason } from '../staff/ManagerPin'
import { logAudit } from '../core/audit'
import { storeName } from '../core/shops'
import { clip } from '../core/valid'
import { tillName } from '../core/shifts'
import { signed } from '../reports/Dashboard'
import { payInOut } from './money'
import { AlertTriangle, Minus, Plus } from 'lucide-react'

// (part of Shifts)
export function OpenShiftCard({
  till,
  s,
  cashErr,
  start,
  cashStep,
  setStart,
  training,
  usual,
  db,
  storeId,
  user,
  m,
  setDb,
}) {
  return (
    <div className="card card-pad" style={{ maxWidth: 520 }}>
      <h4>Open shift on this till</h4>
      <Field label={`Starting cash in drawer (${s.currency})`} error={cashErr(start, 'Starting cash')}>
        <input
          className="input"
          type="number"
          step={cashStep}
          min="0"
          value={start}
          onChange={(e) => setStart(e.target.value)}
          placeholder="0.00"
        />
        {Number(start) < 0 && (
          <span className="small" style={{ color: 'var(--danger)' }}>
            Starting cash can't be negative
          </span>
        )}
      </Field>
      <button
        className="btn primary block"
        disabled={!!cashErr(start)}
        onClick={async () => {
          if (training) {
            toast('Training mode: practice only — the shift is not opened')
            setStart(String(usual))
            return
          }
          // 0 or the usual float is normal (the owner took the cash); any other starting cash should be what the last shift counted — otherwise a manager approves it and it is logged
          const lastSh = db.shifts
            .filter((x) => x.closedAt && x.storeId === storeId && (!x.deviceId || x.deviceId === till))
            .sort((a, b) => b.closedAt - a.closedAt)[0]
          const differs = !!lastSh && floatDiffers(start, lastSh.actualCash, usual)
          const fd = lastSh ? r2((Number(start) || 0) - (lastSh.actualCash || 0)) : 0
          if (differs && !isManagerUser(db, user)) {
            const by = await askManagerPin({
              db,
              title: 'Manager approval',
              why: `The last shift here was closed with ${m(lastSh.actualCash || 0)} counted, but the new shift starts with ${m(Number(start) || 0)}. A manager or the owner approves a different starting cash.`,
            })
            if (!by) return
          }
          setDb((d) => {
            if (differs)
              logAudit(d, {
                type: 'float_differs',
                storeId,
                employeeId: user.id,
                detail: `Shift opened with ${m(Number(start) || 0)}; the last count was ${m(lastSh.actualCash || 0)}`,
                amount: Math.abs(fd),
              })
            d.shifts.push({
              id: uid('sh_'),
              storeId,
              deviceId: till,
              openedAt: Date.now(),
              openedBy: user.id,
              startCash: r2(Number(start) || 0),
              moves: [],
            })
            return d
          })
          setStart(String(usual))
          toast('Shift opened')
        }}
      >
        OPEN SHIFT
      </button>
    </div>
  )
}

// (part of Shifts)
export function ShiftList({ one, till, db, storeId, summarize, setView, m }) {
  return (
    <div className="card tbl-wrap">
      <table className="tbl">
        <thead>
          <tr>
            {!one && <th>Shop</th>}
            {!till && <th>Till</th>}
            <th>Opened</th>
            <th>Closed</th>
            <th className="num">Expected</th>
            <th className="num">Actual</th>
            <th className="num">Difference</th>
          </tr>
        </thead>
        <tbody>
          {[...db.shifts]
            .filter(
              (x) => x.closedAt && (!one || x.storeId === storeId) && (!till || !x.deviceId || x.deviceId === till),
            )
            .reverse()
            .map((x) => {
              const e = summarize(x).expected
              return (
                <tr key={x.id} className="click" {...rowButton(() => setView(x))}>
                  {!one && <td>{storeName(db, x.storeId)}</td>}
                  {!till && <td>{x.deviceId ? clip(tillName(db, x.deviceId), 24) : '—'}</td>}
                  <td>{fmtDT(x.openedAt)}</td>
                  <td>{fmtDT(x.closedAt)}</td>
                  <td className="num">{m(e)}</td>
                  <td className="num">{m(x.actualCash)}</td>
                  <td
                    className="num"
                    style={{
                      color:
                        x.actualCash - e < -0.009
                          ? 'var(--danger)'
                          : x.actualCash - e > 0.009
                            ? 'var(--warn)'
                            : undefined,
                    }}
                  >
                    {signed(m, r2(x.actualCash - e))}
                  </td>
                </tr>
              )
            })}
          {!db.shifts.some((x) => x.closedAt) && (
            <tr>
              <td colSpan={6} className="muted">
                No closed shifts yet
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

// (part of Shifts)
export function CashMovePopup({ mv, blind, summarize, cur, cashErr, m, training, setMv, db, user, setDb, cashStep }) {
  return (
    mv &&
    (() => {
      const over = !blind && mv.kind === 'out' && Number(mv.amount) > summarize(cur).expected + 0.004
      const err =
        mv.amount === ''
          ? ''
          : !(Number(mv.amount) > 0)
            ? 'Enter an amount above 0'
            : cashErr(mv.amount) ||
              (over
                ? blind
                  ? 'That is more than the drawer holds'
                  : `The drawer should only have ${m(summarize(cur).expected)}`
                : '')
      const noteErr = mv.kind === 'out' && mv.note.trim().length < 3 ? 'Say what the cash is for' : ''
      const ok = mv.amount !== '' && !err && !noteErr
      const saveMv = async () => {
        if (!ok) return
        if (training) {
          toast('Training mode: practice only — nothing saved')
          setMv(null)
          return
        }
        const amt = r2(Number(mv.amount))
        // big pay outs need a manager (Settings → manager approval limit)
        // a pay out always says what it was for, and is confirmed with the amount
        if (
          mv.kind === 'out' &&
          !(await askConfirm(
            <>
              <b>Pay out {m(amt)} from the drawer?</b>
              <p>
                For: {mv.note.trim()}.{' '}
                {blind ? '' : <> The drawer should then hold {m(r2(summarize(cur).expected - amt))}.</>}
              </p>
            </>,
            { ok: 'YES, PAY OUT' },
          ))
        )
          return
        const by =
          mv.kind === 'out'
            ? await bigMoneyOk(db, user, amt, `Paying out ${m(amt)}`, { storeId: cur.storeId, out: true })
            : user
        if (!by) return
        setDb((d) => {
          payInOut(d, { shiftId: cur.id, kind: mv.kind, amount: amt, note: mv.note.trim(), user, approvedBy: by })
          return d
        })
        setMv(null)
        toast(`${mv.kind === 'in' ? 'Pay in' : 'Pay out'} ${m(amt)} saved`)
      }
      return (
        <Modal
          wide
          title={(mv.kind === 'in' ? 'Pay in' : 'Pay out') + (training ? ' (training)' : '')}
          onClose={() => setMv(null)}
          footer={
            <>
              {!ok && mv.amount !== '' && (err || noteErr) && <span className="why">{err || noteErr}</span>}
              <button className="btn primary" disabled={!ok} onClick={saveMv}>
                SAVE
              </button>
            </>
          }
        >
          <form
            noValidate
            onSubmit={(e) => {
              e.preventDefault()
              saveMv()
            }}
          >
            <Field label="Amount" error={err}>
              <input
                autoFocus
                className="input"
                type="number"
                inputMode="decimal"
                step={cashStep}
                min="0"
                value={mv.amount}
                onChange={(e) => setMv({ ...mv, amount: e.target.value })}
              />
            </Field>
            <Field label={mv.kind === 'out' ? 'What is it for? (needed)' : 'Comment'} error={mv.note && noteErr}>
              <input
                className="input"
                aria-label="Comment"
                maxLength={80}
                value={mv.note}
                onChange={(e) => setMv({ ...mv, note: e.target.value })}
                placeholder={mv.kind === 'in' ? 'e.g. Change float from the office' : 'e.g. Supplier payment'}
              />
            </Field>
            <button type="submit" hidden />
          </form>
        </Modal>
      )
    })()
  )
}

// (part of Shifts)
export function CloseShiftForm({
  closing,
  summarize,
  cur,
  countTotal,
  setClosing,
  cashErr,
  training,
  setDb,
  db,
  user,
  blind,
  m,
  storeId,
  closeNow,
}) {
  return (
    closing &&
    (() => {
      const exp = summarize(cur).expected
      const fromCount = countTotal(closing.counts)
      const setCount = (d, v) => setClosing({ ...closing, actual: '', counts: { ...closing.counts, [d]: v } })
      const actual = closing.actual === '' ? fromCount : Number(closing.actual) || 0
      return (
        <Modal
          wide
          title="Close shift"
          onClose={() => setClosing(null)}
          footer={
            <button
              className="btn primary"
              disabled={actual < 0 || (closing.actual !== '' && !!cashErr(closing.actual))}
              onClick={async () => {
                if (training) {
                  toast('Training mode: practice only — turn training off to close the real shift')
                  setClosing(null)
                  return
                }
                const diff = r2(actual - exp)
                // counts are remembered on the shift — a third try (even after cancelling) needs a manager
                const tries = (cur.countTries || []).length + 1
                setDb((d) => {
                  const x = d.shifts.find((y) => y.id === cur.id)
                  if (x) x.countTries = [...(x.countTries || []), r2(actual)]
                  return d
                })
                if (
                  tries >= 3 &&
                  !isManagerUser(db, user) &&
                  !(await askManagerPin({
                    db,
                    title: 'Manager approval',
                    why: 'This is the third count of this drawer. A manager or the owner checks it.',
                  }))
                )
                  return
                // a count that is far off is counted once more, then needs a reason and a manager
                const tol = Math.max(2, r2(exp * 0.01)),
                  off = Math.abs(diff) > tol
                if (off && !closing.recount) {
                  setClosing({ ...closing, recount: true, actual: '', counts: {} })
                  toast(
                    blind
                      ? "The count doesn't match what the system expects. Count the drawer again, note by note."
                      : `${m(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'} — count again to be sure`,
                  )
                  return
                }
                let extra = null
                if (off) {
                  const why = await askReason({
                    title: 'The cash is off',
                    why: 'The second count still does not match. Say what happened — a manager approves closing the shift.',
                    options: [
                      'Counted twice, it is really off',
                      'Cash taken out was not written down',
                      'Wrong change was given',
                      'A till or card mistake',
                    ],
                    ok: 'CONTINUE',
                  })
                  if (!why) return
                  const by = isManagerUser(db, user)
                    ? user
                    : await askManagerPin({
                        db,
                        title: 'Manager approval',
                        why: 'The shift is being closed with the cash off by a lot. A manager or the owner approves it.',
                      })
                  if (!by) return
                  extra = { why, by }
                }
                const parked = db.openTickets.filter((t) => (t.storeId || storeId) === storeId)
                const owners = [
                  ...new Set(parked.map((t) => clip(db.employees.find((e) => e.id === t.employeeId)?.name || '?', 20))),
                ]
                if (
                  await askConfirm(
                    <>
                      <b>Close the shift?</b>
                      <p>
                        Counted {m(actual)}
                        {blind ? (
                          ''
                        ) : (
                          <>
                            {' '}
                            · expected {m(exp)} ·{' '}
                            {Math.abs(diff) < 0.005
                              ? 'no difference'
                              : diff > 0
                                ? `${m(diff)} over`
                                : `${m(-diff)} short`}
                          </>
                        )}
                        . The shift can't be opened again.
                      </p>
                      {parked.length > 0 && (
                        <p className="why">
                          <AlertTriangle size={14} aria-hidden="true" /> {parked.length} parked ticket
                          {parked.length === 1 ? '' : 's'} still open ({owners.join(', ')}). They are not paid and not
                          in this shift's cash.
                        </p>
                      )}
                    </>,
                    { ok: 'CLOSE SHIFT' },
                  )
                )
                  closeNow(extra)
              }}
            >
              CLOSE SHIFT & PRINT
            </button>
          }
        >
          {closing.recount && (
            <p className="why">
              Count the drawer once more, note by note. If it is still off, a manager approves closing the shift.
            </p>
          )}
          <Field label="Count the cash in the drawer, note by note">
            <div className="denoms">
              {DENOMS.map((d) => (
                <div className="denom" key={d}>
                  <span className="dn">
                    RM{d >= 1 ? d : d.toFixed(2)}
                    <b className="tnum small">
                      {Number(closing.counts[d]) || 0 ? m(d * Number(closing.counts[d])) : ''}
                    </b>
                  </span>
                  <div className="qty-ctl">
                    <button
                      aria-label={'One less RM' + d}
                      disabled={!(Number(closing.counts[d]) > 0)}
                      onClick={() => setCount(d, String(Number(closing.counts[d]) - 1))}
                    >
                      <Minus size={18} />
                    </button>
                    <input
                      className="input"
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      aria-label={'Number of RM' + d}
                      placeholder="0"
                      value={closing.counts[d] ?? ''}
                      onChange={(e) => {
                        const v =
                          e.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                        setCount(d, v)
                      }}
                    />
                    <button
                      aria-label={'One more RM' + d}
                      onClick={() => setCount(d, String((Number(closing.counts[d]) || 0) + 1))}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Field>
          <div className="grid2">
            {blind ? (
              <Field label="Expected cash">
                <div className="muted small">Hidden — count first (blind count)</div>
              </Field>
            ) : (
              <Field label="Expected cash">
                <div className="tnum" style={{ fontSize: 18 }}>
                  {m(exp)}
                </div>
              </Field>
            )}
            <Field label="Actual cash counted">
              <input
                className="input"
                type="number"
                step="0.01"
                min="0"
                value={closing.actual === '' ? (fromCount ? String(fromCount) : '') : closing.actual}
                placeholder="0.00"
                onChange={(e) => setClosing({ ...closing, actual: e.target.value })}
              />
              {actual < 0 && (
                <span className="small" style={{ color: 'var(--danger)' }}>
                  Can't be negative
                </span>
              )}
            </Field>
          </div>
          {!blind && (closing.actual !== '' || Object.values(closing.counts).some((n) => n !== '')) && (
            <div className="muted">
              Difference:{' '}
              <b
                style={{
                  color: actual - exp < -0.009 ? 'var(--danger)' : actual - exp > 0.009 ? 'var(--warn)' : 'var(--ok)',
                }}
              >
                {signed(m, r2(actual - exp))}
              </b>{' '}
              {actual - exp > 0.009 ? '(over)' : actual - exp < -0.009 ? '(short)' : ''}
            </div>
          )}
        </Modal>
      )
    })()
  )
}
