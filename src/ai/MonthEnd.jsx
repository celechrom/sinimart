// Reports → Month-end pack (AI): the month's numbers per shop with a write-up.
import { useState } from 'react'
import { money, downloadFile, toCsv, r2 } from '../core/format'
import { aiCall, aiReady } from './ai'
import { NotReady, Err, copy } from './aiParts'
import { Sparkles, Copy, Download } from 'lucide-react'

// Month-end pack
const lastMonth = () => {
  const d = new Date()
  d.setDate(1)
  d.setMonth(d.getMonth() - 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}

export function MonthEnd({ db, cloud }) {
  const [month, setMonth] = useState(lastMonth()),
    [lang, setLang] = useState('en'),
    [busy, setBusy] = useState(false),
    [out, setOut] = useState(null),
    [err, setErr] = useState('')
  const m = (n) => money(n, db.settings)
  const run = async () => {
    setBusy(true)
    setErr('')
    setOut(null)
    const [y, mo] = month.split('-').map(Number),
      last = new Date(y, mo, 0).getDate()
    try {
      setOut({
        ...(await aiCall(cloud, 'monthend', {
          from: `${month}-01`,
          to: `${month}-${String(last).padStart(2, '0')}`,
          lang,
        })),
        month,
      })
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const stores = out?.numbers?.stores || []
  const tot = stores.reduce(
    (a, s) => ({
      net: a.net + s.net,
      cost: a.cost + s.cost,
      discounts: a.discounts + s.discounts,
      receipts: a.receipts + s.receipts,
      refundAmount: a.refundAmount + s.refundAmount,
    }),
    { net: 0, cost: 0, discounts: 0, receipts: 0, refundAmount: 0 },
  )
  const exp = (out?.numbers?.expenses || []).reduce((a, x) => a + (x.amount || 0), 0)
  const csv = () =>
    downloadFile(
      `month-end-${out.month}.csv`,
      toCsv([
        ['Shop', 'Receipts', 'Net sales', 'Cost of goods', 'Gross profit', 'Margin %', 'Discounts', 'Refunds'],
        ...stores.map((s) => [
          s.name,
          s.receipts,
          s.net,
          s.cost,
          r2(s.net - s.cost),
          s.net ? r2(((s.net - s.cost) / s.net) * 100) : 0,
          s.discounts,
          s.refundAmount,
        ]),
        [
          'TOTAL',
          tot.receipts,
          r2(tot.net),
          r2(tot.cost),
          r2(tot.net - tot.cost),
          tot.net ? r2(((tot.net - tot.cost) / tot.net) * 100) : 0,
          r2(tot.discounts),
          r2(tot.refundAmount),
        ],
        [],
        ['Expenses', 'Shop', 'Amount'],
        ...(out.numbers.expenses || []).map((x) => [x.category, x.shop, x.amount]),
      ]),
    )
  return (
    <div style={{ maxWidth: 900 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Month-end pack</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          The month's numbers for each shop, compared with the month before, with a plain-language write-up of what
          changed and what to check before the books are closed. Download it for your accountant.
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            className="input"
            type="month"
            style={{ width: 'auto' }}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            aria-label="Month"
          />
          <select
            className="input"
            style={{ width: 'auto' }}
            value={lang}
            onChange={(e) => setLang(e.target.value)}
            aria-label="Language"
          >
            <option value="en">English</option>
            <option value="ms">Bahasa Melayu</option>
          </select>
          <button className="btn primary" disabled={busy || !aiReady(cloud) || !month} onClick={run}>
            <Sparkles size={16} />
            {busy ? 'Writing…' : 'Build the pack'}
          </button>
        </div>
        {busy && (
          <div className="muted small" style={{ marginTop: 8 }}>
            Reading the month… (about 30 seconds)
          </div>
        )}
      </div>
      <Err text={err} />
      {out && (
        <>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Shop</th>
                    <th className="num">Receipts</th>
                    <th className="num">Net sales</th>
                    <th className="num">Cost</th>
                    <th className="num">Gross profit</th>
                    <th className="num">Margin</th>
                  </tr>
                </thead>
                <tbody>
                  {stores.map((s) => (
                    <tr key={s.name}>
                      <td>{s.name}</td>
                      <td className="num">{s.receipts}</td>
                      <td className="num">{m(s.net)}</td>
                      <td className="num">{m(s.cost)}</td>
                      <td className="num">{m(s.net - s.cost)}</td>
                      <td className="num">{s.net ? r2(((s.net - s.cost) / s.net) * 100) : 0}%</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td>
                    <td className="num">{tot.receipts}</td>
                    <td className="num">{m(tot.net)}</td>
                    <td className="num">{m(tot.cost)}</td>
                    <td className="num">{m(tot.net - tot.cost)}</td>
                    <td className="num">{tot.net ? r2(((tot.net - tot.cost) / tot.net) * 100) : 0}%</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="small" style={{ marginTop: 8 }}>
              Expenses recorded: <b>{m(exp)}</b> · Profit after expenses: <b>{m(tot.net - tot.cost - exp)}</b>
            </div>
          </div>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="ai-text">{out.text}</div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button className="btn" onClick={() => copy(out.text)}>
              <Copy size={15} />
              Copy the write-up
            </button>
            <button className="btn" onClick={csv}>
              <Download size={15} />
              Download numbers (CSV)
            </button>
            <button className="btn" onClick={() => downloadFile(`month-end-${out.month}.txt`, out.text, 'text/plain')}>
              <Download size={15} />
              Download write-up
            </button>
          </div>
        </>
      )}
    </div>
  )
}
