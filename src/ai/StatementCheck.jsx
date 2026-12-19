// Inventory → Statement check (AI): a supplier's statement compared with the deliveries accepted.
import { normText } from '../stock/ocr/parse'
import { r2, money } from '../core/format'
import { useState } from 'react'
import { aiCall, aiReady } from './ai'
import { NotReady, PhotoPick, Err, copy } from './aiParts'
import { Sparkles, Copy, CheckCircle2 } from 'lucide-react'

// Supplier statement check
const refKey = (s) =>
  String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')

const sameSup = (a, b) => {
  const x = normText(a),
    y = normText(b)
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x))
}

const recTotal = (r) =>
  r.invoiceTotal != null && r.invoiceTotal !== ''
    ? Number(r.invoiceTotal)
    : r2((r.rows || []).filter((x) => x.include !== false).reduce((a, x) => a + (Number(x.amount) || 0), 0))

export function compareStatement(db, supplier, st) {
  const ours = db.receivings.filter((r) => r.status === 'accepted' && r.invoiceNo && sameSup(r.supplier, supplier))
  const seen = new Set(),
    out = []
  for (const l of st.lines || []) {
    if (l.type && l.type !== 'invoice' && l.type !== 'debit_note') {
      out.push({ ...l, status: 'info' })
      continue
    }
    const k = refKey(l.ref)
    const rec = ours.find((r) => {
      const o = refKey(r.invoiceNo)
      return o && (o === k || (k.length >= 6 && (o.includes(k) || k.includes(o))))
    })
    if (!rec) {
      out.push({ ...l, status: 'missing' })
      continue
    }
    seen.add(rec.id)
    const t = recTotal(rec)
    out.push({ ...l, status: Math.abs(t - l.amount) <= 0.05 ? 'ok' : 'diff', ours: t })
  }
  const dates = (st.lines || [])
    .map((l) => l.date)
    .filter(Boolean)
    .sort()
  const lo = dates[0] || '0000',
    hi = dates.at(-1) || '9999'
  const notOnStatement = ours.filter(
    (r) =>
      !seen.has(r.id) &&
      (!r.invoiceDate || (String(r.invoiceDate).slice(0, 10) >= lo && String(r.invoiceDate).slice(0, 10) <= hi)),
  )
  return { lines: out, notOnStatement }
}

export function StatementCheck({ db, cloud }) {
  const [sup, setSup] = useState(''),
    [shots, setShots] = useState([]),
    [busy, setBusy] = useState(false),
    [res, setRes] = useState(null),
    [err, setErr] = useState('')
  const m = (n) => money(n, db.settings)
  const run = async () => {
    setBusy(true)
    setErr('')
    setRes(null)
    try {
      const r = await aiCall(cloud, 'statement', {
        images: shots.map((s) => ({ data: s.data, mediaType: s.mediaType })),
      })
      const supplier = sup || r.supplier || ''
      setRes({ supplier, st: r, ...compareStatement(db, supplier, r) })
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  const count = (s) => (res?.lines || []).filter((l) => l.status === s).length
  const message = () => {
    const L = [`Hi, we checked your statement against the invoices we received.`]
    const miss = res.lines.filter((l) => l.status === 'missing'),
      diff = res.lines.filter((l) => l.status === 'diff')
    if (miss.length) {
      L.push('', 'On your statement but we have no record of receiving:')
      for (const l of miss) L.push(`• ${l.ref}${l.date ? ' (' + l.date + ')' : ''} — ${m(l.amount)}`)
    }
    if (diff.length) {
      L.push('', 'Different amount:')
      for (const l of diff) L.push(`• ${l.ref} — your statement ${m(l.amount)}, our invoice ${m(l.ours)}`)
    }
    L.push('', 'Please check and send us a corrected statement / the missing invoice copies. Thank you.')
    return L.join('\n')
  }
  const badge = {
    ok: ['badge green', 'Matches'],
    diff: ['badge amber', 'Amount differs'],
    missing: ['badge red', 'Not received'],
    info: ['badge gray', 'Credit / payment'],
  }
  return (
    <div style={{ maxWidth: 940 }}>
      <NotReady cloud={cloud} />
      <div className="card card-pad">
        <b>Supplier statement check</b>
        <div className="muted small" style={{ margin: '4px 0 10px' }}>
          Take a photo of a supplier's monthly statement. The AI reads it and checks every invoice against what you
          actually received in Sini Mart — so you only pay for goods that arrived, at the right amount.
        </div>
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <select
            className="input"
            style={{ width: 'auto', minWidth: 200 }}
            value={sup}
            onChange={(e) => setSup(e.target.value)}
            aria-label="Supplier"
          >
            <option value="">Supplier (as printed on the statement)</option>
            {db.suppliers.map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <PhotoPick onChange={setShots} label="Photo of the statement" />
        <div style={{ marginTop: 10 }}>
          <button className="btn primary" disabled={busy || !aiReady(cloud) || !shots.length} onClick={run}>
            <Sparkles size={16} />
            {busy ? 'Checking…' : 'Read and check'}
          </button>
        </div>
      </div>
      <Err text={err} />
      {res && (
        <>
          <div className="card card-pad" style={{ marginTop: 12 }}>
            <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <b className="grow">
                {res.supplier || 'Supplier'}
                {res.st.period || res.st.statementDate ? ` · ${res.st.period || res.st.statementDate}` : ''}
              </b>
              <span className="badge green">{count('ok')} match</span>
              <span className="badge amber">{count('diff')} differ</span>
              <span className="badge red">{count('missing')} not received</span>
              {res.st.closingBalance != null && <span className="badge">Balance {m(res.st.closingBalance)}</span>}
            </div>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Document</th>
                    <th className="num">Statement</th>
                    <th className="num">We received</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {res.lines.map((l, i) => (
                    <tr key={i}>
                      <td>{l.date || '—'}</td>
                      <td>
                        {l.ref}
                        {l.type && l.type !== 'invoice' ? (
                          <span className="muted small"> · {l.type.replace('_', ' ')}</span>
                        ) : (
                          ''
                        )}
                      </td>
                      <td className="num">{m(l.amount)}</td>
                      <td className="num">{l.ours != null ? m(l.ours) : '—'}</td>
                      <td>
                        <span className={badge[l.status][0]}>{badge[l.status][1]}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {res.notOnStatement.length > 0 && (
            <div className="card card-pad" style={{ marginTop: 12 }}>
              <b>Received by you but not on this statement</b>
              <div className="small muted">These may belong to the next statement.</div>
              {res.notOnStatement.map((r) => (
                <div key={r.id} className="small">
                  {r.invoiceNo} · {r.invoiceDate || ''} · {m(recTotal(r))}
                </div>
              ))}
            </div>
          )}
          {(count('missing') > 0 || count('diff') > 0) && (
            <div className="row" style={{ marginTop: 10 }}>
              <button className="btn" onClick={() => copy(message())}>
                <Copy size={15} />
                Copy a message to the supplier
              </button>
            </div>
          )}
          {!count('missing') && !count('diff') && (
            <div className="rv-warn" style={{ background: 'var(--brand-50)' }}>
              <CheckCircle2 size={16} />
              Everything on the statement matches what you received.
            </div>
          )}
        </>
      )}
    </div>
  )
}
