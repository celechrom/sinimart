// Take a part of a component's picture (one JSX element, or one {…} inside JSX) out into a component of its own, in the
// same file. The names of the component it uses become its props, passed as they are: nothing is drawn differently.
//   node scripts/dev/extract.mjs <file> <Component> --list [minChars=1500]   the big parts and what each would need
//   node scripts/dev/extract.mjs <file> <Component> <line> <NewName> [--dry] the part that starts on that line
// It refuses, and changes nothing, when the part assigns to a variable of the component, calls a hook, carries a `key`
// (it sits in a list), would need a prop called key or ref, or when NewName is taken.
// Afterwards: npm run format, npx oxlint -D no-undef, npm test, and compare the screens (scripts/dev/screens.mjs).
// To give it a file of its own: scripts/dev/move.mjs.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse, declared, uses, topLevel } from './ast.mjs'

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const dry = process.argv.includes('--dry'),
  list = process.argv.includes('--list')
const file = resolve(args[0]),
  compName = args[1]
const code = readFileSync(file, 'utf8')
const ast = parse(file, code)
const lineOf = (pos) => code.slice(0, pos).split('\n').length

// the component: a top-level function (or const = arrow) with that name
let comp = null
for (const t of topLevel(code, ast)) {
  if (!t.names.includes(compName)) continue
  const d =
    t.node.type === 'ExportNamedDeclaration' || t.node.type === 'ExportDefaultDeclaration' ? t.node.declaration : t.node
  comp = d.type === 'VariableDeclaration' ? d.declarations.find((v) => v.id.name === compName).init : d
  comp.top = t
}
if (!comp?.body) {
  console.error(`no component ${compName} in ${args[0]}`)
  process.exit(2)
}
// every name the component declares (its props, its variables and functions, anywhere inside it)
const locals = new Set()
const collect = (n) => {
  if (!n || typeof n.type !== 'string') return
  if (n.type === 'VariableDeclarator') declared(n.id).forEach((x) => locals.add(x))
  if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id) locals.add(n.id.name)
  for (const k of Object.keys(n)) {
    const v = n[k]
    if (Array.isArray(v)) v.forEach(collect)
    else if (v && typeof v.type === 'string' && k !== 'parent') collect(v)
  }
}
comp.params.forEach((p) => declared(p).forEach((x) => locals.add(x)))
collect(comp.body)

// the JSX parts inside the component (not inside a function nested in it: those are lists, handlers, …)
const parts = []
const find = (n, inFn, parent) => {
  if (!n || typeof n.type !== 'string') return
  const fnNode = /Function/.test(n.type) && n !== comp
  // (a part is a child of JSX: not the value of an attribute)
  if (!inFn && parent?.type !== 'JSXAttribute' && /^JSX(Element|Fragment|ExpressionContainer)$/.test(n.type))
    if (n.type !== 'JSXExpressionContainer' || n.expression.type !== 'JSXEmptyExpression') parts.push(n)
  for (const k of Object.keys(n)) {
    const v = n[k]
    if (Array.isArray(v)) v.forEach((c) => find(c, inFn || fnNode, n))
    else if (v && typeof v.type === 'string') find(v, inFn || fnNode, n)
  }
}
find(comp.body, false)
const check = (n) => {
  const u = uses(n.type === 'JSXExpressionContainer' ? n.expression : n, locals)
  const why = []
  if (u.writes.size) why.push('writes ' + [...u.writes].join(', '))
  const text = code.slice(n.start, n.end)
  if (/\buse[A-Z]\w*\s*\(/.test(text)) why.push('calls a hook')
  if (n.type === 'JSXElement' && n.openingElement.attributes.some((a) => a.name?.name === 'key')) why.push('has a key')
  if (u.reads.has('key') || u.reads.has('ref')) why.push('needs a prop called key or ref')
  // props in the order they first appear
  const props = [...u.reads].sort(
    (a, b) => text.search(new RegExp('\\b' + a + '\\b')) - text.search(new RegExp('\\b' + b + '\\b')),
  )
  return { props, why, text }
}
if (list) {
  const min = Number(args[2]) || 1500
  for (const n of parts) {
    const size = n.end - n.start
    if (size < min) continue
    const { props, why } = check(n)
    console.log(
      `${String(lineOf(n.start)).padStart(5)}-${String(lineOf(n.end)).padEnd(5)} ${String(size).padStart(6)} chars  ${n.type === 'JSXExpressionContainer' ? '{…}' : '<' + (n.openingElement?.name?.name || '>') + '>'}  ${props.length} props${why.length ? '  NO: ' + why.join('; ') : ''}`,
    )
  }
  console.log(`${compName}: ${comp.end - comp.start} chars`)
  process.exit(0)
}

const line = Number(args[2]),
  newName = args[3]
// the outermost part that starts on that line
const part = parts.filter((n) => lineOf(n.start) === line).sort((a, b) => b.end - b.start - (a.end - a.start))[0]
if (!part) {
  console.error(`no JSX part of ${compName} starts on line ${line}`)
  process.exit(2)
}
if (topLevel(code, ast).some((t) => t.names.includes(newName)) || locals.has(newName)) {
  console.error(`${newName} is taken`)
  process.exit(2)
}
const { props, why, text } = check(part)
if (why.length) {
  console.error(`refused: ${why.join('; ')}`)
  process.exit(1)
}
const body = part.type === 'JSXExpressionContainer' ? code.slice(part.expression.start, part.expression.end) : text
const use = `<${newName}${props.map((p) => ` ${p}={${p}}`).join('')} />`
const made = `\n// (part of ${compName})\nfunction ${newName}(${props.length ? `{ ${props.join(', ')} }` : ''}) {\n  return (\n${body}\n  )\n}\n`
const out = code.slice(0, part.start) + use + code.slice(part.end, comp.top.end) + made + code.slice(comp.top.end)
console.log(`${newName}: ${body.length} chars, props: ${props.join(', ') || '(none)'}`)
if (!dry) writeFileSync(file, out)
