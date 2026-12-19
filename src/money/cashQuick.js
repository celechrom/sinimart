// Quick cash buttons on the payment screen: the exact amount, then the next whole ringgit,
// the next RM 5 and RM 10, and the banknotes (5, 10, 20, 50, 100) that cover it.
//   2.50 → 2.50, 3, 5, 10, 20, 50, 100        27.50 → 27.50, 28, 30, 50, 100
// Above RM 100 the notes are replaced by the next RM 50 and RM 100.
export function cashOptions(due) {
  const r2 = (n) => Math.round(n * 100) / 100
  const d = r2(due)
  if (!(d > 0)) return []
  const out = [d]
  const add = (v) => {
    v = r2(v)
    if (v > d + 1e-9 && !out.includes(v)) out.push(v)
  }
  const up = (n) => Math.ceil(d / n - 1e-9) * n
  add(up(1))
  add(up(5))
  add(up(10))
  if (d <= 100) for (const n of [5, 10, 20, 50, 100]) add(n)
  else {
    add(up(50))
    add(up(100))
  }
  return out.sort((a, b) => a - b)
}
