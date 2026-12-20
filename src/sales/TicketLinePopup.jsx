// The selling screen: the pop-up of a ticket line (quantity, price, discount, comment, remove).
import { LineModal } from './LineModal'

// (part of POS)
export function TicketLinePopup({
  modal,
  ticket,
  db,
  user,
  setModal,
  audit,
  m,
  discName,
  updateLine,
  blockVoid,
  removeLine,
}) {
  return (
    modal?.type === 'line' &&
    (() => {
      const l = ticket.lines.find((x) => x.key === modal.key)
      return (
        l && (
          <LineModal
            line={l}
            db={db}
            user={user}
            onClose={() => setModal(null)}
            onSave={(p) => {
              if (Math.abs(p.qty) < Math.abs(l.qty))
                audit('void_qty', `${l.name}: ${l.qty} → ${p.qty}`, (Math.abs(l.qty) - Math.abs(p.qty)) * l.price)
              if (p.price !== l.price)
                audit('price_override', `${l.name}: ${m(l.price)} → ${m(p.price)}`, (l.price - p.price) * p.qty)
              const ev = []
              if (p.qty !== l.qty) ev.push({ type: 'qty', key: l.key, name: l.name, from: l.qty, to: p.qty })
              if (p.price !== l.price) ev.push({ type: 'price', key: l.key, name: l.name, from: l.price, to: p.price })
              for (const id of p.discountIds)
                if (
                  !(l.discountIds || []).includes(id) ||
                  (p.discountVals?.[id] ?? null) !== (l.discountVals?.[id] ?? null)
                )
                  ev.push({
                    type: 'line_discount',
                    key: l.key,
                    name: l.name,
                    discount: discName(
                      db.discounts.find((d) => d.id === id),
                      p.discountVals,
                    ),
                    on: true,
                  })
              for (const id of l.discountIds || [])
                if (!p.discountIds.includes(id))
                  ev.push({
                    type: 'line_discount',
                    key: l.key,
                    name: l.name,
                    discount: discName(
                      db.discounts.find((d) => d.id === id),
                      l.discountVals,
                    ),
                    on: false,
                  })
              if ((p.comment || '') !== (l.comment || ''))
                ev.push({ type: 'comment', key: l.key, name: l.name, text: p.comment })
              updateLine(
                l.key,
                {
                  ...p,
                  noPromo: p.price !== l.price ? true : l.noPromo,
                  manualPrice: p.price !== l.price ? true : l.manualPrice,
                },
                ev,
              )
              setModal(null)
            }}
            onRemove={() => {
              if (!blockVoid(l)) removeLine(l.key)
              setModal(null)
            }}
          />
        )
      )
    })()
  )
}
