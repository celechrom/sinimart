// Shift report: "Why is the cash off?" answered from the shift's own records.
import { useState } from 'react'
import { summarizeShift } from '../money/shiftSummary'
import { r2, fmtDT } from '../core/format'
import { isCashPay } from '../money/payKinds'
import { aiCall, aiReady } from './ai'
import { toast } from '../core/ui'
import { Sparkles } from 'lucide-react'
import { AiText } from './aiParts'
import { storeName } from '../core/shops'

// Shift: why is the cash off?
export function ShiftCashAi({ db, cloud, sh }) {
  const [text, setText] = useState(null),
    [busy, setBusy] = useState(false)
  if (!sh?.closedAt) return null
  const x = summarizeShift(db, sh)
  const diff = r2(sh.actualCash - x.expected)
  if (Math.abs(diff) < 0.01) return null
  const run = async () => {
    setBusy(true)
    const emp = (id) => db.employees.find((e) => e.id === id)?.name || id
    const rec = db.receipts.filter((r) => r.shiftId === sh.id)
    const data = {
      shop: storeName(db, sh.storeId),
      opened: fmtDT(sh.openedAt),
      closed: fmtDT(sh.closedAt),
      openedBy: emp(sh.openedBy),
      closedBy: emp(sh.closedBy),
      startingCash: sh.startCash,
      expectedCash: x.expected,
      countedCash: sh.actualCash,
      difference: diff,
      cashCounts: sh.counts,
      summary: {
        net: x.net,
        receipts: x.count,
        byPayment: x.byPay,
        cashSales: x.cashSales,
        cashRefunds: x.cashRefunds,
        payIn: x.payIn,
        payOut: x.payOut,
      },
      payInOut: (sh.moves || []).map((m) => ({
        at: fmtDT(m.at),
        type: m.kind === 'in' ? 'pay in' : 'pay out',
        amount: m.amount,
        note: m.note,
        by: emp(m.by),
      })),
      refunds: rec
        .filter((r) => r.type === 'refund')
        .map((r) => ({ no: r.no, at: fmtDT(r.date), total: r.total, pay: r.payments, by: emp(r.employeeId) })),
      changeGiven: rec.filter((r) => r.change > 0).length,
      bigCashSales: rec
        .filter((r) => r.type === 'sale' && r.payments.some((p) => isCashPay(db.settings, p.type) && p.amount >= 100))
        .map((r) => ({ no: r.no, total: r.total, paid: r.payments, change: r.change })),
      events: (db.auditLog || [])
        .filter((a) => a.storeId === sh.storeId && a.at >= sh.openedAt && a.at <= sh.closedAt)
        .map((a) => ({ at: fmtDT(a.at), type: a.type, by: emp(a.employeeId), detail: a.detail, amount: a.amount })),
    }
    try {
      const r = await aiCall(cloud, 'explain', {
        title: `A cash drawer shift closed ${diff > 0 ? 'OVER' : 'SHORT'} by RM ${Math.abs(diff).toFixed(2)}. List what in this shift could explain it (e.g. change given wrongly, a refund paid in cash, a pay-out not recorded, a sale paid by QR but marked cash, a counting mistake) and what to check. Do not accuse anyone.`,
        data,
        lang: db.settings.ai?.lang,
      })
      setText(r.text)
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn" disabled={busy || !aiReady(cloud)} onClick={run}>
        <Sparkles size={16} />
        {busy ? 'Looking…' : 'Why is the cash off?'}
      </button>
      {text && (
        <div className="card card-pad" style={{ marginTop: 8 }}>
          <AiText text={text} />
        </div>
      )}
    </div>
  )
}
