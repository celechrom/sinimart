// Long lists show their first rows at once and the rest as the person scrolls near the end
// (5,000+ items would otherwise all be drawn at once, which is slow on a till).
import { createElement, useEffect, useRef, useState } from 'react'

export function useMore(list, resetKey, step = 100) {
  const [n, setN] = useState(step)
  useEffect(() => {
    // a new search or filter starts again from the first rows
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the reset is the point of this effect
    setN(step)
  }, [resetKey, step])
  const ref = useRef(null)
  const more = n < list.length
  useEffect(() => {
    const el = ref.current
    if (!el || !more || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setN((x) => x + step)
      },
      { rootMargin: '800px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [n, more, step])
  const footer = more
    ? createElement(
        'div',
        // eslint-disable-next-line react-hooks/refs -- the ref is handed to the row, not read here
        { key: 'more', ref, className: 'more-row', style: { gridColumn: '1 / -1' } },
        createElement(
          'button',
          { type: 'button', className: 'btn', onClick: () => setN((x) => x + step) },
          `Show more (${list.length - n} more)`,
        ),
      )
    : null
  return [more ? list.slice(0, n) : list, footer]
}
