// The keyboard stays inside the dialog while it is open (Tab goes round), and goes back to where it was on close.
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
export function trapTab(e, box) {
  if (e.key !== 'Tab' || !box) return
  const list = [...box.querySelectorAll(FOCUSABLE)].filter(
    (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden',
  )
  if (!list.length) {
    e.preventDefault()
    box.focus()
    return
  }
  const first = list[0],
    last = list[list.length - 1],
    at = document.activeElement
  if (e.shiftKey && (at === first || !box.contains(at))) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && (at === last || !box.contains(at))) {
    e.preventDefault()
    first.focus()
  }
}
