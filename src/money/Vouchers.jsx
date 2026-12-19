// Gift vouchers: sold at the POS (money goes in as a pay-in, not as a sale —
// it becomes a sale when the voucher is spent) or given away for promotions.
import { useState } from 'react'
import { Gift, Printer, Plus, Download, MessageCircle, Ban } from 'lucide-react'
import {
  money,
  r2,
  roundCash,
  uid,
  fmtDT,
  isoDay,
  toCsv,
  downloadFile,
  waLink,
  openExternal,
  fmtIso,
  rightNow,
} from '../core/format'
import { Modal, Field, toast, printNode, askConfirm, rowButton } from '../core/ui'
import { bigMoneyOk, askManagerPin } from '../staff/ManagerPin'
import { notify } from '../core/alerts'
import { logAudit } from '../core/audit'
import { cashOk } from '../core/valid'
import { newVoucherCode, voucherBalance, voucherState } from './voucherLedger'
import { printerReady, sendBytes, voucherBytes, printerCfg } from '../devices/printer'
import { isCashPay } from './payKinds'
import { sellVouchers } from './money'
import { openShiftOf } from '../core/shifts'
import { Barcode } from '../items/LabelBody'
import { storeName } from '../core/shops'
import { can, roleOf } from '../core/perms'

const expiryFrom = (db, from = Date.now()) => {
  const months = Number(db.settings.voucherMonths) || 0
  if (!months) return null
  const d = new Date(from)
  d.setMonth(d.getMonth() + months)
  return isoDay(d)
}

export async function printVoucher(db, v) {
  if (printerReady()) {
    try {
      await sendBytes(voucherBytes(db, v, printerCfg().width))
      return
    } catch (e) {
      toast('Printer: ' + (e.message || e))
    }
  }
  printNode(
    <div data-notr="">
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>
        {db.settings.storeName}
      </div>
      <div className="c" style={{ fontWeight: 700 }}>
        GIFT VOUCHER · BAUCAR HADIAH
      </div>
      <hr />
      <div className="c" style={{ fontSize: 26, fontWeight: 800 }}>
        {money(v.value, db.settings)}
      </div>
      <div className="c" style={{ margin: '8px 0' }}>
        <Barcode code={v.code} height={44} width={1.6} fontSize={12} />
      </div>
      {v.expiry && <div className="c">Valid until / Sah sehingga {fmtIso(v.expiry)}</div>}
      {v.note && <div className="c">{v.note}</div>}
      <hr />
      <div className="c">Use at any {db.settings.storeName} shop · Not exchangeable for cash</div>
      <div className="c">{fmtDT(v.issuedAt)}</div>
    </div>,
  )
}
const voucherMsg = (db, list) =>
  [
    `*${db.settings.storeName} gift voucher${list.length > 1 ? 's' : ''}*`,
    ...list.map(
      (v) => `${v.code} — ${money(v.value, db.settings)}${v.expiry ? ' (until ' + fmtIso(v.expiry) + ')' : ''}`,
    ),
    '',
    'Show this code at the counter.',
  ].join('\n')

// POS: sell vouchers
export function SellVoucher({ db, setDb, user, storeId, training, onClose }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [f, setF] = useState({
    value: '',
    count: 1,
    method: s.paymentTypes[0] || 'Cash',
    buyer: '',
    phone: '',
    note: '',
  })
  const [made, setMade] = useState(null)
  const value = r2(Number(f.value) || 0)
  // Low: the button never shows a different number from the field
  const count =
    /^\d+$/.test(String(f.count).trim()) && Number(f.count) >= 1 && Number(f.count) <= 50 ? Number(f.count) : 1
  const step = Number(s.cashRounding) >= 0.05 ? 0.05 : 0.01
  // cash for vouchers is counted in the open shift's drawer, rounded to 5 sen like any cash sale
  const shift = openShiftOf(db, storeId)
  const cash = isCashPay(s, f.method)
  const collect = cash ? roundCash(value * count, s.cashRounding) : r2(value * count)
  const blocked = cash && !shift
  // whole numbers only, values a customer can actually pay in cash
  const errs = {
    value:
      f.value === ''
        ? ''
        : !(Number(f.value) > 0)
          ? 'Enter a value above 0'
          : Number(f.value) > 5000
            ? 'At most 5,000 per voucher'
            : !cashOk(f.value, cash ? step : 0.01)
              ? cash
                ? 'Cash vouchers go in 5 sen steps (e.g. 10.55)'
                : 'At most 2 decimals'
              : '',
    count:
      !/^\d+$/.test(String(f.count).trim()) || Number(f.count) < 1
        ? 'A whole number, 1 or more'
        : Number(f.count) > 50
          ? 'At most 50 at a time'
          : '',
  }
  const why = training
    ? "Vouchers can't be sold in training mode"
    : f.value === ''
      ? 'Choose or type the value'
      : errs.value || errs.count || (blocked ? 'Open a shift first (cash)' : '')
  const sell = async () => {
    if (training) {
      toast("Vouchers can't be sold in training mode")
      return
    }
    if (blocked) {
      toast('Open a shift first — cash for vouchers is counted in the drawer')
      return
    }
    if (why) return
    if (
      !(await askConfirm(
        <>
          <b>Sell {count > 1 ? `${count} vouchers of ${m(value)}` : `a ${m(value)} voucher`}?</b>
          <p>
            Take {m(collect)} by {f.method} first. The voucher code{count > 1 ? 's are' : ' is'} printed next.
          </p>
        </>,
        { ok: 'SOLD — PRINT' },
      ))
    )
      return
    // vouchers are money — the whole batch counts against the approval limit (with earlier ones this shift)
    const by = await bigMoneyOk(db, user, r2(value * count), `Vouchers worth ${m(r2(value * count))}`, { storeId })
    if (!by) return
    let list = []
    setDb((d) => {
      list = sellVouchers(d, {
        count,
        value,
        method: f.method,
        storeId,
        user,
        approvedBy: by,
        expiry: expiryFrom(d),
        buyer: f.buyer.trim(),
        phone: f.phone.trim(),
        note: f.note.trim(),
      })
      return d
    })
    setMade(list)
    if (count > 1)
      notify(
        db,
        'approvals',
        `🎁 ${count} gift vouchers (${m(r2(value * count))}) sold at ${storeName(db, storeId)} by ${user.name}`,
      )
    // a few print straight away; a big batch is printed from the list (one tap each, or all)
    if (list.length <= 5) for (const v of list) printVoucher(db, v)
  }
  if (made)
    return (
      <Modal
        title="Voucher sold"
        onClose={onClose}
        footer={
          <button className="btn primary" onClick={onClose}>
            DONE
          </button>
        }
      >
        {made.map((v) => (
          <div key={v.id} className="row" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <Gift size={18} color="var(--brand)" />
            <b className="grow">{v.code}</b>
            <span className="tnum">{m(v.value)}</span>
            <button className="btn sm" onClick={() => printVoucher(db, v)}>
              <Printer size={14} />
              Print
            </button>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          <input
            className="input grow"
            type="tel"
            placeholder="Send the code by WhatsApp to…"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
          <button
            className="btn"
            disabled={!f.phone.replace(/\D/g, '')}
            onClick={() => openExternal(waLink(f.phone, voucherMsg(db, made)))}
          >
            <MessageCircle size={16} />
            WhatsApp
          </button>
        </div>
        {made.length > 5 && (
          <button
            className="btn block"
            style={{ marginTop: 10 }}
            onClick={() => {
              for (const v of made) printVoucher(db, v)
            }}
          >
            <Printer size={16} />
            PRINT ALL {made.length}
          </button>
        )}
        {!isCashPay(s, f.method) && (
          <div className="muted small" style={{ marginTop: 8 }}>
            Paid by {f.method} — not counted in the cash drawer.
          </div>
        )}
      </Modal>
    )
  return (
    <Modal
      title="Sell gift voucher"
      onClose={onClose}
      footer={
        <>
          {why && <span className="why">{why}</span>}
          <button className="btn primary" disabled={!!why} onClick={sell}>
            <Gift size={16} />
            SELL {count > 1 ? `${count} × ` : ''}
            {m(value)}
            {count > 1 ? ` = ${m(value * count)}` : ''}
          </button>
        </>
      }
    >
      <Field label="Voucher value" error={errs.value}>
        <div className="quick" style={{ marginBottom: 8 }}>
          {[10, 20, 30, 50, 100].map((v) => (
            <button key={v} className={value === v ? 'on' : ''} onClick={() => setF({ ...f, value: String(v) })}>
              {m(v)}
            </button>
          ))}
        </div>
        <input
          className="input"
          type="number"
          min="0.05"
          placeholder="Other amount"
          step={step}
          value={f.value}
          onChange={(e) => setF({ ...f, value: e.target.value })}
        />
      </Field>
      <div className="grid2">
        <Field label="How many" error={errs.count}>
          <input
            className="input"
            type="number"
            min="1"
            max="50"
            step="1"
            inputMode="numeric"
            value={f.count}
            onChange={(e) => setF({ ...f, count: e.target.value })}
          />
        </Field>
        <Field label="Paid by">
          <select className="input" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {s.paymentTypes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Field label="Buyer (optional)">
          <input className="input" value={f.buyer} onChange={(e) => setF({ ...f, buyer: e.target.value })} />
        </Field>
        <Field label="Note (optional)">
          <input
            className="input"
            value={f.note}
            onChange={(e) => setF({ ...f, note: e.target.value })}
            placeholder="e.g. Raya gift"
          />
        </Field>
      </div>
      {blocked && (
        <div className="rv-warn" style={{ marginBottom: 8 }}>
          No shift is open in this shop. Open a shift first so the cash is counted in the drawer — or choose another way
          to pay.
        </div>
      )}
      {cash && value > 0 && collect !== r2(value * count) && (
        <div className="small" style={{ marginBottom: 6 }}>
          Collect <b>{m(collect)}</b> in cash (rounded to 5 sen).
        </div>
      )}
      <div className="muted small">
        {expiryFrom(db) ? `Valid until ${fmtIso(expiryFrom(db))}. ` : ''}
        {cash ? 'Cash goes into the open shift as a pay-in. ' : ''}It counts as a sale only when the voucher is spent.
      </div>
    </Modal>
  )
}

// Back Office: all vouchers
export function VouchersPage({ db, setDb, user }) {
  const s = db.settings
  const m = (n) => money(n, s)
  const [tab, setTab] = useState('active')
  const [q, setQ] = useState('')
  const [issue, setIssue] = useState(null)
  const [sel, setSel] = useState(null)
  const canEdit = can(db, user, 'bo.customers')
  const rows = (db.vouchers || [])
    .map((v) => ({ v, bal: voucherBalance(db, v), st: voucherState(db, v) }))
    .filter(
      (r) =>
        (tab === 'all' || (tab === 'active' ? r.st === 'active' : r.st !== 'active')) &&
        (!q || (r.v.code + ' ' + (r.v.buyer || '') + ' ' + (r.v.note || '')).toLowerCase().includes(q.toLowerCase())),
    )
    .sort((a, b) => b.v.issuedAt - a.v.issuedAt)
  const all = (db.vouchers || []).map((v) => ({ v, bal: voucherBalance(db, v), st: voucherState(db, v) }))
  const outstanding = r2(all.filter((r) => r.st === 'active').reduce((a, r) => a + r.bal, 0))
  const monthStart = new Date(new Date(rightNow()).getFullYear(), new Date(rightNow()).getMonth(), 1).getTime()
  const soldMonth = r2(all.filter((r) => r.v.issuedAt >= monthStart && r.v.paid).reduce((a, r) => a + r.v.value, 0))
  // spent at the till, less what refunds put back on vouchers
  const usedMonth = Math.max(
    0,
    r2(-(db.voucherTx || []).filter((t) => t.at >= monthStart && t.receiptId).reduce((a, t) => a + t.amount, 0)),
  )
  const cur = sel && (db.vouchers || []).find((v) => v.id === sel)
  // free vouchers are a gift of money — checked, confirmed with the total, and only the owner approves
  const FREE_MAX = 500,
    FREE_COUNT = 100
  const issueErr = issue
    ? (() => {
        const v = Number(issue.value),
          n = String(issue.count).trim()
        return {
          value:
            issue.value === '' || !isFinite(v) || v <= 0
              ? 'Type the value'
              : v > FREE_MAX
                ? `At most ${m(FREE_MAX)} each`
                : Math.abs(v * 100 - Math.round(v * 100)) > 1e-6
                  ? 'At most 2 decimals'
                  : '',
          count:
            !/^\d+$/.test(n) || Number(n) < 1
              ? 'A whole number, 1 or more'
              : Number(n) > FREE_COUNT
                ? `At most ${FREE_COUNT} at a time`
                : '',
          expiry: !issue.expiry
            ? 'Choose until when they can be used'
            : issue.expiry < isoDay(new Date())
              ? 'This date has passed'
              : '',
        }
      })()
    : {}
  const issueWhy = issue ? Object.values(issueErr).find(Boolean) || '' : ''
  const doIssue = async () => {
    if (issueWhy) return
    const n = Number(issue.count),
      value = r2(Number(issue.value))
    if (
      !(await askConfirm(
        <>
          <b>
            Create {n} free voucher{n === 1 ? '' : 's'} of {m(value)}?
          </b>
          <p>
            {m(r2(n * value))} in total, valid until {fmtIso(issue.expiry)}. Customers can spend them like cash.
          </p>
        </>,
        { ok: 'YES, CREATE' },
      ))
    )
      return
    const by = roleOf(db, user).fixed
      ? user
      : await askManagerPin({
          db,
          title: 'Owner approval',
          why: 'Free vouchers are a gift of money — only the owner approves them.',
          need: (e) => roleOf(db, e).fixed,
        })
    if (!by) return
    const list = []
    setDb((d) => {
      for (let i = 0; i < n; i++)
        list.push({
          id: uid('gv_'),
          code: newVoucherCode({ ...d, vouchers: [...(d.vouchers || []), ...list] }),
          value,
          issuedAt: Date.now(),
          expiry: issue.expiry || null,
          storeId: null,
          soldBy: user.id,
          method: 'Free (promotion)',
          buyer: '',
          note: issue.note.trim(),
          paid: false,
        })
      d.vouchers = [...(d.vouchers || []), ...list]
      logAudit(d, {
        type: 'voucher_issued',
        storeId: null,
        employeeId: user.id,
        detail: `${n} free × ${m(value)} ${issue.note}` + (by.id !== user.id ? ` (approved by ${by.name})` : ''),
        amount: r2(n * value),
      })
      return d
    })
    setIssue(null)
    toast(`${n} voucher${n > 1 ? 's' : ''} created`)
    if (n <= 10) for (const v of list) printVoucher(db, v)
    else
      downloadFile(
        'vouchers.csv',
        toCsv([
          ['Code', 'Value', 'Valid until', 'Note'],
          ...list.map((v) => [v.code, v.value, v.expiry || '', v.note]),
        ]),
      )
  }
  return (
    <>
      <div className="card kpis">
        <div className="kpi">
          <div className="l">Not yet spent (you owe)</div>
          <div className="v">{m(outstanding)}</div>
        </div>
        <div className="kpi">
          <div className="l">Sold this month</div>
          <div className="v">{m(soldMonth)}</div>
        </div>
        <div className="kpi">
          <div className="l">Spent this month</div>
          <div className="v">{m(usedMonth)}</div>
        </div>
      </div>
      <div className="toolbar">
        {canEdit && (
          <button
            className="btn primary"
            onClick={() => setIssue({ value: '10', count: '10', expiry: expiryFrom(db) || '', note: '' })}
          >
            <Plus size={16} />
            FREE VOUCHERS
          </button>
        )}
        <div className="seg">
          {[
            ['active', 'Active'],
            ['done', 'Used / expired'],
            ['all', 'All'],
          ].map(([k, l]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {l}
            </button>
          ))}
        </div>
        <input
          className="input"
          aria-label="Search vouchers"
          placeholder="Code, buyer, note"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          onClick={() =>
            downloadFile(
              'gift-vouchers.csv',
              toCsv([
                ['Code', 'Value', 'Balance', 'Status', 'Issued', 'Shop', 'Paid by', 'Valid until', 'Buyer', 'Note'],
                ...all.map(({ v, bal, st }) => [
                  v.code,
                  v.value,
                  bal,
                  st,
                  fmtDT(v.issuedAt),
                  v.storeId ? storeName(db, v.storeId) : '',
                  v.method,
                  v.expiry || '',
                  v.buyer || '',
                  v.note || '',
                ]),
              ]),
            )
          }
        >
          <Download size={16} />
          Export
        </button>
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Code</th>
              <th className="num">Value</th>
              <th className="num">Balance</th>
              <th>Status</th>
              <th className="hide-sm">Issued / by</th>
              <th className="hide-sm">Valid until</th>
              <th className="hide-sm">Buyer / note</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 500).map(({ v, bal, st }) => (
              <tr key={v.id} className="click" {...rowButton(() => setSel(v.id))}>
                <td className="nowrap">
                  <b>{v.code}</b>
                </td>
                <td className="num">{m(v.value)}</td>
                <td className="num">{m(bal)}</td>
                <td>
                  <span className={'badge ' + (st === 'active' ? 'green' : 'gray')}>{st}</span>
                </td>
                <td className="hide-sm">
                  {fmtDT(v.issuedAt)}
                  {v.storeId ? ' · ' + storeName(db, v.storeId).replace(/^sini mart /i, '') : ''}
                  <div className="small muted cell-clip">
                    by {db.employees.find((e) => e.id === v.soldBy)?.name || '—'}
                  </div>
                </td>
                <td className="hide-sm">{v.expiry ? fmtIso(v.expiry) : '—'}</td>
                <td className="hide-sm muted">
                  {[v.buyer, v.note].filter(Boolean).join(' · ') || (v.paid ? '' : 'Free')}
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={7} className="muted">
                  No vouchers here. Sell them at the POS (menu → Sell gift voucher) or create free ones for promotions.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {issue && (
        <Modal
          title="Create free vouchers (promotion)"
          onClose={() => setIssue(null)}
          footer={
            <>
              {issueWhy && <span className="why">{issueWhy}</span>}
              <button className="btn primary" disabled={!!issueWhy} onClick={doIssue}>
                CREATE
              </button>
            </>
          }
        >
          <div className="grid2">
            <Field label="Value each" error={issue.value !== '' && issueErr.value}>
              <input
                className="input"
                type="number"
                min="1"
                max={FREE_MAX}
                step="0.01"
                aria-label="Value each"
                value={issue.value}
                onChange={(e) => setIssue({ ...issue, value: e.target.value })}
              />
            </Field>
            <Field label="How many" error={issueErr.count}>
              <input
                className="input"
                type="number"
                min="1"
                max={FREE_COUNT}
                step="1"
                aria-label="How many"
                value={issue.count}
                onChange={(e) => setIssue({ ...issue, count: e.target.value })}
              />
            </Field>
            <Field label="Valid until" error={issueErr.expiry}>
              <input
                className="input"
                type="date"
                min={isoDay(new Date(rightNow()))}
                aria-label="Valid until"
                value={issue.expiry}
                onChange={(e) => setIssue({ ...issue, expiry: e.target.value })}
              />
            </Field>
            <Field label="Note">
              <input
                className="input"
                value={issue.note}
                onChange={(e) => setIssue({ ...issue, note: e.target.value })}
                placeholder="e.g. Opening day lucky draw"
              />
            </Field>
          </div>
          <div className="muted small">
            Up to {m(FREE_MAX)} each and {FREE_COUNT} at a time. Only the owner approves free vouchers. Up to 10 are
            printed straight away; more are downloaded as a list (codes) for printing.
          </div>
        </Modal>
      )}
      {cur && (
        <Modal
          title={`Voucher ${cur.code}`}
          onClose={() => setSel(null)}
          footer={
            <>
              {canEdit && !cur.void && (
                <button
                  className="btn danger"
                  onClick={async () => {
                    if (await askConfirm(`Cancel voucher ${cur.code}? It can't be used after this.`)) {
                      setDb((d) => {
                        const v = d.vouchers.find((x) => x.id === cur.id)
                        v.void = true
                        logAudit(d, {
                          type: 'voucher_void',
                          employeeId: user.id,
                          detail: cur.code,
                          amount: voucherBalance(db, cur),
                        })
                        return d
                      })
                      setSel(null)
                    }
                  }}
                >
                  <Ban size={16} />
                  Cancel voucher
                </button>
              )}
              <div style={{ flex: 1 }} />
              <button className="btn" onClick={() => printVoucher(db, cur)}>
                <Printer size={16} />
                Print
              </button>
            </>
          }
        >
          <div className="grid2">
            <Field label="Value">
              <div>{m(cur.value)}</div>
            </Field>
            <Field label="Balance">
              <b>{m(voucherBalance(db, cur))}</b>
            </Field>
            <Field label="Status">
              <div>
                {voucherState(db, cur)}
                {cur.value > 500 && <span className="why"> · over the RM 500 limit (made before the cap)</span>}
              </div>
            </Field>
            <Field label="Valid until">
              {canEdit ? (
                <input
                  className="input"
                  type="date"
                  value={cur.expiry || ''}
                  onChange={(e) =>
                    setDb((d) => {
                      d.vouchers.find((x) => x.id === cur.id).expiry = e.target.value || null
                      return d
                    })
                  }
                />
              ) : (
                <div>{cur.expiry || '—'}</div>
              )}
            </Field>
            <Field label="Issued">
              <div>
                {fmtDT(cur.issuedAt)}
                {cur.storeId ? ' · ' + storeName(db, cur.storeId) : ''} ·{' '}
                {db.employees.find((e) => e.id === cur.soldBy)?.name}
              </div>
            </Field>
            <Field label="Paid by">
              <div>{cur.method}</div>
            </Field>
          </div>
          <h4>Used</h4>
          {(db.voucherTx || [])
            .filter((t) => t.voucherId === cur.id)
            .map((t) => (
              <div key={t.id} className="row small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
                <span className="grow">
                  {fmtDT(t.at)} · {t.receiptNo ? '#' + t.receiptNo : ''} {t.storeId ? storeName(db, t.storeId) : ''}
                </span>
                <b className="tnum">{m(t.amount)}</b>
              </div>
            ))}
          {!(db.voucherTx || []).some((t) => t.voucherId === cur.id) && <div className="muted small">Not used yet</div>}
        </Modal>
      )}
    </>
  )
}
