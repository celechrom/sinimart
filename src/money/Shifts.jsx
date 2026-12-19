// Shifts: open, pay in / out, close with the cash count.
import { useState } from 'react'
import { Printer, AlertTriangle } from 'lucide-react'
import { notify } from '../core/alerts'
import { logAudit } from '../core/audit'
import { money, fmtDT, r2, fmtTime, uid, rightNow } from '../core/format'
import { storeName, ALL } from '../core/model'
import { useStore } from '../core/store'
import { toast, printNode, Field, askConfirm, Modal, rowButton } from '../core/ui'
import { clip, cashOk } from '../core/valid'
import { printerReady, sendBytes, shiftBytes, printerCfg, openDrawer as kickDrawer } from '../devices/printer'
import { openShiftOf, openShiftsOf, thisTill, tillName } from '../core/shifts'
import { payInOut } from './money'
import { summarizeShift, DENOMS, shiftText, usualFloat, floatDiffers } from './shiftSummary'
import { minus, signed } from '../reports/Dashboard'
import { isManagerUser, askManagerPin, bigMoneyOk, askReason } from '../staff/ManagerPin'
import { ShiftCashAi } from '../ai/ShiftCashAi'

// Shifts / cash management
// printed shift slip (X report while open, Z report when closed)
export async function printShift(db, sh) {
  if (printerReady()) {
    try {
      await sendBytes(shiftBytes(db, sh, printerCfg().width))
      return
    } catch (e) {
      toast('Printer: ' + (e.message || e) + ' — using normal print')
    }
  }
  printNode(<ShiftSlip db={db} sh={sh} />)
}
const SlipRow = ({ l, v, b }) => (
  <div className="r" style={{ fontWeight: b ? 700 : 400 }}>
    <span>{l}</span>
    <span>{v}</span>
  </div>
)
function ShiftSlip({ db, sh }) {
  const s = db.settings,
    m = (n) => money(n, s),
    x = summarizeShift(db, sh)
  const emp = (id) => db.employees.find((e) => e.id === id)?.name || '-'
  return (
    <>
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>
        {s.storeName}
      </div>
      <div className="c">
        {storeName(db, sh.storeId)}
        {sh.deviceId ? ' · ' + tillName(db, sh.deviceId) : ''}
      </div>
      <div className="c" style={{ fontWeight: 700, marginTop: 6 }}>
        {sh.closedAt ? 'SHIFT CLOSED (Z)' : 'SHIFT REPORT (X)'}
      </div>
      <hr />
      <div className="clip">
        Opened {fmtDT(sh.openedAt)} · {clip(emp(sh.openedBy) || '', 24)}
      </div>
      {sh.closedAt && (
        <div className="clip">
          Closed {fmtDT(sh.closedAt)} · {clip(emp(sh.closedBy) || '', 24)}
        </div>
      )}
      <hr />
      <SlipRow l="Starting cash" v={m(sh.startCash)} />
      <SlipRow l="Cash payments" v={m(x.cashSales)} />
      <SlipRow l="Cash refunds" v={minus(m, x.cashRefunds)} />
      <SlipRow l="Paid in" v={m(x.payIn)} />
      <SlipRow l="Paid out" v={minus(m, x.payOut)} />
      <SlipRow l="Expected cash" v={m(x.expected)} b />
      {sh.closedAt && (
        <>
          <SlipRow l="Counted cash" v={m(sh.actualCash)} />
          <SlipRow l="Difference" v={signed(m, r2(sh.actualCash - x.expected))} b />
        </>
      )}
      {sh.counts && (
        <>
          <hr />
          {DENOMS.filter((d) => sh.counts[d]).map((d) => (
            <SlipRow key={d} l={`RM${d >= 1 ? d : d.toFixed(2)} x ${sh.counts[d]}`} v={m(d * sh.counts[d])} />
          ))}
        </>
      )}
      <hr />
      <SlipRow l="Gross sales" v={m(x.gross)} />
      <SlipRow l="Returns" v={'-' + m(x.returns)} />
      <SlipRow l="Discounts" v={'-' + m(x.disc)} />
      <SlipRow l="Net sales" v={m(x.net)} b />
      <SlipRow l="Receipts" v={x.count} />
      <hr />
      {Object.entries(x.byPay).map(([k, v]) => (
        <SlipRow key={k} l={k} v={m(v)} />
      ))}
      {sh.moves.length > 0 && (
        <>
          <hr />
          {sh.moves.map((mv) => (
            <SlipRow
              key={mv.id}
              l={`${fmtTime(mv.at)} ${mv.kind === 'in' ? 'In' : 'Out'} ${mv.note || ''}`}
              v={(mv.kind === 'in' ? '' : '-') + m(mv.amount)}
            />
          ))}
        </>
      )}
      <hr />
      <div className="c">Printed {fmtDT(rightNow())}</div>
    </>
  )
}
const ReportRow = ({ l, v, b }) => (
  <div className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--line)', fontWeight: b ? 700 : 400 }}>
    <span className="grow">{l}</span>
    <span className="tnum">{v}</span>
  </div>
)
// One shift on screen: the cash drawer and the sales. blind = the expected cash is hidden while the shift is open
// (staff who aren't managers count the drawer without seeing what it should hold).
function ShiftReport({ db, cloud, sh, blind }) {
  const m = (n) => money(n, db.settings)
  const x = summarizeShift(db, sh)
  const hide = blind && !sh.closedAt
  return (
    <>
      <div className="muted small clip" style={{ marginBottom: 10 }}>
        Opened {fmtDT(sh.openedAt)} by {clip(db.employees.find((e) => e.id === sh.openedBy)?.name || '', 24)}
        {sh.deviceId ? ` on ${clip(tillName(db, sh.deviceId), 24)}` : ''}
        {sh.closedAt ? ` · closed ${fmtDT(sh.closedAt)}` : ''}
      </div>
      <h4>Cash drawer</h4>
      <ReportRow l="Starting cash" v={m(sh.startCash)} />
      {!hide && (
        <>
          <ReportRow l="Cash payments" v={m(x.cashSales)} />
          <ReportRow l="Cash refunds" v={minus(m, x.cashRefunds)} />
        </>
      )}
      <ReportRow l="Paid in" v={m(x.payIn)} />
      <ReportRow l="Paid out" v={minus(m, x.payOut)} />
      {hide ? (
        <div className="small muted" style={{ padding: '7px 0' }}>
          Blind count: the expected cash is shown to managers only.
        </div>
      ) : (
        <ReportRow l="Expected cash amount" v={m(x.expected)} b />
      )}
      {sh.closedAt && (
        <>
          <ReportRow l="Actual cash amount" v={m(sh.actualCash)} />
          <ReportRow l="Difference (over + / short -)" v={signed(m, r2(sh.actualCash - x.expected))} b />
        </>
      )}
      {!hide && <ShiftCashAi db={db} cloud={cloud} sh={sh} />}
      {sh.counts && (
        <div className="small muted" style={{ padding: '6px 0' }}>
          Counted:{' '}
          {DENOMS.filter((d) => sh.counts[d])
            .map((d) => `RM${d >= 1 ? d : d.toFixed(2)}×${sh.counts[d]}`)
            .join(' · ')}
        </div>
      )}
      <h4 style={{ marginTop: 18 }}>Sales summary</h4>
      <ReportRow l="Gross sales" v={m(x.gross)} />
      {x.returns > 0 && <ReportRow l="Returns & exchanges" v={'-' + m(x.returns)} />}
      <ReportRow l="Discounts" v={minus(m, x.disc)} />
      <ReportRow l="Net sales" v={m(x.net)} b />
      <ReportRow l="Taxes" v={m(x.tax)} />
      {Math.abs(x.rounding) > 0.004 && <ReportRow l="Cash rounding" v={signed(m, x.rounding)} />}
      <ReportRow l="Receipts" v={x.count} />
      {!hide && Object.entries(x.byPay).map(([k, v]) => <ReportRow key={k} l={k} v={m(v)} />)}
      {!hide && (
        <button className="btn" style={{ marginTop: 12 }} onClick={() => printShift(db, sh)}>
          <Printer size={16} />
          Print {sh.closedAt ? 'shift slip' : 'X report'}
        </button>
      )}
    </>
  )
}
export function Shifts({ db, setDb, user, cloud, training, posMode }) {
  const cashStep = Number(db.settings.cashRounding) >= 0.05 ? 0.05 : 0.01
  const cashErr = (v, what = 'Amount') =>
    v === '' || v == null
      ? ''
      : isNaN(Number(v))
        ? 'Type a number'
        : Number(v) < 0
          ? `${what} can't be below 0`
          : !cashOk(v, cashStep)
            ? cashStep === 0.05
              ? 'Cash comes in 5 sen steps (e.g. 100.55)'
              : 'At most 2 decimals'
            : ''
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  // on the till, Pay in / Pay out first asks for a PIN (the person's own, or a manager's); then the drawer opens at once and the amount is typed while the cash is moved (same switch as cash sales)
  const startMove = async (kind) => {
    if (posMode && !training && printerCfg().drawerOnCash) {
      const by = await askManagerPin({
        db,
        title: kind === 'out' ? 'Pay out' : 'Pay in',
        why: 'Enter your PIN to open the cash drawer.',
        need: (e) => e.id === user.id || isManagerUser(db, e),
      })
      if (!by) return
      kickDrawer()
    }
    setMv({ kind, amount: '', note: '' })
  }
  const one = storeId && storeId !== ALL
  // a till works in its own shift; Back Office looks at the shop's open shifts and picks one when there are several
  const till = thisTill()
  const openHere = one ? openShiftsOf(db, storeId) : []
  const [pickId, setPickId] = useState(null)
  const cur = !one
    ? null
    : till
      ? openShiftOf(db, storeId)
      : openHere.find((x) => x.id === pickId) || (openHere.length === 1 ? openHere[0] : null)
  const openElsewhere = !one ? db.shifts.filter((x) => !x.closedAt) : []
  const usual = usualFloat(db.settings)
  const [start, setStart] = useState(String(usual)) // the owner takes the cash after every shift, so a new shift starts at the usual float
  const [mv, setMv] = useState(null)
  const [closing, setClosing] = useState(null)
  const [view, setView] = useState(null)
  const summarize = (sh) => summarizeShift(db, sh)

  // Low: blind count — staff who aren't managers count the drawer without seeing what it should hold
  const blind = !isManagerUser(db, user) && db.settings.blindCount !== false
  const closeNow = (extra) => {
    const counts =
      closing.counts && Object.values(closing.counts).some((v) => Number(v) > 0)
        ? Object.fromEntries(
            Object.entries(closing.counts)
              .filter(([, v]) => Number(v) > 0)
              .map(([k, v]) => [k, Number(v)]),
          )
        : null
    let closed
    const actual = closing.actual === '' ? countTotal(closing.counts) : Number(closing.actual) || 0
    setDb((d) => {
      const x = d.shifts.find((y) => y.id === cur.id)
      x.closedAt = Date.now()
      x.actualCash = r2(actual)
      x.closedBy = user.id
      if (counts) x.counts = counts
      if (extra?.why) {
        x.diffWhy = extra.why
        x.diffApprovedBy = extra.by?.id
        logAudit(d, {
          type: 'shift_off',
          storeId: x.storeId,
          employeeId: user.id,
          detail:
            `Shift closed ${m(Math.abs(r2(actual - summarize(x).expected)))} ${actual < summarize(x).expected ? 'short' : 'over'} — ${extra.why}` +
            (extra.by?.id !== user.id ? ` (approved by ${extra.by.name})` : ''),
          amount: Math.abs(r2(actual - summarize(x).expected)),
        })
      }
      closed = JSON.parse(JSON.stringify(x))
      return d
    })
    setClosing(null)
    toast('Shift closed')
    if (closed) {
      const after = { ...db, shifts: db.shifts.map((x) => (x.id === closed.id ? closed : x)) }
      printShift(after, closed)
      notify(after, 'shift', '🧾 ' + shiftText(after, closed))
    }
  }
  const countTotal = (c) => r2(DENOMS.reduce((a, d) => a + d * (Number(c?.[d]) || 0), 0))

  return (
    <>
      {!one ? (
        <div className="card card-pad" style={{ maxWidth: 620 }}>
          <h4>Open shifts</h4>
          {openElsewhere.map((x) => (
            <div key={x.id} className="list-item" {...rowButton(() => setView(x))}>
              <span className="grow">
                {storeName(db, x.storeId)}
                {x.deviceId ? ' · ' + clip(tillName(db, x.deviceId), 24) : ''}
              </span>
              <span className="muted small">since {fmtDT(x.openedAt)}</span>
              <b>{m(summarize(x).expected)}</b>
            </div>
          ))}
          {!openElsewhere.length && <div className="muted">No shift is open in any shop.</div>}
          <div className="muted small" style={{ marginTop: 10 }}>
            Choose one shop at the top to open, close or move cash.
          </div>
        </div>
      ) : !cur && !till ? (
        <div className="card card-pad" style={{ maxWidth: 620 }}>
          <h4>
            {openHere.length > 1 ? `${openHere.length} tills are open at ${storeName(db, storeId)}` : 'Open shift'}
          </h4>
          {openHere.map((x) => (
            <div key={x.id} className="list-item" {...rowButton(() => setPickId(x.id))}>
              <span className="grow">{clip(tillName(db, x.deviceId) || 'Till', 24)}</span>
              <span className="muted small">since {fmtDT(x.openedAt)}</span>
              <b>{m(summarize(x).expected)}</b>
            </div>
          ))}
          <div className="muted small" style={{ marginTop: 10 }}>
            {openHere.length
              ? 'Choose a till to see its drawer, move cash or close its shift.'
              : `No shift is open at ${storeName(db, storeId)}. A shift is opened on the till itself — each till has its own cash drawer.`}
          </div>
        </div>
      ) : !cur ? (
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
      ) : (
        <div className="card card-pad" style={{ maxWidth: 620 }}>
          <div className="row" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
            <h4 className="grow" style={{ margin: 0 }}>
              Current shift{cur.deviceId && openHere.length > 0 ? ' · ' + clip(tillName(db, cur.deviceId), 24) : ''}
            </h4>
            {!till && openHere.length > 1 && (
              <button className="btn" onClick={() => setPickId(null)}>
                All tills
              </button>
            )}
            <button className="btn" onClick={() => startMove('in')}>
              Pay in
            </button>
            <button className="btn" onClick={() => startMove('out')}>
              Pay out
            </button>
            <button className="btn primary" onClick={() => setClosing({ actual: '', counts: {} })}>
              CLOSE SHIFT
            </button>
          </div>
          <ShiftReport key={cur.id} db={db} cloud={cloud} sh={cur} blind={blind} />
          {cur.moves.length > 0 && (
            <>
              <h4 style={{ marginTop: 18 }}>Cash movements</h4>
              {cur.moves.map((x) => (
                <div key={x.id} className="row small" style={{ padding: '6px 0' }}>
                  <span>{fmtTime(x.at)}</span>
                  <span className="grow">
                    {x.kind === 'in' ? 'Pay in' : 'Pay out'}
                    {x.note ? ' · ' + x.note : ''}
                  </span>
                  <b>
                    {x.kind === 'out' ? '-' : ''}
                    {m(x.amount)}
                  </b>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      <h2 style={{ marginTop: 24, fontSize: 17 }}>Shift history</h2>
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
      {mv &&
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
        })()}
      {closing &&
        (() => {
          const exp = summarize(cur).expected
          const fromCount = countTotal(closing.counts)
          const actual = closing.actual === '' ? fromCount : Number(closing.actual) || 0
          return (
            <Modal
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
                      ...new Set(
                        parked.map((t) => clip(db.employees.find((e) => e.id === t.employeeId)?.name || '?', 20)),
                      ),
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
                              {parked.length === 1 ? '' : 's'} still open ({owners.join(', ')}). They are not paid and
                              not in this shift's cash.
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
                    <label key={d}>
                      <span>RM{d >= 1 ? d : d.toFixed(2)}</span>
                      <input
                        className="input"
                        type="number"
                        inputMode="numeric"
                        min="0"
                        step="1"
                        aria-label={'Number of RM' + d}
                        value={closing.counts[d] ?? ''}
                        onChange={(e) => {
                          const v =
                            e.target.value === '' ? '' : String(Math.max(0, Math.floor(Number(e.target.value) || 0)))
                          setClosing({ ...closing, actual: '', counts: { ...closing.counts, [d]: v } })
                        }}
                      />
                      <b className="tnum small">
                        {Number(closing.counts[d]) || 0 ? m(d * Number(closing.counts[d])) : ''}
                      </b>
                    </label>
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
              {!blind && (
                <div className="muted">
                  Difference:{' '}
                  <b
                    style={{
                      color:
                        actual - exp < -0.009 ? 'var(--danger)' : actual - exp > 0.009 ? 'var(--warn)' : 'var(--ok)',
                    }}
                  >
                    {signed(m, r2(actual - exp))}
                  </b>{' '}
                  {actual - exp > 0.009 ? '(over)' : actual - exp < -0.009 ? '(short)' : ''}
                </div>
              )}
            </Modal>
          )
        })()}
      {view && (
        <Modal title="Shift report" onClose={() => setView(null)}>
          <ShiftReport key={view.id} db={db} cloud={cloud} sh={view} blind={blind} />
        </Modal>
      )}
    </>
  )
}
