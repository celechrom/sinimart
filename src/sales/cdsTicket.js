// What the customer screen works out from the ticket the till sends (tests: tests/unit/cdsticket.test.mjs).
const keyOf = (l) => l.key ?? l.name

// the line to point out: the one just added, or added to; if nothing was added, the one before while it is still there,
// and otherwise `none` (left out: the last line)
export function newestLine(before, lines, none) {
  const old = new Map((before?.lines || []).map((l) => [keyOf(l), Math.abs(l.qty)]))
  const added = lines.filter((l) => !old.has(keyOf(l)) || Math.abs(l.qty) > old.get(keyOf(l)))
  const pick =
    added.at(-1) || lines.find((l) => keyOf(l) === before?.newest) || (none === undefined ? lines.at(-1) : none)
  return pick ? keyOf(pick) : null
}
export const isLine = (l, key) => keyOf(l) === key

// how many things are on the ticket; something sold by weight (0.456 kg) is one thing
export const countItems = (lines) => lines.reduce((n, l) => n + (Number.isInteger(l.qty) ? Math.abs(l.qty) : 1), 0)
export const itemsText = (n) => `${n} item${n === 1 ? '' : 's'}`

// how many of the first lines must go for the rest to fit; the note that says so takes `note` of the room
export function linesToHide(heights, room, note) {
  let left = heights.reduce((a, b) => a + b, 0)
  if (left <= room) return 0
  let n = 0
  while (n < heights.length && left > room - note) left -= heights[n++]
  return n
}

// the biggest size (em) at which an amount still fits its place, so a long one is never cut off
export const fitEm = (text, max, width) => Math.min(max, Math.round((width / (text.length * 0.6)) * 100) / 100)
