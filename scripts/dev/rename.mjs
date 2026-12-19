// Rename or move a source file and fix every import of it (src/ and tests/), and its own imports if its folder changes.
//   node scripts/dev/rename.mjs src/money/vouchers.js src/money/voucherLedger.js
// Afterwards run: npm run format, npx oxlint -D no-undef, npm test, npm run build.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, relative, resolve, join } from 'node:path'
import { ROOT, SRC, sourceFiles, parse, resolveImport } from './ast.mjs'

const [a, b] = process.argv.slice(2)
if (!a || !b) {
  console.error('usage: node scripts/dev/rename.mjs <old path> <new path>')
  process.exit(2)
}
const from = resolve(a),
  to = resolve(b)
if (!existsSync(from)) {
  console.error('no such file: ' + a)
  process.exit(1)
}
if (existsSync(to)) {
  console.error('already there: ' + b)
  process.exit(1)
}
const spec = (file, target, keepExt) => {
  let r = relative(dirname(file), target)
  if (!keepExt) r = r.replace(/\.(jsx?)$/, '')
  return r.startsWith('.') ? r : './' + r
}
const hadExt = (s) => /\.(jsx?|mjs)$/.test(s)

let n = 0
for (const f of [...sourceFiles(SRC), ...sourceFiles(join(ROOT, 'tests'))]) {
  const code = readFileSync(f, 'utf8'),
    ast = parse(f, code)
  const here = f === from ? to : f // the file itself is read where it is and written where it goes
  const edits = []
  const fix = (node) => {
    const s = node.value
    if (typeof s !== 'string' || !s.startsWith('.')) return
    const [path, query] = s.split('?')
    const target = resolveImport(f, path)
    if (!target) return
    const goes = target === from ? to : target
    if (goes === target && here === f) return
    const next = spec(here, goes, hadExt(path)) + (query ? '?' + query : '')
    if (next !== s) edits.push([node.start, node.end, `'${next}'`])
  }
  const walk = (x) => {
    if (!x || typeof x.type !== 'string') return
    if (
      (x.type === 'ImportDeclaration' || x.type === 'ExportNamedDeclaration' || x.type === 'ExportAllDeclaration') &&
      x.source
    )
      fix(x.source)
    if (x.type === 'ImportExpression' && x.source?.type === 'Literal') fix(x.source)
    for (const k in x) {
      const v = x[k]
      if (Array.isArray(v)) v.forEach(walk)
      else if (v && typeof v.type === 'string') walk(v)
    }
  }
  walk(ast)
  if (!edits.length) continue
  let out = code
  for (const [s, e, t] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, s) + t + out.slice(e)
  writeFileSync(f, out)
  n++
  console.log('  imports fixed in', relative(ROOT, f))
}
mkdirSync(dirname(to), { recursive: true })
execFileSync('git', ['mv', from, to], { cwd: ROOT, stdio: 'inherit' })
console.log(`${relative(ROOT, from)} → ${relative(ROOT, to)} (${n} file${n === 1 ? '' : 's'} changed)`)
