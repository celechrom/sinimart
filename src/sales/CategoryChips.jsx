// The category chips above the search results on the selling screen.
import { useEffect, useRef, useState } from 'react'

// The chips take at most two rows; when some do not fit, MORE shows them all (a phone has room for few).
// all / setAll: whether all are shown — the screen keeps it, so it stays as it was while something is typed.
export function CategoryChips({ cats, cat, onPick, all, setAll }) {
  const box = useRef(null)
  const [cut, setCut] = useState(false)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setCut(!all && el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  })
  return (
    <div className="cattabs-row">
      <div className={'cattabs' + (all ? ' all' : '')} ref={box} id="till-cats">
        {cats.map((c) => (
          <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => onPick(c.id)}>
            {c.name}
          </button>
        ))}
      </div>
      {(cut || all) && (
        <button className="cat-more" aria-expanded={all} aria-controls="till-cats" onClick={() => setAll(!all)}>
          {all ? 'FEWER' : 'MORE'}
        </button>
      )}
    </div>
  )
}
