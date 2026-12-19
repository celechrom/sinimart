// Every place where two builds of the apps differ, with the text around it. For proving that a change to the
// source (formatting, moving code between files) left the built app alone.
//   SINIMART_STAMP=1 SINIMART_COMMIT=x SINIMART_RELEASE=x npm run build && mv dist /tmp/before     (same stamp both times)
//   …change the source…  build again the same way  && mv dist /tmp/after
//   node scripts/dev/bundlediff.mjs /tmp/before /tmp/after [how many to print, default 400]
// Exits 1 when the two builds lose step with each other (a real change, not a small edit).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const [dirA, dirB, max = '400'] = process.argv.slice(2)
const K = 24 // this many characters must be the same again after a difference
let lost = false
for (const app of ['pos', 'backoffice', 'cds']) {
  const a = readFileSync(join(dirA, app + '.html'), 'utf8'),
    b = readFileSync(join(dirB, app + '.html'), 'utf8')
  const out = []
  let i = 0,
    j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++
      j++
      continue
    }
    let best = null
    search: for (let d = 1; d < 4000; d++) {
      if (a.slice(i, i + K) === b.slice(j + d, j + d + K)) {
        best = [0, d]
        break
      }
      if (a.slice(i + d, i + d + K) === b.slice(j, j + K)) {
        best = [d, 0]
        break
      }
      for (let e = 1; e < 60; e++)
        if (a.slice(i + d, i + d + K) === b.slice(j + e, j + e + K)) {
          best = [d, e]
          break search
        }
    }
    if (!best) {
      out.push(
        `LOST STEP\n   A: ${a.slice(Math.max(0, i - 60), i + 80)}\n   B: ${b.slice(Math.max(0, j - 60), j + 80)}`,
      )
      lost = true
      break
    }
    const [da, db] = best
    out.push(
      `…${a.slice(Math.max(0, i - 70), i).replace(/\n/g, ' ')}  [-${a.slice(i, i + da)}-]{+${b.slice(j, j + db)}+}  ${a.slice(i + da, i + da + 50).replace(/\n/g, ' ')}…`,
    )
    i += da
    j += db
  }
  console.log(`${app}: ${out.length} difference${out.length === 1 ? '' : 's'} (${a.length} and ${b.length} characters)`)
  out.slice(0, Number(max)).forEach((o) => console.log('  ' + o))
}
process.exit(lost ? 1 : 0)
