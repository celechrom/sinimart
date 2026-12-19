// The receipt as it is shown and printed.
import { tr, getLang } from '../core/i18n'
import { money, fmtDT } from '../core/format'
import mascot from '../assets/mascot.png'
import { clip } from '../core/valid'
import { paymentNotes } from './paymentNotes'
import { printPaper } from '../core/ui'
import { legalName, legalSsm } from '../core/shops'

export function ReceiptPaper({ receipt, db }) {
  const s = db.settings
  const t = (k) => tr(k, s.receiptLang || getLang())
  const emp = db.employees.find((e) => e.id === receipt.employeeId)
  const cust = db.customers.find((c) => c.id === receipt.customerId)
  const shop = db.stores?.find((x) => x.id === receipt.storeId)
  const m = (n) => money(n, s)
  const refund = receipt.type === 'refund'
  return (
    <div className="receipt-paper" data-notr="">
      {receipt.training && (
        <div className="c" style={{ fontWeight: 700, fontSize: 14 }}>
          *** TRAINING — NOT A RECEIPT ***
        </div>
      )}
      <div className="c">
        <img src={mascot} alt="" />
      </div>
      <div className="c" style={{ fontWeight: 700, fontSize: 15 }}>
        {legalName(s)}
      </div>
      <div className="c">SSM: {legalSsm(s)}</div>
      <div className="c" style={{ fontWeight: 700 }}>
        {s.storeName}
      </div>
      {shop && shop.name !== s.storeName && (
        <div className="c" style={{ fontWeight: 700 }}>
          {shop.name}
        </div>
      )}
      {(shop?.address || s.address) && (
        <div className="c" style={{ whiteSpace: 'pre-line' }}>
          {shop?.address || s.address}
        </div>
      )}
      {(shop?.phone || s.phone) && <div className="c">Tel: {shop?.phone || s.phone}</div>}
      {s.receiptHeader && !refund && !(receipt.total < 0) && (
        <div className="c" style={{ marginTop: 6 }}>
          {s.receiptHeader}
        </div>
      )}
      <hr />
      {refund && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('REFUND')} ***
        </div>
      )}
      {refund && receipt.refundOfNo && (
        <div className="c">
          {t('Refund of receipt')} #{receipt.refundOfNo}
        </div>
      )}
      {receipt.exchange && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('EXCHANGE')} ***
        </div>
      )}
      {receipt.type === 'ticket_payment' && (
        <div className="c" style={{ fontWeight: 700 }}>
          *** {t('PAYMENT ON TICKET')} ***
        </div>
      )}
      <div className="r">
        <span>
          {t('Receipt')} #{receipt.no}
        </span>
        <span>{fmtDT(receipt.date)}</span>
      </div>
      <div>
        {t('Cashier')}: {clip(emp?.name || '-', 24)}
      </div>
      {receipt.ticketName && (
        <div>
          {t('Ticket')}: {clip(receipt.ticketName, 24)}
        </div>
      )}
      {cust && s.receiptShowCustomer !== false && (
        <div>
          {t('Customer')}: {clip(cust.name, 24)}
          {cust.phone ? ` (${cust.phone})` : ''}
        </div>
      )}
      {receipt.priceLevel && (
        <div>
          {t('Price level')}: {receipt.priceLevel}
        </div>
      )}
      <hr />
      {receipt.lines.map((l, i) => (
        <div key={i} style={{ marginBottom: 4 }}>
          <div>
            {l.qty < 0 ? t('RETURN') + ': ' : ''}
            {l.name}
          </div>
          <div className="r">
            <span>
              &nbsp;&nbsp;{l.qty} x {Number(l.price).toFixed(2)}
            </span>
            <span>{Number(l.gross).toFixed(2)}</span>
          </div>
          {l.comment && s.receiptShowComments !== false && <div>&nbsp;&nbsp;* {l.comment}</div>}
          {l.promo && <div>&nbsp;&nbsp;{l.promo}</div>}
          {l.discountTotal > 0.004 && (
            <div className="r">
              <span>&nbsp;&nbsp;{t('Discount')}</span>
              <span>-{l.discountTotal.toFixed(2)}</span>
            </div>
          )}
        </div>
      ))}
      <hr />
      {receipt.type === 'ticket_payment' ? (
        <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>
          <span>{t('Paid')}</span>
          <span>{m(receipt.paid)}</span>
        </div>
      ) : (
        <>
          <div className="r">
            <span>{t('Subtotal')}</span>
            <span>{m(receipt.subtotal)}</span>
          </div>
          {receipt.discountTotal > 0 && (
            <div className="r">
              <span>{t('Discounts')}</span>
              <span>-{m(receipt.discountTotal)}</span>
            </div>
          )}
          {(receipt.taxBreak || []).map((x) => (
            <div className="r" key={x.id}>
              <span>
                {x.name} {x.rate}%{x.inclusive ? ' (incl.)' : ''}
              </span>
              <span>{m(x.amount)}</span>
            </div>
          ))}
          {!!receipt.rounding && (
            <div className="r">
              <span>{t('Rounding')}</span>
              <span>{m(receipt.rounding)}</span>
            </div>
          )}
          <div className="r" style={{ fontWeight: 700, fontSize: 14, marginTop: 4 }}>
            <span>{t('TOTAL')}</span>
            <span>{m(receipt.total)}</span>
          </div>
        </>
      )}
      <hr />
      {receipt.payments.map((p, i) => (
        <div className="r" key={i}>
          <span>
            {p.type}
            {p.voucherCode ? ' ' + p.voucherCode : ''}
          </span>
          <span>{m(p.tendered > p.amount && receipt.change > 0 ? p.tendered : p.amount)}</span>
        </div>
      ))}
      {paymentNotes(receipt, t, m).map(([k, v], i) => (
        <div className="r" key={'pn' + i}>
          <span>{k}</span>
          <span>{v}</span>
        </div>
      ))}
      {receipt.change > 0 && (
        <div className="r">
          <span>{t('Change')}</span>
          <span>{m(receipt.change)}</span>
        </div>
      )}
      {receipt.creditBalance != null && (
        <div className="r">
          <span>{receipt.creditBalance < 0 ? t('Prepaid balance') : t('Credit balance owed')}</span>
          <span>{m(Math.abs(receipt.creditBalance))}</span>
        </div>
      )}
      {cust && (receipt.pointsReversed > 0 || receipt.pointsRestored > 0) && (
        <>
          <hr />
          {receipt.pointsReversed > 0 && (
            <div className="r">
              <span>{t('Points taken back')}</span>
              <span>-{receipt.pointsReversed}</span>
            </div>
          )}
          {receipt.pointsRestored > 0 && (
            <div className="r">
              <span>{t('Points returned')}</span>
              <span>+{receipt.pointsRestored}</span>
            </div>
          )}
          <div className="r">
            <span>{t('Points balance')}</span>
            <span>{cust.points}</span>
          </div>
        </>
      )}
      {cust && (receipt.pointsEarned > 0 || receipt.pointsRedeemed > 0) && (
        <>
          <hr />
          {receipt.pointsRedeemed > 0 && (
            <div className="r">
              <span>{t('Points redeemed')}</span>
              <span>{receipt.pointsRedeemed}</span>
            </div>
          )}
          {receipt.pointsEarned > 0 && (
            <div className="r">
              <span>{t('Points earned')}</span>
              <span>{receipt.pointsEarned}</span>
            </div>
          )}
          <div className="r">
            <span>{t('Points balance')}</span>
            <span>{cust.points}</span>
          </div>
        </>
      )}
      {s.receiptFooter && !refund && !(receipt.total < 0) && (
        <>
          <hr />
          <div className="c">{s.receiptFooter}</div>
        </>
      )}
    </div>
  )
}

export function printReceipt(receipt, db) {
  printPaper(<ReceiptPaper receipt={receipt} db={db} />)
}
