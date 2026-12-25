// Back Office → Expenses and Profit & loss.
import { useState, useRef, useMemo } from 'react'
import { Camera, Images, Plus, Download, Trash2, Sparkles, AlertTriangle, RefreshCw } from 'lucide-react'
import { photoForAi, aiCall, aiReady } from '../ai/ai'
import { money, r2, uid, downloadFile, fmtDate, rightNow } from '../core/format'
import { useStore } from '../core/store'
import { toast, askConfirm, Modal, Field, rowButton } from '../core/ui'
import { monthRange, expensesIn, expenseCats, expensesCsv, profitLoss, plCsv } from './expenseSums'
import { saveExpense } from './money'
import { openShiftOf, severalOpen, manyTills } from '../core/shifts'
import { useDaily } from '../reports/Insights'
import { bigLimit, bigMoneyOk } from '../staff/ManagerPin'
import { ALL, storeName } from '../core/shops'

const monthNow = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
const dayInput = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const fromDayInput = (s) => {
  const [y, m, d] = String(s).split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1, 12).getTime()
}

export function Expenses({ db, setDb, user, cloud }) {
  const s = db.settings,
    m = (n) => money(n, s)
  const { storeId } = useStore()
  const [month, setMonth] = useState(monthNow)
  const [edit, setEdit] = useState(null)
  const [reading, setReading] = useState(false)
  const camRef = useRef()
  const galleryRef = useRef()
  const [a, b] = monthRange(month)
  const list = expensesIn(db, a, b, storeId).sort((x, y) => y.date - x.date)
  const byCat = {}
  for (const x of list) byCat[x.category || 'Other'] = r2((byCat[x.category || 'Other'] || 0) + Number(x.amount || 0))
  const total = r2(list.reduce((t, x) => t + Number(x.amount || 0), 0))
  const blank = () => ({
    id: null,
    date: Date.now(),
    storeId: storeId === ALL ? db.stores[0]?.id || null : storeId,
    category: 'Other',
    vendor: '',
    amount: '',
    tax: '',
    invoiceNo: '',
    method: 'Cash',
    note: '',
    photo: '',
  })

  const fromPhoto = async (file) => {
    if (!file) return
    setReading(true)
    try {
      const p = await photoForAi(file)
      const r = await aiCall(cloud, 'expense', { images: [p], categories: expenseCats(db) })
      setEdit({
        ...blank(),
        vendor: r.vendor || '',
        amount: r.total ?? '',
        tax: r.tax ?? '',
        invoiceNo: r.invoiceNo || '',
        category: r.category || 'Other',
        note: r.note || '',
        date: r.date ? fromDayInput(r.date) : Date.now(),
        photo: p.thumb,
        fromAi: true,
      })
    } catch (e) {
      toast(e.message)
    } finally {
      setReading(false)
    }
  }
  const save = async (f) => {
    const amt = r2(Number(f.amount))
    if (expenseErrors(f, db).any) return
    // money taken from the till drawer is a pay out in that shop's open shift, so the drawer still balances
    const drawer = f.method === 'Cash drawer'
    if (
      drawer &&
      amt > bigLimit(db) &&
      !(f.id && db.expenses?.find((x) => x.id === f.id)?.amount === amt) &&
      !(await bigMoneyOk(db, user, amt, `Taking ${money(amt, db.settings)} from the drawer`, {
        storeId: f.storeId,
        out: true,
      }))
    )
      return
    let note = ''
    setDb((d) => {
      const row = {
        ...f,
        id: f.id || uid('ex_'),
        amount: amt,
        tax: f.tax === '' ? 0 : r2(Number(f.tax)),
        by: f.by || user.id,
        at: f.at || Date.now(),
      }
      delete row.fromAi
      note = saveExpense(d, { row, drawer, user })
      if (row.category && !expenseCats(d).includes(row.category))
        d.settings.expenseCats = [...(d.settings.expenseCats || []), row.category]
      return d
    })
    setEdit(null)
    const d = new Date(f.date),
      mo = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    if (mo !== month) {
      setMonth(mo)
      toast(`Expense saved in ${mo} — showing that month${note}`)
    } else toast('Expense saved' + note)
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <div
        className="card card-pad"
        style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', background: 'var(--brand-50)' }}
      >
        <div style={{ flex: 1, minWidth: 220 }}>
          <b style={{ fontSize: 17 }}>Bills and expenses</b>
          <div className="muted small">
            Rent, electricity, wages, repairs… They go into Profit & loss and the accountant's month-end files.
          </div>
        </div>
        <input
          ref={camRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => {
            fromPhoto(e.target.files[0])
            e.target.value = ''
          }}
        />
        <input
          ref={galleryRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            fromPhoto(e.target.files[0])
            e.target.value = ''
          }}
        />
        <button
          className="btn primary"
          disabled={reading || !aiReady(cloud)}
          title={aiReady(cloud) ? '' : 'Needs cloud sign-in and the AI assistant'}
          onClick={() => camRef.current.click()}
        >
          <Camera size={18} />
          {reading ? 'Reading…' : 'PHOTO OF BILL (AI)'}
        </button>
        <button className="btn" disabled={reading || !aiReady(cloud)} onClick={() => galleryRef.current.click()}>
          <Images size={18} />
          FROM GALLERY
        </button>
        <button className="btn" onClick={() => setEdit(blank())}>
          <Plus size={18} />
          Add manually
        </button>
      </div>
      <div className="toolbar">
        <input
          aria-label="Month"
          className="input"
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        <span className="muted">{storeName(db, storeId)}</span>
        <div style={{ flex: 1 }} />
        <button
          className="btn"
          disabled={!list.length}
          onClick={() => downloadFile(`expenses-${month}.csv`, expensesCsv(db, list))}
        >
          <Download size={16} />
          CSV
        </button>
      </div>
      <div className="card kpis">
        <div className="kpi">
          <div className="l">Total {month}</div>
          <div className="v">{m(total)}</div>
        </div>
        {Object.entries(byCat)
          .sort((x, y) => y[1] - x[1])
          .slice(0, 4)
          .map(([c, v]) => (
            <div key={c} className="kpi">
              <div className="l">{c}</div>
              <div className="v">{m(v)}</div>
            </div>
          ))}
      </div>
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              {storeId === ALL && <th>Shop</th>}
              <th>Category</th>
              <th className="hide-sm">Paid to</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} className="click" {...rowButton(() => setEdit({ ...x }))}>
                <td>{fmtDate(x.date)}</td>
                {storeId === ALL && <td>{x.storeId ? storeName(db, x.storeId) : 'All shops'}</td>}
                <td>
                  {x.category}
                  {x.note ? <div className="small muted">{x.note}</div> : null}
                </td>
                <td className="hide-sm">{x.vendor}</td>
                <td className="num">{m(x.amount)}</td>
              </tr>
            ))}
            {!list.length && (
              <tr>
                <td
                  colSpan={5}
                  className="empty"
                >{`No expenses in ${month}. Press Add manually or take a photo of the bill.`}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {edit && (
        <ExpenseModal
          db={db}
          f0={edit}
          onClose={() => setEdit(null)}
          onSave={save}
          onDelete={
            edit.id
              ? async () => {
                  if (await askConfirm('Delete this expense?')) {
                    setDb((d) => {
                      d.expenses = d.expenses.filter((x) => x.id !== edit.id)
                      const sh = d.shifts.find((x) => x.id === edit.payoutShiftId && !x.closedAt)
                      if (sh) sh.moves = sh.moves.filter((m) => m.expenseId !== edit.id)
                      return d
                    })
                    setEdit(null)
                  }
                }
              : null
          }
        />
      )}
    </div>
  )
}
export function expenseErrors(f, db) {
  const amt = Number(f.amount),
    tax = f.tax === '' || f.tax == null ? 0 : Number(f.tax)
  const e = {
    amount:
      f.amount === '' || f.amount == null
        ? 'Type the amount'
        : isNaN(amt)
          ? 'Not a number'
          : amt <= 0
            ? 'The amount must be above 0'
            : amt > 1e7
              ? 'Too large'
              : Math.abs(amt * 100 - Math.round(amt * 100)) > 1e-6
                ? 'At most 2 decimals'
                : '',
    tax: isNaN(tax) || tax < 0 ? "Tax can't be negative" : tax > amt ? "Tax can't be more than the amount" : '',
    date: !f.date
      ? 'Choose the date'
      : f.date > Date.now() + 86400000 * 31
        ? 'This date is more than a month ahead — check the year'
        : f.date < new Date(2000, 0, 1).getTime()
          ? 'Before the year 2000 — check the year'
          : '',
    // cash from the till must say which shop's drawer, and that shop needs an open shift
    method:
      f.method !== 'Cash drawer'
        ? ''
        : !f.storeId
          ? 'Choose the shop whose drawer paid'
          : db && !f.payoutShiftId && !openShiftOf(db, f.storeId)
            ? severalOpen(db, f.storeId)
              ? manyTills(db, f.storeId) + ', or choose Cash'
              : `No shift is open at ${storeName(db, f.storeId)} — open one, or choose Cash`
            : '',
  }
  e.any = !!(e.amount || e.tax || e.date || e.method)
  return e
}
function ExpenseModal({ db, f0, onClose, onSave, onDelete }) {
  const [f, setF] = useState(f0)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const errs = expenseErrors(f, db)
  const ahead = !errs.date && f.date > rightNow() + 86400000
  return (
    <Modal
      title={f.id ? 'Expense' : 'New expense'}
      onEnter={() => !errs.any && onSave(f)}
      onClose={onClose}
      footer={
        <>
          {onDelete && (
            <button className="btn ghost danger" onClick={onDelete}>
              <Trash2 size={16} />
              Delete
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          {errs.any && <span className="why">{errs.amount || errs.tax || errs.date}</span>}
          <button className="btn primary" disabled={errs.any} onClick={() => onSave(f)}>
            SAVE
          </button>
        </>
      }
    >
      {f.fromAi && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <Sparkles size={16} />
          Read by AI — please check the amount and date.
        </div>
      )}
      {f.photo && (
        <img
          src={f.photo}
          alt="Bill"
          style={{ maxWidth: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 8, marginBottom: 10 }}
        />
      )}
      <div className="grid2">
        <Field label="Date" error={errs.date} hint={ahead ? 'This date is in the future' : ''}>
          <input
            className="input"
            type="date"
            value={dayInput(f.date)}
            onChange={(e) => e.target.value && setF({ ...f, date: fromDayInput(e.target.value) })}
          />
        </Field>
        <Field label="Shop">
          <select
            className="input"
            value={f.storeId || ''}
            onChange={(e) => setF({ ...f, storeId: e.target.value || null })}
          >
            <option value="">All shops (shared)</option>
            {db.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Category">
          <select className="input" value={f.category} onChange={set('category')}>
            {expenseCats(db).map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <Field label="Amount (incl. tax)" error={f.amount !== '' ? errs.amount : ''}>
          <input
            className="input"
            type="number"
            inputMode="decimal"
            step="0.01"
            value={f.amount}
            onChange={set('amount')}
          />
        </Field>
        <Field label="Paid to">
          <input className="input" value={f.vendor} onChange={set('vendor')} placeholder="TNB, landlord, …" />
        </Field>
        <Field
          label="Paid by"
          error={errs.method}
          hint={f.method === 'Cash drawer' && !errs.method ? 'Recorded as a pay out in the open shift' : ''}
        >
          <select className="input" value={f.method} onChange={set('method')}>
            {['Cash', 'Bank transfer', 'Card', 'Cash drawer', 'Other'].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="Bill / invoice no.">
          <input className="input" value={f.invoiceNo} onChange={set('invoiceNo')} />
        </Field>
        <Field label="Tax in the amount" error={errs.tax}>
          <input className="input" type="number" step="0.01" value={f.tax} onChange={set('tax')} />
        </Field>
      </div>
      <Field label="Note">
        <input className="input" value={f.note} onChange={set('note')} />
      </Field>
    </Modal>
  )
}
// one line of the profit & loss table: a figure per shop column (f gives it), money through m
const PlRow = ({ cols, m, l, f, b: bold, red }) => (
  <tr style={bold ? { fontWeight: 700 } : undefined}>
    <td>{l}</td>
    {cols.map((c) => {
      const v = f(c)
      return (
        <td key={c.id} className="num" style={red && v < 0 ? { color: 'var(--danger)' } : undefined}>
          {typeof v === 'number' ? m(v) : v}
        </td>
      )
    })}
  </tr>
)
export function ProfitLoss({ db, cloud }) {
  const s = db.settings,
    m = (n) => money(n, s)
  const [month, setMonth] = useState(monthNow)
  const [a, b] = monthRange(month)
  const { rows, fromCloud, loading, err, retry } = useDaily(db, cloud, a, b, ALL)
  const exp = expensesIn(db, a, b, ALL)
  const pl = useMemo(() => profitLoss(db, rows, exp, db.stores), [rows, db.expenses, db.stores]) // eslint-disable-line
  const [ai, setAi] = useState(null),
    [busy, setBusy] = useState(false)
  const cols = [...pl.cols, pl.total],
    name = (c) => (c.id === 'total' ? 'All shops' : storeName(db, c.id))
  const explain = async () => {
    setBusy(true)
    setAi(null)
    try {
      const r = await aiCall(cloud, 'explain', {
        title: `Profit & loss for ${month} (RM), per shop. Shared expenses are split by sales.`,
        data: cols.map((c) => ({
          shop: name(c),
          netSales: c.net,
          costOfGoods: c.cost,
          grossProfit: c.gross,
          marginPct: c.margin,
          expenses: c.exp,
          netProfit: c.profit,
          receipts: c.receipts,
        })),
        lang: s.ai?.lang,
      })
      setAi(r.text)
    } catch (e) {
      toast(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div style={{ maxWidth: 980 }}>
      <div className="toolbar">
        <input
          aria-label="Month"
          className="input"
          type="month"
          value={month}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
        />
        {fromCloud && <span className="small muted">sales from the cloud</span>}
        <div style={{ flex: 1 }} />
        <button className="btn" disabled={!rows || busy || !aiReady(cloud)} onClick={explain}>
          <Sparkles size={16} />
          {busy ? 'Thinking…' : 'Explain with AI'}
        </button>
        <button
          className="btn"
          disabled={!rows}
          onClick={() => downloadFile(`profit-and-loss-${month}.csv`, plCsv(db, pl))}
        >
          <Download size={16} />
          CSV
        </button>
      </div>
      {err && (
        <div className="rv-warn" style={{ marginBottom: 10 }}>
          <AlertTriangle size={16} />
          {err}
          <button className="btn sm" onClick={retry}>
            <RefreshCw size={14} />
            Try again
          </button>
        </div>
      )}
      {loading && <div className="muted">Loading sales from the cloud…</div>}
      {ai && (
        <div className="card card-pad ai-text">
          <b>
            <Sparkles size={15} /> AI
          </b>
          <div>{ai}</div>
        </div>
      )}
      <div className="card tbl-wrap">
        <table className="tbl">
          <thead>
            <tr>
              <th />{' '}
              {cols.map((c) => (
                <th key={c.id} className="num">
                  {name(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <PlRow cols={cols} m={m} l="Net sales" f={(c) => c.net} b />
            <PlRow cols={cols} m={m} l="Cost of goods sold" f={(c) => -c.cost} />
            <PlRow cols={cols} m={m} l="Gross profit" f={(c) => c.gross} b />
            <PlRow cols={cols} m={m} l="Gross margin" f={(c) => c.margin + '%'} />
            {pl.cats.map((k) => (
              <PlRow cols={cols} m={m} key={k} l={k} f={(c) => -(c.exp[k] || 0)} />
            ))}
            <PlRow cols={cols} m={m} l="Total expenses" f={(c) => -c.expTotal} />
            <PlRow cols={cols} m={m} l="Net profit" f={(c) => c.profit} b red />
          </tbody>
        </table>
      </div>
      <div className="muted small">
        Cost of goods uses each item's cost when it was sold. Expenses recorded for "All shops" are shared out by each
        shop's sales. Add bills in Reports → Expenses.
      </div>
    </div>
  )
}
