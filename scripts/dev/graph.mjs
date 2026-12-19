// What imports what in src/: loops, names that differ only by capitals, base code leaning on features,
// exports nobody imports, the biggest files and functions.
//   node scripts/dev/graph.mjs            the report
//   node scripts/dev/graph.mjs --check    exits 1 on a loop, a clash of names or a file over the size limit (run by `npm run lint`)
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { SRC, sourceFiles, parse, resolveImport, declared } from './ast.mjs'

// No source file bigger than this (bytes). The Malay dictionary is one long list and is left out.
// Set from the biggest file left after the selling screen was divided (Dec 2026: sales/POS.jsx, 71 KB), rounded
// up: nothing should grow past it. A part with a narrow edge goes in a file of its own instead.
const MAX_FILE = 75000
const SIZE_EXEMPT = new Set(['core/i18n-ms.js'])

const check = process.argv.includes('--check')
const rel = (f) => relative(SRC, f)
const files = sourceFiles()
const info = new Map()
for (const f of files) {
  const code = readFileSync(f, 'utf8')
  const ast = parse(f, code)
  const imports = [],
    exports = new Set(),
    funcs = []
  for (const n of ast.body) {
    if (n.type === 'ImportDeclaration')
      imports.push({
        src: n.source.value,
        names: n.specifiers.map((s) =>
          s.type === 'ImportSpecifier' ? s.imported.name : s.type === 'ImportDefaultSpecifier' ? 'default' : '*',
        ),
      })
    else if (n.type === 'ExportAllDeclaration') imports.push({ src: n.source.value, names: ['*'] })
    else if (n.type === 'ExportNamedDeclaration') {
      if (n.source) imports.push({ src: n.source.value, names: n.specifiers.map((s) => s.local.name) })
      const d = n.declaration
      if (d?.id) exports.add(d.id.name)
      else for (const v of d?.declarations || []) declared(v.id).forEach((x) => exports.add(x))
      for (const s of n.specifiers || []) exports.add(s.exported.name)
    } else if (n.type === 'ExportDefaultDeclaration') exports.add('default')
    const d = n.type === 'ExportNamedDeclaration' || n.type === 'ExportDefaultDeclaration' ? n.declaration : n
    if (d?.type === 'FunctionDeclaration') funcs.push([d.id?.name || 'default', d.end - d.start])
    else if (d?.type === 'VariableDeclaration')
      for (const v of d.declarations)
        if (v.init && /Function/.test(v.init.type)) funcs.push([v.id.name, v.init.end - v.init.start])
  }
  for (const m of code.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g)) imports.push({ src: m[1], names: ['*'] })
  info.set(f, { imports, exports, funcs, bytes: Buffer.byteLength(code) })
}
const edges = new Map(),
  used = new Map()
for (const [f, i] of info) {
  const out = new Set()
  for (const im of i.imports) {
    const t = resolveImport(f, im.src)
    if (!t || !info.has(t)) continue
    out.add(t)
    const u = used.get(t) || new Set()
    im.names.forEach((n) => u.add(n))
    used.set(t, u)
  }
  edges.set(f, out)
}
// loops (strongly connected groups)
let idx = 0
const st = [],
  on = new Set(),
  ix = new Map(),
  low = new Map(),
  loops = []
const visit = (v) => {
  ix.set(v, idx)
  low.set(v, idx)
  idx++
  st.push(v)
  on.add(v)
  for (const w of edges.get(v) || []) {
    if (!ix.has(w)) {
      visit(w)
      low.set(v, Math.min(low.get(v), low.get(w)))
    } else if (on.has(w)) low.set(v, Math.min(low.get(v), ix.get(w)))
  }
  if (low.get(v) === ix.get(v)) {
    const c = []
    let w
    do {
      w = st.pop()
      on.delete(w)
      c.push(w)
    } while (w !== v)
    if (c.length > 1) loops.push(c)
  }
}
for (const f of info.keys()) if (!ix.has(f)) visit(f)
// names that differ only by capitals or by .js / .jsx: a disk that ignores capitals (a Mac) opens the wrong one
const stems = new Map()
for (const f of files) {
  const k = rel(f)
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
  stems.set(k, [...(stems.get(k) || []), rel(f)])
}
const clashes = [...stems.values()].filter((v) => v.length > 1)
const tooBig = [...info]
  .filter(([f, i]) => i.bytes > MAX_FILE && !SIZE_EXEMPT.has(rel(f)))
  .map(([f, i]) => `${rel(f)} (${i.bytes} bytes, limit ${MAX_FILE})`)

if (check) {
  const bad = [
    ...loops.map((c) => 'import loop: ' + c.map(rel).join(' <-> ')),
    ...clashes.map((v) => 'names differ only by capitals or extension: ' + v.join(' / ')),
    ...tooBig.map((t) => 'file too big, divide it: ' + t),
  ]
  bad.forEach((b) => console.error(b))
  if (bad.length) process.exit(1)
  console.log(`structure ok: ${info.size} files, no import loops, no clashing names`)
} else {
  console.log(`${info.size} files, ${[...edges.values()].reduce((a, s) => a + s.size, 0)} imports`)
  console.log(`\nImport loops: ${loops.length}`)
  loops.forEach((c) => console.log('  ', c.map(rel).join(' <-> ')))
  console.log(`\nNames that differ only by capitals or extension: ${clashes.length}`)
  clashes.forEach((v) => console.log('  ', v.join('  /  ')))
  console.log('\ncore/ importing from a feature folder:')
  for (const [f, o] of edges)
    if (rel(f).startsWith('core/'))
      for (const t of o) if (!rel(t).startsWith('core/')) console.log('  ', rel(f), '→', rel(t))
  console.log('\nExports not imported anywhere in src (tests may use them):')
  for (const [f, i] of info) {
    const u = used.get(f) || new Set()
    if (u.has('*')) continue
    const un = [...i.exports].filter((e) => !u.has(e))
    if (un.length && !/-main\.jsx$/.test(f)) console.log('  ', rel(f), '→', un.join(', '))
  }
  console.log('\nBiggest files (bytes):')
  ;[...info]
    .sort((a, b) => b[1].bytes - a[1].bytes)
    .slice(0, 15)
    .forEach(([f, i]) => console.log('  ', String(i.bytes).padStart(7), rel(f)))
  console.log('\nBiggest functions (bytes):')
  ;[...info]
    .flatMap(([f, i]) => i.funcs.map(([n, b]) => [b, rel(f) + ' ' + n]))
    .sort((a, b) => b[0] - a[0])
    .slice(0, 20)
    .forEach(([b, n]) => console.log('  ', String(b).padStart(7), n))
}
