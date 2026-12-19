// The barcode scanner at a till types like a very fast keyboard and ends with Enter.
import { useEffect, useRef } from 'react'

// onCode(code) for every scan made while nothing is being typed in. off: no scans are taken (the pay screen or a
// pop-up is open). The listener is put on again after every draw of the screen, so it always sees what the screen
// shows now, and it listens before anything else on the page does (capture).
export function useWedgeScanner(onCode, off) {
  const buf = useRef({ s: '', t: 0 })
  useEffect(() => {
    const onKey = (e) => {
      if (off) return
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      // when the key was pressed, not when this till got round to it: a busy moment (saving the last sale) must not cut a scan in two
      const now = e.timeStamp || Date.now()
      if (now - buf.current.t > 80) buf.current.s = ''
      buf.current.t = now
      if (e.key === 'Enter') {
        const code = buf.current.s
        buf.current.s = ''
        // the Enter that ends a scan must not also press what has the focus (the tile just tapped would be added again, a
        // ticket line would open). This listener runs first (capture), so it can stop the Enter before anything else sees it.
        if (code.length >= 3) {
          e.preventDefault()
          e.stopPropagation()
          onCode(code)
        }
      } else if (e.key.length === 1) buf.current.s += e.key
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })
}
