// Receipts (Back Office and till): reprint, refund, exchange.
import { useState, useMemo } from 'react'
import { Search, Download, Undo2, Repeat, MessageCircle, Printer, Minus, Plus } from 'lucide-react'
import { notify } from '../core/alerts'
import { loadCfg, nextDeviceNo } from '../core/cloud'
import { money, downloadFile, toCsv, fmtDT, r2, openExternal, waLink, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { toast, Modal, askConfirm, rowButton } from '../core/ui'
import { printReceiptDirect } from '../devices/printer'
import { refundNeedsShift, recordRefund } from '../money/money'
import { severalOpen, manyTills } from '../core/shifts'
import { isCashPay } from '../money/payKinds'
import { useRange, filterReceipts } from '../reports/reportkit'
import { returnCredit, planRefund, pointsForRefund, refundableLeft } from './refunds'
import { buildReceipt, takeReceiptNo } from './ticket'
import { ReceiptView } from './TicketLog'
import { storeName, ALL } from '../core/shops'
import { can } from '../core/perms'
import { byId } from '../core/lookup'
import { receiptText } from './PayScreens'
import { finder } from '../core/search'

export function Receipts({ db, setDb, user, posMode, onExchange, training }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const { storeId } = useStore()
  const canRefund = can(db, user, posMode ? 'pos.refunds' : 'bo.reports') && can(db, user, 'pos.refunds')
  const seeAll = !posMode || can(db, user, 'pos.viewAllReceipts')
  const range = useRange('today')
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(null)
  const [refunding, setRefunding] = useState(null)
  const [mode, setMode] = useState('refund') // refund | exchange
  const [waTo, setWaTo] = useState(null)
  const [split, setSplit] = useState(null) // cashier's changes to where the refund goes
  const list = useMemo(() => {
    const find = finder(q)
    return filterReceipts(db, range, storeId)
      .filter((r) => seeAll || r.employeeId === user.id)
      .filter((r) => !q.trim() || find(r.no, ...r.lines.map((l) => l.name)))
      .sort((a, b) => b.date - a.date)
  }, [db, range, storeId, q, seeAll, user.id])
  const selR = db.receipts.find((r) => r.id === sel)

  const exportCsv = () =>
    downloadFile(
      `receipts-${range.label}.csv`,
      toCsv([
        [
          'Receipt',
          'Date',
          'Type',
          'Employee',
          'Customer',
          'Gross',
          'Discounts',
          'Tax',
          'Rounding',
          'Total',
          'Payment',
        ],
        ...list.map((r) => [
          r.no,
          fmtDT(r.date),
          r.type,
          db.employees.find((e) => e.id === r.employeeId)?.name,
          db.customers.find((c) => c.id === r.customerId)?.name || '',
          r.subtotal,
          r.discountTotal,
          r2(r.taxAdded + r.taxIncluded),
          r.rounding,
          r.total,
          r.payments.map((p) => p.type).join('+'),
        ]),
      ]),
    )

  // how many of line i come back: between none and what is left of it
  const setBack = (i, n, left) => {
    setRefunding(refunding.map((x, k) => (k === i ? Math.max(0, Math.min(left, n)) : x)))
    setSplit(null)
  }
  // what a refund of these quantities would be: value of the lines, amount to give back, split per payment method
  const refundPlan = (qtys) => {
    const orig = selR
    const lines = orig.lines
      .map((l, i) => ({ ...l, idx: i, rq: Math.min(qtys[i] || 0, l.qty - (l.refundedQty || 0)) }))
      .filter((l) => l.rq > 0)
    // multi-buy lines are re-priced for what the customer keeps
    const rl = lines.map(({ idx: _i, rq, refundedQty: _r, refundedNet: _n, ...l }) => {
      const f = rq / l.qty
      const back = returnCredit(db, { ...l, refundedQty: _r, refundedNet: _n }, rq)
      return {
        ...l,
        qty: -rq,
        gross: -r2(Math.max(l.gross * f, back)),
        net: -back,
        discountTotal: -r2(Math.max(l.gross * f, back) - back),
      }
    })
    const sub = r2(rl.reduce((a, l) => a + l.gross, 0))
    const net = r2(rl.reduce((a, l) => a + l.net, 0))
    const share = orig.subtotal - orig.discountTotal ? net / (orig.subtotal - orig.discountTotal) : 0
    const taxAdded = r2(orig.taxAdded * share)
    const raw = -r2(net + taxAdded)
    // everything left on the receipt is being returned now
    const final = orig.lines.every(
      (l, i) => l.qty <= 0 || r2((l.refundedQty || 0) + (lines.find((x) => x.idx === i)?.rq || 0)) >= l.qty,
    )
    const plan = planRefund(db, orig, raw, final, s.cashRounding)
    return { lines, rl, sub, net, share, taxAdded, raw, final, ...plan }
  }
  const plan = selR && refunding && mode === 'refund' ? refundPlan(refunding) : null
  const splitNow = plan ? plan.split.map((x) => ({ ...x, amount: split?.[x.key] ?? x.amount })) : []
  const splitTotal = r2(splitNow.reduce((a, x) => a + x.amount, 0))
  const splitOk =
    !!plan &&
    splitNow.every((x) => x.amount >= 0 && x.amount <= x.left + 0.001) &&
    Math.abs(splitTotal - plan.amount) < 0.001

  const doRefund = (qtys) => {
    if (training) {
      toast('Training mode — refunds are not saved. Turn training off to give a real refund.')
      return
    }
    const orig = selR
    const p = refundPlan(qtys)
    if (!p.lines.length) return
    if (p.amount <= 0) {
      toast('Nothing left to refund on this receipt')
      return
    }
    const parts = p.split.map((x) => ({ ...x, amount: split?.[x.key] ?? x.amount })).filter((x) => x.amount > 0)
    const amount = r2(parts.reduce((a, x) => a + x.amount, 0))
    if (Math.abs(amount - p.amount) > 0.001) {
      toast('The refund split must add up to ' + m(p.amount))
      return
    }
    // cash given back comes out of an open shift's drawer
    if (parts.some((x) => isCashPay(s, x.type)) && refundNeedsShift(db, orig)) {
      toast(
        severalOpen(db, orig.storeId)
          ? `${manyTills(db, orig.storeId)} — or give the refund another way`
          : `Open a shift at ${storeName(db, orig.storeId)} first — cash given back is counted in the shift`,
      )
      return
    }
    const pts = pointsForRefund(orig, amount, p.final)
    const rec = buildReceipt({
      no: loadCfg()?.orgId ? nextDeviceNo('receipt') : s.nextReceiptNo,
      date: rightNow(),
      lines: p.rl,
      calc: {
        subtotal: p.sub,
        discountTotal: r2(p.sub - p.net),
        taxIncluded: r2(orig.taxIncluded * p.share),
        taxAdded: p.taxAdded,
        taxBreak: (orig.taxBreak || []).map((t) => ({ ...t, amount: r2(t.amount * p.share) })),
        total: -p.raw,
      },
      // rounding = cap to what was paid + cash rounding, so the total is exactly what goes back
      rounding: r2(p.raw - amount),
      customerId: orig.customerId,
      employeeId: user.id,
      type: 'refund',
      refundOf: orig.id,
      storeId: orig.storeId,
      payments: parts.map((x) => ({
        type: x.type,
        amount: -x.amount,
        tendered: -x.amount,
        ...(x.voucherId ? { voucherId: x.voucherId, voucherCode: x.voucherCode } : {}),
      })),
      extra: {
        refundOfNo: orig.no,
        ...(pts.back ? { pointsReversed: pts.back } : {}),
        ...(pts.restore ? { pointsRestored: pts.restore } : {}),
      },
    })
    setDb((d) => {
      recordRefund(d, { orig, rec, p, parts, pts, amount, user, number: loadCfg()?.orgId ? null : takeReceiptNo })
      return d
    })
    setRefunding(null)
    setSplit(null)
    setSel(rec.id)
    toast(`Refunded ${m(amount)}`)
    notify(db, 'refunds', `↩️ Refund ${m(amount)} at ${storeName(db, orig.storeId)} by ${user.name} (#${orig.no})`)
  }

  return (
    <>
      <div className="toolbar">
        {range.ui}
        <div className="row" style={{ position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 10, color: 'var(--muted)' }} />
          <input
            className="input"
            aria-label="Search receipts"
            style={{ paddingLeft: 32 }}
            placeholder="Receipt # or item"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div style={{ flex: 1 }} />
        <button className="btn" onClick={exportCsv}>
          <Download size={16} />
          Export
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date</th>
              {storeId === ALL && <th className="hide-sm">Shop</th>}
              <th className="hide-sm">Employee</th>
              <th className="hide-sm">Customer</th>
              <th>Type</th>
              <th className="num">Total</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, 300).map((r) => (
              <tr key={r.id} className="click" {...rowButton(() => setSel(r.id))}>
                <td className="nowrap">#{r.no}</td>
                <td className="nowrap">{fmtDT(r.date)}</td>
                {storeId === ALL && (
                  <td className="hide-sm">
                    <div className="cell-clip">{storeName(db, r.storeId)}</div>
                  </td>
                )}
                <td className="hide-sm">
                  <div className="cell-clip" title={db.employees.find((e) => e.id === r.employeeId)?.name}>
                    {db.employees.find((e) => e.id === r.employeeId)?.name}
                  </div>
                </td>
                <td className="hide-sm">
                  <div className="cell-clip">{byId(db.customers).get(r.customerId)?.name || '—'}</div>
                </td>
                <td>
                  {r.type === 'ticket_payment' ? (
                    <span className="badge amber">Part payment</span>
                  ) : r.type === 'refund' ? (
                    <span className="badge red">Refund</span>
                  ) : r.total < 0 ? (
                    <span className="badge red">{r.lines.some((l) => l.qty > 0) ? 'Exchange' : 'Return'}</span>
                  ) : r.refunded ? (
                    <span className="badge gray">Refunded</span>
                  ) : r.refundedAmount > 0 || r.lines.some((l) => l.refundedQty > 0) ? (
                    <span className="badge amber">Part refunded</span>
                  ) : r.exchange ? (
                    <span className="badge green">Exchange</span>
                  ) : (
                    <span className="badge green">Sale</span>
                  )}
                </td>
                <td className="num">{m(r.type === 'ticket_payment' ? r.paid : r.total)}</td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td colSpan={6} className="muted">
                  No receipts in this period
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {selR && !refunding && (
        <Modal
          wide
          title={`Receipt #${selR.no}`}
          onClose={() => {
            setSel(null)
            setWaTo(null)
          }}
          footer={
            <>
              {selR.type === 'sale' &&
                !selR.refunded &&
                selR.total > 0 &&
                canRefund &&
                refundableLeft(db, selR) > 0 && (
                  <button
                    className="btn danger"
                    disabled={training}
                    onClick={() => {
                      setMode('refund')
                      setSplit(null)
                      setRefunding(selR.lines.map(() => 0)) // nothing comes back until it is chosen
                    }}
                  >
                    <Undo2 size={16} />
                    REFUND
                  </button>
                )}
              {posMode &&
                onExchange &&
                selR.type === 'sale' &&
                !selR.refunded &&
                selR.total > 0 &&
                canRefund &&
                refundableLeft(db, selR) > 0 &&
                selR.storeId === storeId && (
                  <button
                    className="btn"
                    disabled={training}
                    onClick={() => {
                      setMode('exchange')
                      setRefunding(selR.lines.map(() => 0))
                    }}
                  >
                    <Repeat size={16} />
                    EXCHANGE
                  </button>
                )}
              <div style={{ flex: 1 }} />
              <button
                className="btn"
                onClick={() => setWaTo(db.customers.find((c) => c.id === selR.customerId)?.phone || '')}
              >
                <MessageCircle size={16} />
                WhatsApp
              </button>
              <button className="btn primary" onClick={() => printReceiptDirect(selR, db)}>
                <Printer size={16} />
                PRINT
              </button>
            </>
          }
        >
          <ReceiptView db={db} receipt={selR} />
          {!canRefund && selR.type === 'sale' && (
            <div className="muted small" style={{ marginTop: 10 }}>
              Your role can't give refunds.
            </div>
          )}
          {training && canRefund && selR.type === 'sale' && (
            <div className="muted small" style={{ marginTop: 10 }}>
              Training mode is on — refunds and exchanges are switched off so nothing real changes.
            </div>
          )}
          {selR.type === 'sale' && selR.total > 0 && !selR.refunded && refundedLeftNote(db, selR, m)}
          {waTo != null && (
            <div className="row" style={{ marginTop: 12 }}>
              <input
                className="input grow"
                autoFocus
                type="tel"
                placeholder="Customer's phone number"
                value={waTo}
                onChange={(e) => setWaTo(e.target.value)}
              />
              <button
                className="btn primary"
                disabled={!waTo.replace(/\D/g, '')}
                onClick={() => {
                  openExternal(waLink(waTo, receiptText(selR, db)))
                  setWaTo(null)
                }}
              >
                <MessageCircle size={16} />
                Send
              </button>
            </div>
          )}
        </Modal>
      )}
      {selR && refunding && (
        <Modal
          title={`${mode === 'exchange' ? 'Exchange' : 'Refund'} #${selR.no}`}
          onClose={() => setRefunding(null)}
          footer={
            mode === 'exchange' ? (
              <button
                className="btn primary"
                disabled={!refunding.some((x) => x > 0)}
                onClick={() => {
                  onExchange(selR, refunding)
                  setRefunding(null)
                  setSel(null)
                }}
              >
                <Repeat size={16} />
                CONTINUE TO SALE
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={!refunding.some((x) => x > 0) || !plan?.amount || !splitOk}
                onClick={async () => {
                  const parts =
                    splitNow.length > 1
                      ? splitNow
                          .filter((x) => Number(x.amount) > 0)
                          .map((x) => `${x.type} ${m(x.amount)}`)
                          .join(' + ')
                      : `${splitNow[0]?.type || ''} ${m(plan.amount)}`
                  if (
                    await askConfirm(
                      <>
                        <b>Refund {m(plan.amount)}?</b>
                        <p>Give back: {parts}. This can't be undone.</p>
                      </>,
                      { ok: 'REFUND' },
                    )
                  )
                    doRefund(refunding)
                }}
              >
                REFUND {plan?.amount ? m(plan.amount) : ''}
              </button>
            )
          }
        >
          <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
            <span className="muted small" style={{ flex: '1 1 220px' }}>
              {mode === 'exchange'
                ? 'Choose what the customer is bringing back. Then scan the new items — the customer pays or gets back only the difference.'
                : 'Choose what is coming back. Stock is returned automatically.'}
            </span>
            <button
              className="btn sm"
              onClick={() => {
                setRefunding(selR.lines.map((l) => (l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0)))))
                setSplit(null)
              }}
            >
              Whole receipt
            </button>
            <button
              className="btn sm ghost"
              onClick={() => {
                setRefunding(selR.lines.map(() => 0))
                setSplit(null)
              }}
            >
              None
            </button>
          </div>
          {mode !== 'exchange' && (
            <div className="small" style={{ marginBottom: 6 }}>
              Up to <b>{m(refundableLeft(db, selR))}</b> can still be given back on this receipt.
            </div>
          )}
          {selR.lines.map((l, i) => {
            const left = l.qty < 0 ? 0 : r2(l.qty - (l.refundedQty || 0))
            const whole = db.items.find((it) => it.id === l.itemId)?.soldBy !== 'weight'
            return (
              <div key={i} className="split-row">
                <div style={{ flex: 1, minWidth: 0 }} className="clip-cell">
                  {l.name}
                  <div className="small muted">
                    {(() => {
                      const q = Number(refunding[i]) || 0
                      const paid = l.qty > 0 ? r2((l.net ?? l.gross) / l.qty) : l.price
                      const n = q > 0 ? q : Math.max(1, left)
                      const back = l.qty > 0 && left > 0 ? r2(returnCredit(db, l, n) / n) : paid
                      return q > 0
                        ? `${m(back)} back each (paid ${m(paid)} each)`
                        : `${m(back)} back each${back !== l.price ? ' (shelf price ' + m(l.price) + ')' : ''}`
                    })()}{' '}
                    · {left} of {l.qty} can come back
                  </div>
                </div>
                <div className="qty-ctl">
                  <button
                    aria-label={'One less back: ' + l.name}
                    disabled={!(Number(refunding[i]) > 0)}
                    onClick={() => setBack(i, r2(Number(refunding[i]) - 1), left)}
                  >
                    <Minus size={18} />
                  </button>
                  <input
                    aria-label={'Quantity to give back: ' + l.name}
                    type="number"
                    min="0"
                    max={left}
                    step={whole ? 1 : 'any'}
                    disabled={left <= 0}
                    value={refunding[i]}
                    onChange={(e) => {
                      const n = Number(e.target.value) || 0
                      setBack(i, whole ? Math.floor(n) : n, left)
                    }}
                  />
                  <button
                    aria-label={'One more back: ' + l.name}
                    disabled={!(Number(refunding[i]) < left)}
                    onClick={() => setBack(i, r2(Number(refunding[i]) + 1), left)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              </div>
            )
          })}
          {plan && plan.lines.length > 0 && (
            <div className="pay-card refund-plan" style={{ marginTop: 12 }}>
              <div className="row">
                <b className="grow">Give back</b>
                <b className="tnum">{m(plan.amount)}</b>
              </div>
              {Math.abs(plan.amount - plan.raw) >= 0.01 && (
                <div className="small muted">
                  Items are worth {m(plan.raw)};{' '}
                  {refundableLeft(db, selR) < plan.raw - 0.004
                    ? `only ${m(refundableLeft(db, selR))} is left of what the customer paid`
                    : plan.final
                      ? 'the last refund gives back exactly the rest of what was paid'
                      : 'cash is rounded to 5 sen'}
                  .
                </div>
              )}
              {splitNow.length > 1 ? (
                <>
                  <div className="small muted" style={{ margin: '8px 0 4px' }}>
                    Back to each way the customer paid (you can change the amounts):
                  </div>
                  {splitNow.map((x) => (
                    <div key={x.key} className="split-row">
                      <span style={{ flex: 1 }}>
                        {x.type}
                        {x.voucherCode ? ' ' + x.voucherCode : ''}
                        <div className="small muted">up to {m(x.left)}</div>
                      </span>
                      <input
                        className="input"
                        aria-label={'Refund to ' + x.type}
                        style={{ width: 110 }}
                        type="number"
                        step="0.01"
                        min="0"
                        max={x.left}
                        value={x.amount}
                        onChange={(e) =>
                          setSplit({
                            ...Object.fromEntries(splitNow.map((y) => [y.key, y.amount])),
                            [x.key]: Math.max(0, r2(Number(e.target.value) || 0)),
                          })
                        }
                      />
                    </div>
                  ))}
                  {!splitOk && (
                    <div className="small" style={{ color: 'var(--danger)' }}>
                      The amounts must add up to {m(plan.amount)} (now {m(splitTotal)}), each no more than its limit.
                    </div>
                  )}
                </>
              ) : (
                splitNow[0] && (
                  <div className="small muted">
                    Back to {splitNow[0].type}
                    {splitNow[0].voucherCode ? ' ' + splitNow[0].voucherCode : ''}
                  </div>
                )
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
function refundedLeftNote(db, r, m) {
  const left = refundableLeft(db, r)
  if (left >= r.total - 0.004) return null
  return (
    <div className="muted small" style={{ marginTop: 10 }}>
      Already refunded {m(r2(r.total - left))} — {m(left)} can still be given back.
    </div>
  )
}
