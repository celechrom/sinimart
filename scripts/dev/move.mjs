// Move top-level functions, components and constants from one source file to another and fix every import.
//   node scripts/dev/move.mjs src/sales/POS.jsx src/sales/LineModal.jsx LineModal[,Other…] [--dry]
// What it does:
//   - the named declarations leave <from> with the comment lines directly above them, in their order
//   - <to> (made, or added to) gets them, with the imports they need (paths worked out from the new place)
//   - a moved name that other code needs is exported; a name that stays behind and is needed by the moved code is
//     exported from <from> and imported into <to>
//   - imports that <from> no longer needs are taken out; files under src/ and tests/ that imported a moved name
//     from <from> now import it from <to> (also `const { a } = await import('…')` in tests)
// It refuses, and changes nothing, when the move would make the two files import each other, when moved code assigns
// to a variable that stays behind (or the other way round), or when a name would be declared twice.
// Afterwards run: npm run format, npx oxlint -D no-undef, npm test, npm run build.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, relative, resolve, join } from 'node:path'
import { ROOT, SRC, sourceFiles, parse, resolveImport, topLevel, uses } from './ast.mjs'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const dry = process.argv.includes('--dry')
if (args.length !== 3) {
  console.error('usage: node scripts/dev/move.mjs <from> <to> <Name>[,<Name>…] [--dry]')
  process.exit(2)
}
const from = resolve(args[0]),
  to = resolve(args[1]),
  wanted = args[2]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
const fail = (msg) => {
  console.error('NOT MOVED: ' + msg)
  process.exit(1)
}
const short = (f) => relative(ROOT, f)

// an import path from one file to another, the way the code writes them (no .js / .jsx)
const specTo = (file, target) => {
  let r = relative(dirname(file), target).replace(/\.(jsx?)$/, '')
  if (!r.startsWith('.')) r = './' + r
  return r
}
// the same import path seen from another folder (a package name or a "?raw" ending is kept)
const respec = (spec, oldFile, newFile) => {
  if (!spec.startsWith('.')) return spec
  const [path, query] = spec.split('?')
  let r = relative(dirname(newFile), resolve(dirname(oldFile), path))
  if (!r.startsWith('.')) r = './' + r
  return r + (query ? '?' + query : '')
}
const importsOf = (ast) =>
  ast.body
    .filter((n) => n.type === 'ImportDeclaration')
    .map((node) => ({
      node,
      source: node.source.value,
      specs: node.specifiers.map((s) => ({
        local: s.local.name,
        imported:
          s.type === 'ImportDefaultSpecifier'
            ? 'default'
            : s.type === 'ImportNamespaceSpecifier'
              ? '*'
              : s.imported.name,
      })),
    }))
const importText = (specs, source) => {
  const def = specs.find((s) => s.imported === 'default'),
    ns = specs.find((s) => s.imported === '*')
  const named = specs
    .filter((s) => s.imported !== 'default' && s.imported !== '*')
    .map((s) => (s.imported === s.local ? s.local : `${s.imported} as ${s.local}`))
  const parts = [def && def.local, ns && `* as ${ns.local}`, named.length && `{ ${named.join(', ')} }`].filter(Boolean)
  return parts.length ? `import ${parts.join(', ')} from '${source}'` : `import '${source}'`
}
const apply = (code, edits) => {
  let out = code
  for (const [a, b, text] of [...edits].sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + text + out.slice(b)
  return out
}
const lineEnd = (code, end) => {
  const nl = code.indexOf('\n', end)
  return nl >= 0 && !code.slice(end, nl).trim() ? nl + 1 : end
}
// add named imports to a file's text: into its existing import from the same file when there is one, else a new line after the last import
// target: the file imported from (null for a package); spec: how to write it when a new line is needed
function addImports(file, code, wantedSpecs, target, spec = specTo(file, target)) {
  if (!wantedSpecs.length) return code
  const ast = parse(file, code),
    imps = importsOf(ast)
  const have = imps.find(
    (i) =>
      (target ? resolveImport(file, i.source) === target : i.source === spec) &&
      !i.specs.some((s) => s.imported === '*'),
  )
  if (have) {
    const add = wantedSpecs.filter((w) => !have.specs.some((s) => s.local === w.local))
    if (!add.length) return code
    return apply(code, [[have.node.start, have.node.end, importText([...have.specs, ...add], have.source)]])
  }
  const line = importText(wantedSpecs, spec) + '\n'
  const last = imps[imps.length - 1]
  if (last) {
    const at = lineEnd(code, last.node.end)
    return code.slice(0, at) + line + code.slice(at)
  }
  // no imports yet: after the comment lines at the top
  const first = ast.body[0]
  const at = first ? topLevel(code, ast)[0].start : code.length
  return code.slice(0, at) + line + (first ? '\n' : '') + code.slice(at)
}

const code = readFileSync(from, 'utf8'),
  ast = parse(from, code),
  tl = topLevel(code, ast),
  imps = importsOf(ast)
const importOf = new Map()
for (const i of imps) for (const s of i.specs) importOf.set(s.local, { ...s, source: i.source })
const declOf = new Map()
for (const e of tl) if (e.kind === 'decl') for (const n of e.names) declOf.set(n, e)
for (const w of wanted) if (!declOf.has(w)) fail(`${w} is not declared at the top level of ${short(from)}`)
const picked = tl.filter((e) => e.kind === 'decl' && e.names.some((n) => wanted.includes(n)))
if (picked.some((e) => e.isDefault)) fail('a default export cannot be moved by this script')
const moved = new Set(picked.flatMap((e) => e.names))
const known = new Set([...importOf.keys(), ...declOf.keys()])
const useOf = new Map(
  tl.map((e) => [e, e.kind === 'import' ? { reads: new Set(), writes: new Set() } : uses(e.node, known)]),
)
const union = (list, k) => new Set(list.flatMap((e) => [...useOf.get(e)[k]]))
const rest = tl.filter((e) => e.kind !== 'import' && !picked.includes(e))
const movedReads = union(picked, 'reads'),
  movedWrites = union(picked, 'writes'),
  restReads = union(rest, 'reads'),
  restWrites = union(rest, 'writes')
const movedAll = new Set([...movedReads, ...movedWrites]),
  restAll = new Set([...restReads, ...restWrites])

const stayLocals = [...movedAll].filter((n) => declOf.has(n) && !moved.has(n)) // stay in <from>, needed by the moved code
const backNames = [...restAll].filter((n) => moved.has(n)) // moved, still needed in <from>
for (const n of movedWrites)
  if (declOf.has(n) && !moved.has(n)) fail(`the moved code assigns to ${n}, which stays in ${short(from)}`)
for (const n of restWrites) if (moved.has(n)) fail(`${short(from)} assigns to ${n}, which would move`)
if (stayLocals.length && backNames.length)
  fail(
    `the two files would import each other: the moved code needs ${stayLocals.join(', ')} from ${short(from)}, and ${short(from)} still needs ${backNames.join(', ')}. Move ${stayLocals.join(', ')} too, or somewhere else first.`,
  )

// other files that import a moved name from <from>
const others = [...sourceFiles(SRC), ...sourceFiles(join(ROOT, 'tests'))].filter((f) => f !== from)
const outside = new Set() // moved names some other file imports
const changes = new Map() // file → new text
for (const f of others) {
  let text = readFileSync(f, 'utf8')
  const before = text
  const fast = parse(f, text)
  const edits = [],
    add = []
  for (const i of importsOf(fast)) {
    if (resolveImport(f, i.source) !== from) continue
    const take = i.specs.filter((s) => moved.has(s.imported))
    if (!take.length) continue
    if (i.specs.some((s) => s.imported === '*'))
      fail(`${short(f)} imports everything from ${short(from)} (import * as …): fix it by hand first`)
    take.forEach((s) => outside.add(s.imported))
    const keep = i.specs.filter((s) => !moved.has(s.imported))
    edits.push(
      keep.length
        ? [i.node.start, i.node.end, importText(keep, i.source)]
        : [topLevelStart(text, i.node.start), lineEnd(text, i.node.end), ''],
    )
    if (f !== to) add.push(...take)
  }
  text = apply(text, edits)
  if (add.length) text = addImports(f, text, add, to)
  // tests: const { a, b } = await import('../../src/x.js')
  text = text.replace(/const \{([^}]*)\} = await import\((['"])([^'"]+)\2\)/g, (all, names, q, spec) => {
    if (resolve(dirname(f), spec) !== from) return all
    const list = names
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const go = list.filter((n) => moved.has(n.split(':')[0].trim()))
    if (!go.length) return all
    go.forEach((n) => outside.add(n.split(':')[0].trim()))
    const stay = list.filter((n) => !go.includes(n))
    const there = `const { ${go.join(', ')} } = await import(${q}${relative(dirname(f), to).replace(/^(?!\.)/, './')}${q})`
    return stay.length ? `const { ${stay.join(', ')} } = await import(${q}${spec}${q})\n${there}` : there
  })
  if (text !== before) changes.set(f, text)
}
function topLevelStart(text, at) {
  return text.lastIndexOf('\n', at - 1) + 1
}

// what <to> gets
const exportIt = new Set([...backNames, ...outside])
const pieces = picked.map((e) => {
  let t = code.slice(e.start, e.end)
  if (!e.exported && e.names.some((n) => exportIt.has(n))) {
    const at = e.node.start - e.start
    t = t.slice(0, at) + 'export ' + t.slice(at)
  }
  return t
})
const toExists = changes.has(to) || existsSync(to)
let toText = changes.get(to) ?? (existsSync(to) ? readFileSync(to, 'utf8') : '')
if (toExists) {
  const tAst = parse(to, toText)
  const tNames = new Set(topLevel(toText, tAst).flatMap((e) => e.names))
  for (const n of moved) if (tNames.has(n)) fail(`${n} is already declared in ${short(to)}`)
  // names the moved code needs that <to> already declares or imports under another meaning
  const tImp = new Map()
  for (const i of importsOf(tAst))
    for (const s of i.specs) tImp.set(s.local, { ...s, file: resolveImport(to, i.source) || i.source })
  for (const n of movedAll) {
    const src = importOf.get(n)
    if (src && resolveImport(from, src.source) === to) continue // imported from <to>: it is <to>'s own name
    if (src && tNames.has(n))
      fail(`${short(to)} declares its own ${n}; the moved code means the one from ${src.source}`)
    if (src && tImp.has(n)) {
      const a = tImp.get(n),
        file = resolveImport(from, src.source) || src.source
      if (a.file !== file || a.imported !== src.imported) fail(`${n} means something else in ${short(to)}`)
    }
    if (declOf.has(n) && !moved.has(n) && (tNames.has(n) || tImp.has(n)))
      fail(`${short(to)} already has a ${n}; the moved code means the one in ${short(from)}`)
  }
}
const need = new Map() // the file or package imported from → { target, spec, specs }
for (const n of movedAll) {
  const src = importOf.get(n)
  if (!src) continue
  const target = resolveImport(from, src.source)
  if (target === to) continue // it lives there already
  const key = target || src.source
  const e = need.get(key) || { target, spec: respec(src.source, from, to), specs: [] }
  e.specs.push({ local: src.local, imported: src.imported })
  need.set(key, e)
}
if (stayLocals.length)
  need.set(from, { target: from, spec: specTo(to, from), specs: stayLocals.map((n) => ({ local: n, imported: n })) })
if (!toExists) {
  const lines = [...need.values()].map((e) => importText(e.specs, e.spec))
  toText = (lines.length ? lines.join('\n') + '\n\n' : '') + pieces.join('\n')
} else {
  toText = toText.replace(/\s*$/, '\n') + '\n' + pieces.join('\n')
  for (const e of need.values()) toText = addImports(to, toText, e.specs, e.target, e.spec)
}
changes.set(to, toText)

// what is left of <from>
const edits = picked.map((e) => [e.start, e.end, ''])
for (const n of stayLocals) {
  const e = declOf.get(n)
  if (!e.exported && !e.isDefault) edits.push([e.node.start, e.node.start, 'export '])
}
for (const i of imps) {
  const keep = i.specs.filter((s) => restAll.has(s.local) || !movedAll.has(s.local)) // only drop what the moved code was the last user of
  if (keep.length === i.specs.length) continue
  edits.push(
    keep.length
      ? [i.node.start, i.node.end, importText(keep, i.source)]
      : [topLevelStart(code, i.node.start), lineEnd(code, i.node.end), ''],
  )
}
let fromText = apply(code, edits)
if (backNames.length)
  fromText = addImports(
    from,
    fromText,
    backNames.map((n) => ({ local: n, imported: n })),
    to,
  )
changes.set(from, fromText)
const leftOver = parse(from, fromText).body.filter((n) => n.type !== 'ImportDeclaration').length

console.log(`${[...moved].join(', ')}: ${short(from)} → ${short(to)}${toExists ? ' (added to)' : ' (new)'}`)
if (stayLocals.length) console.log(`  ${short(to)} imports from ${short(from)}: ${stayLocals.join(', ')}`)
if (backNames.length) console.log(`  ${short(from)} imports from ${short(to)}: ${backNames.join(', ')}`)
for (const f of changes.keys()) if (f !== from && f !== to) console.log('  imports fixed in', short(f))
if (!leftOver) console.log(`  ${short(from)} has nothing left but imports: delete it`)
if (dry) process.exit(0)
for (const [f, text] of changes) {
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, text)
}
