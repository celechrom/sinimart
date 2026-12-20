// The selling screen: the discounts on the ticket, under its lines.
import { isVariableDisc, discLabel } from './ticket'
import { Percent } from 'lucide-react'

// (part of POS)
export function TicketDiscounts({ calc, ticket, db, setModal, m, toggleTicketDiscount }) {
  return (
    calc.lines.length > 0 && (
      <div style={{ padding: '8px 0' }}>
        {ticket.discountIds.map((id) => {
          const d = db.discounts.find((x) => x.id === id)
          const vary = isVariableDisc(d)
          return (
            d && (
              <div className="tsum" key={id}>
                <span style={{ color: 'var(--brand-700)' }}>
                  <Percent size={12} /> {d.name}
                  {vary && (
                    <>
                      {' '}
                      <button
                        className="btn sm ghost"
                        title="Change the value"
                        onClick={() => setModal({ type: 'dval', d })}
                      >
                        {discLabel(d, ticket.discountVals, m)}
                      </button>
                    </>
                  )}
                </span>
                <button className="btn sm ghost" onClick={() => toggleTicketDiscount(id)}>
                  remove
                </button>
              </div>
            )
          )
        })}
        {calc.discountTotal > 0 && (
          <div className="tsum">
            <span>Discounts</span>
            <span className="tnum">-{m(calc.discountTotal)}</span>
          </div>
        )}
        {calc.taxBreak.map((t) => (
          <div className="tsum" key={t.id}>
            <span>
              {t.name}
              {t.inclusive ? ' (included)' : ''}
            </span>
            <span className="tnum">{m(t.amount)}</span>
          </div>
        ))}
      </div>
    )
  )
}
