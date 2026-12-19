// A quotation, invoice or bill as it is printed.
import { money, r2, fmtDate, rightNow, fmtIso } from '../core/format'
import { docSettings, KINDS, docTotals, docTo } from './docRules'

// The document on paper (screen preview, print, PDF)
export function DocPaper({ db, doc }) {
  const s = db.settings,
    m = (n) => money(n, s),
    ds = docSettings(db),
    k = KINDS[doc.kind]
  const t = docTotals(db, doc),
    to = docTo(db, doc),
    shop = db.stores.find((x) => x.id === doc.storeId) || {}
  const balance = r2(t.total - (doc.paid || 0))
  return (
    <div className="doc-paper">
      <div className="doc-head">
        <div>
          <div className="doc-company">{ds.company}</div>
          <div className="small">
            Trade mark: <b>{ds.trade}</b>
          </div>
          {(ds.ssm || ds.sst) && (
            <div className="small">
              {[ds.ssm && `Reg. no. ${ds.ssm}`, ds.sst && `SST no. ${ds.sst}`].filter(Boolean).join(' · ')}
            </div>
          )}
          <div className="small">
            {shop.name}
            {shop.address ? (
              <>
                <br />
                {shop.address}
              </>
            ) : null}
            {shop.phone ? (
              <>
                <br />
                Tel: {shop.phone}
              </>
            ) : null}
          </div>
        </div>
        <div className="doc-title">
          <div className="doc-kind">{k.name.toUpperCase()}</div>
          <table>
            <tbody>
              <tr>
                <td>No.</td>
                <td>
                  <b>{doc.no || '(new)'}</b>
                </td>
              </tr>
              <tr>
                <td>Date</td>
                <td>{fmtDate(doc.date || doc.createdAt || rightNow())}</td>
              </tr>
              {doc.kind === 'quote' && doc.validUntil && (
                <tr>
                  <td>Valid until</td>
                  <td>{fmtIso(doc.validUntil)}</td>
                </tr>
              )}
              {doc.kind === 'invoice' && doc.dueDate && (
                <tr>
                  <td>Due date</td>
                  <td>{fmtIso(doc.dueDate)}</td>
                </tr>
              )}
              {doc.ref && (
                <tr>
                  <td>Your ref.</td>
                  <td>{doc.ref}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      <div className="doc-to">
        <div className="doc-label">{doc.kind === 'quote' ? 'Quotation for' : 'Bill to'}</div>
        <b>{to.name}</b>
        {to.company && <div>{to.company}</div>}
        {to.address && <div className="pre">{to.address}</div>}
        {to.phone && <div>Tel: {to.phone}</div>}
        {to.email && <div>{to.email}</div>}
      </div>
      <table className="doc-lines">
        <thead>
          <tr>
            <th style={{ width: 28 }}>#</th>
            <th>Item</th>
            <th className="num">Qty</th>
            <th className="num">Unit price</th>
            <th className="num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {t.lines.map((l, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>{l.name}</td>
              <td className="num">{l.qty}</td>
              <td className="num">{m(l.price)}</td>
              <td className="num">{m(l.gross)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="doc-sum">
        <tbody>
          <tr>
            <td>Subtotal</td>
            <td className="num">{m(t.subtotal)}</td>
          </tr>
          {t.discountTotal > 0 && (
            <tr>
              <td>Discount</td>
              <td className="num">-{m(t.discountTotal)}</td>
            </tr>
          )}
          {t.taxBreak.map((x) => (
            <tr key={x.id}>
              <td>
                {x.name} {x.rate}%{x.inclusive ? ' (included)' : ''}
              </td>
              <td className="num">{m(x.amount)}</td>
            </tr>
          ))}
          <tr className="doc-total">
            <td>Total</td>
            <td className="num">{m(t.total)}</td>
          </tr>
          {doc.paid > 0 && doc.kind === 'invoice' && (
            <>
              <tr>
                <td>Paid</td>
                <td className="num">-{m(doc.paid)}</td>
              </tr>
              <tr className="doc-total">
                <td>Balance due</td>
                <td className="num">{m(balance)}</td>
              </tr>
            </>
          )}
        </tbody>
      </table>
      {doc.notes && <div className="doc-notes pre">{doc.notes}</div>}
      {doc.kind !== 'quote' && (ds.bankAcc || ds.bankName) && (
        <div className="doc-notes">
          <b>Payment</b>
          <br />
          {[ds.bankName, ds.bankHolder].filter(Boolean).join(' · ')}
          {ds.bankAcc ? <> · Account {ds.bankAcc}</> : null}
          <br />
          Please quote {doc.no || 'the number above'} with your payment.
        </div>
      )}
      {doc.kind === 'quote' && (
        <div className="doc-notes">
          Prices are valid until {fmtIso(doc.validUntil) || 'the date above'}, subject to stock.
        </div>
      )}
      {doc.status === 'paid' && <div className="doc-stamp">PAID</div>}
      {doc.status === 'cancelled' && <div className="doc-stamp void">CANCELLED</div>}
      <div className="doc-foot">
        {ds.footer ? <div className="pre">{ds.footer}</div> : null}This document is computer generated; no signature is
        needed.
      </div>
    </div>
  )
}
