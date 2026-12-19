// Long lists show their first rows at once and the rest as the person scrolls near the end
// (5,000+ items would otherwise all be drawn at once, which is slow on a till).
import { createElement, useEffect, useRef, useState } from 'react'

export function useMore(list, resetKey, step = 100) {
  const [n, setN] = useState(step)
  useEffect(() => {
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
