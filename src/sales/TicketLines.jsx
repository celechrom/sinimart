// The lines of the ticket on the selling screen. A tap opens a line; a swipe to the left shows REMOVE.
import { useEffect, useRef, useState } from 'react'
import { ShoppingCart, Tag, Trash2, Minus, Plus } from 'lucide-react'
import { money } from '../core/format'
import { rowButton } from '../core/ui'
import { addedNote } from './ticketEvents'
import { newestLine, isLine } from './cdsTicket'

// lines: the ticket's lines with their totals worked out (calcTicket).
// swipe / setSwipe: which line is slid open and how far ({ key, dx } or null); the screen keeps it, so a line
// stays open while the pay screen is up.
// onOpen(key) · onRemove(line) · onStep(line, 1 or -1): the plus and minus on a line sold by the piece
export function TicketLines({ lines, db, showAdder, swipe, setSwipe, onOpen, onRemove, onStep }) {
  const m = (n) => money(n, db.settings)
  // a finger on a line: where it went down and whether it has moved (a move is not a tap)
  const drag = useRef(null),
    dragged = useRef(false)
  // the line just added, or added to, is tinted and kept in sight; a whole ticket opened at once marks nothing
  const [mark, setMark] = useState({ lines, newest: null })
  if (mark.lines !== lines) {
    const opened = !mark.lines.length && lines.length > 1
    setMark({ lines, newest: opened ? null : newestLine(mark, lines, null) })
  }
  const now = useRef(null)
  const times = lines.find((l) => isLine(l, mark.newest))?.qty
  useEffect(() => {
    now.current?.scrollIntoView({ block: 'nearest' })
  }, [mark.newest, times])
  if (!lines.length)
    return (
      <div className="empty">
        <ShoppingCart size={40} />
        Tap items or scan a barcode to add them
      </div>
    )
  // eslint-disable-next-line react-hooks/refs -- a line being dragged follows the finger without the slide-back animation
  return lines.map((l) => {
    const steps = l.qty > 0 && Number.isInteger(l.qty) && db.items.find((i) => i.id === l.itemId)?.soldBy !== 'weight'
    const slide = {
      transform: `translateX(${swipe?.key === l.key ? swipe.dx : 0}px)`,
      transition: drag.current?.key === l.key ? 'none' : 'transform .15s',
    }
    return (
      <div key={l.key} className="tline-wrap" ref={isLine(l, mark.newest) ? now : null}>
        <button
          className="tline-del"
          tabIndex={-1}
          onClick={() => {
            setSwipe(null)
            onRemove(l)
          }}
        >
          <Trash2 size={18} />
          Remove
        </button>
        <div
          className={
            'tline' + (l.qty < 0 ? ' ret' : '') + (isLine(l, mark.newest) ? ' now' : '') + (steps ? ' steps' : '')
          }
          style={slide}
          onPointerDown={(e) => {
            // a new press: a slide before it is over (a finger gets no click at the end of a slide, a mouse does)
            dragged.current = false
            drag.current = {
              key: l.key,
              x: e.clientX,
              y: e.clientY,
              moved: false,
              base: swipe?.key === l.key ? swipe.dx : 0,
            }
          }}
          onPointerMove={(e) => {
            const d = drag.current
            if (!d || d.key !== l.key) return
            const dx = e.clientX - d.x
            if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(e.clientY - d.y)) {
              d.moved = true
              setSwipe({ key: l.key, dx: Math.min(0, Math.max(-110, d.base + dx)) })
            }
          }}
          onPointerUp={() => {
            const d = drag.current
            drag.current = null
            if (d?.moved) {
              dragged.current = true
              setSwipe((sw) => (sw && sw.key === l.key && sw.dx < -45 ? { key: l.key, dx: -100 } : null))
            }
          }}
          onPointerCancel={() => {
            drag.current = null
            setSwipe(null)
          }}
          {...rowButton(() => {
            if (dragged.current) {
              dragged.current = false
              return
            }
            if (swipe) {
              setSwipe(null)
              return
            }
            onOpen(l.key)
          })}
        >
          <div className="nm">
            {l.qty < 0 && (
              <span className="badge red" style={{ marginRight: 4 }}>
                RETURN
              </span>
            )}
            <b>{l.name}</b> <span className="x cnt">x {Math.abs(l.qty)}</span>
            <div className="x each">{m(l.price)} each</div>
            {l.levelName && <div className="x">{l.levelName} price</div>}
            {showAdder && addedNote(db, l) && <div className="added-by">Added by {addedNote(db, l)}</div>}
            {l.comment && <div className="x">{l.comment}</div>}
            {l.promoDiscount > 0 && (
              <div className="dsc">
                <Tag size={11} aria-hidden="true" /> {l.promo?.name} -{m(l.promoDiscount)}
              </div>
            )}
            {l.lineDiscount - (l.promoDiscount || 0) > 0.004 && (
              <div className="dsc">Discount -{m(l.lineDiscount - (l.promoDiscount || 0))}</div>
            )}
          </div>
          <div className="tnum">{m(l.gross)}</div>
        </div>
        {steps && (
          <div className="tqty" style={slide}>
            <button aria-label={`One less ${l.name}`} onClick={() => onStep(l, -1)}>
              <Minus size={18} />
            </button>
            <span className="tnum" aria-hidden="true">
              {l.qty}
            </span>
            <button aria-label={`One more ${l.name}`} onClick={() => onStep(l, 1)}>
              <Plus size={18} />
            </button>
          </div>
        )}
      </div>
    )
  })
}
