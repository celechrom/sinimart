// Shared by the dev scripts: read a source file as a tree, and tell which names a piece of code uses.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { parseAst } from 'rolldown/parseAst'

export const ROOT = resolve(new URL('../..', import.meta.url).pathname)
export const SRC = join(ROOT, 'src')

export function sourceFiles(dir = SRC, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) sourceFiles(p, out)
    else if (/\.(jsx?|mjs)$/.test(n)) out.push(p)
  }
  return out
}
export const parse = (file, code = readFileSync(file, 'utf8')) =>
  parseAst(code, { lang: /x$/.test(file) ? 'jsx' : 'js' })

// the file an import points at (the build tool tries .js, then .jsx, then an index file)
export function resolveImport(from, spec) {
  if (!spec.startsWith('.')) return null
  const base = resolve(dirname(from), spec.replace(/\?.*$/, ''))
  for (const c of [base, base + '.js', base + '.jsx', join(base, 'index.js'), join(base, 'index.jsx')])
    if (existsSync(c) && statSync(c).isFile()) return c
  return null
}

// names a pattern declares: `a`, `{ a, b: [c] }`, `[a, ...rest]`, `a = 1`
export function declared(p, out = []) {
  if (!p) return out
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ObjectPattern')
    for (const q of p.properties) declared(q.type === 'RestElement' ? q.argument : q.value, out)
  else if (p.type === 'ArrayPattern') for (const q of p.elements) declared(q, out)
  else if (p.type === 'AssignmentPattern') declared(p.left, out)
  else if (p.type === 'RestElement') declared(p.argument, out)
  return out
}

// The names from `known` that `node` reads or writes and does not declare itself.
// Returns { reads: Set, writes: Set } (a write is an assignment or ++/--).
export function uses(node, known) {
  const reads = new Set(),
    writes = new Set()
  const has = (scopes, n) => scopes.some((s) => s.has(n))
  const hit = (n, scopes, write) => {
    if (known.has(n) && !has(scopes, n)) (write ? writes : reads).add(n)
  }
  // names declared directly in a list of statements (let/const/class/function), and `var`s anywhere below (not in nested functions)
  const blockNames = (body) => {
    const s = new Set()
    for (const st of body) {
      const d = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
      if (!d) continue
      if (d.type === 'VariableDeclaration') for (const v of d.declarations) declared(v.id).forEach((n) => s.add(n))
      else if ((d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') && d.id) s.add(d.id.name)
    }
    return s
  }
  const pattern = (p, scopes, write) => {
    // the expressions inside a pattern (defaults, computed keys); names it assigns to when `write`
    if (!p) return
    if (p.type === 'Identifier') {
      if (write) hit(p.name, scopes, true)
    } else if (p.type === 'ObjectPattern')
      for (const q of p.properties) {
        if (q.type === 'RestElement') pattern(q.argument, scopes, write)
        else {
          if (q.computed) walk(q.key, scopes)
          pattern(q.value, scopes, write)
        }
      }
    else if (p.type === 'ArrayPattern') for (const q of p.elements) pattern(q, scopes, write)
    else if (p.type === 'AssignmentPattern') {
      pattern(p.left, scopes, write)
      walk(p.right, scopes)
    } else if (p.type === 'RestElement') pattern(p.argument, scopes, write)
    else walk(p, scopes) // a.b = …, a[i] = …
  }
  const fn = (f, scopes) => {
    const own = new Set()
    if (f.type === 'FunctionExpression' && f.id) own.add(f.id.name)
    for (const p of f.params) declared(p).forEach((n) => own.add(n))
    const inner = [...scopes, own]
    for (const p of f.params) pattern(p, inner, false)
    if (f.body.type === 'BlockStatement') {
      const b = blockNames(f.body.body)
      f.body.body.forEach((st) => walk(st, [...inner, b]))
    } else walk(f.body, inner)
  }
  function walk(n, scopes) {
    if (!n || typeof n.type !== 'string') return
    switch (n.type) {
      case 'Identifier':
        hit(n.name, scopes, false)
        return
      case 'JSXIdentifier':
        return
      case 'JSXOpeningElement':
      case 'JSXClosingElement': {
        let nm = n.name
        while (nm.type === 'JSXMemberExpression') nm = nm.object
        if (nm.type === 'JSXIdentifier' && /^[A-Z_$]/.test(nm.name)) hit(nm.name, scopes, false)
        if (n.type === 'JSXOpeningElement') n.attributes.forEach((a) => walk(a, scopes))
        return
      }
      case 'JSXAttribute':
        walk(n.value, scopes)
        return
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        fn(n, scopes)
        return
      case 'ClassDeclaration':
      case 'ClassExpression': {
        const own = new Set(n.id ? [n.id.name] : [])
        walk(n.superClass, scopes)
        n.body.body.forEach((m) => walk(m, [...scopes, own]))
        return
      }
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (n.computed) walk(n.key, scopes)
        walk(n.value, scopes)
        return
      case 'BlockStatement':
      case 'StaticBlock': {
        const b = blockNames(n.body)
        n.body.forEach((st) => walk(st, [...scopes, b]))
        return
      }
      case 'Program':
        n.body.forEach((st) => walk(st, scopes))
        return
      case 'SwitchStatement': {
        walk(n.discriminant, scopes)
        const b = blockNames(n.cases.flatMap((c) => c.consequent))
        n.cases.forEach((c) => {
          walk(c.test, [...scopes, b])
          c.consequent.forEach((st) => walk(st, [...scopes, b]))
        })
        return
      }
      case 'ForStatement':
      case 'ForInStatement':
      case 'ForOfStatement': {
        const init = n.type === 'ForStatement' ? n.init : n.left
        const own = new Set(
          init?.type === 'VariableDeclaration' ? init.declarations.flatMap((v) => declared(v.id)) : [],
        )
        const inner = [...scopes, own]
        if (init?.type === 'VariableDeclaration') walk(init, inner)
        else if (n.type === 'ForStatement') walk(init, inner)
        else pattern(init, inner, true)
        if (n.type === 'ForStatement') {
          walk(n.test, inner)
          walk(n.update, inner)
        } else walk(n.right, inner)
        walk(n.body, inner)
        return
      }
      case 'CatchClause': {
        const own = new Set(declared(n.param))
        pattern(n.param, [...scopes, own], false)
        walk(n.body, [...scopes, own])
        return
      }
      case 'VariableDeclaration':
        n.declarations.forEach((v) => {
          pattern(v.id, scopes, false)
          walk(v.init, scopes)
        })
        return
      case 'AssignmentExpression':
        pattern(n.left, scopes, true)
        if (n.operator !== '=' && n.left.type === 'Identifier') hit(n.left.name, scopes, false)
        walk(n.right, scopes)
        return
      case 'UpdateExpression':
        if (n.argument.type === 'Identifier') {
          hit(n.argument.name, scopes, true)
          hit(n.argument.name, scopes, false)
        } else walk(n.argument, scopes)
        return
      case 'MemberExpression':
        walk(n.object, scopes)
        if (n.computed) walk(n.property, scopes)
        return
      case 'Property':
        if (n.computed) walk(n.key, scopes)
        walk(n.value, scopes)
        return
      case 'LabeledStatement':
        walk(n.body, scopes)
        return
      case 'BreakStatement':
      case 'ContinueStatement':
      case 'MetaProperty':
      case 'ImportDeclaration':
        return
      case 'ExportNamedDeclaration':
        if (n.declaration) walk(n.declaration, scopes)
        else if (!n.source) n.specifiers.forEach((s) => hit(s.local.name, scopes, false))
        return
      case 'ExportDefaultDeclaration':
        walk(n.declaration, scopes)
        return
      default:
        for (const k in n) {
          if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'range') continue
          const v = n[k]
          if (Array.isArray(v)) v.forEach((x) => walk(x, scopes))
          else if (v && typeof v.type === 'string') walk(v, scopes)
        }
    }
  }
  walk(node, [])
  return { reads, writes }
}

// The top level of a file: [{ node, names, start, end, kind: 'import' | 'decl' | 'other', exported, isDefault }]
// start reaches back over the comment lines directly above the statement; end takes the line break after it.
export function topLevel(code, ast) {
  return ast.body.map((node) => {
    const d =
      node.type === 'ExportNamedDeclaration' || node.type === 'ExportDefaultDeclaration' ? node.declaration : node
    let names = [],
      kind = 'other'
    if (node.type === 'ImportDeclaration') kind = 'import'
    else if (d?.type === 'VariableDeclaration') {
      names = d.declarations.flatMap((v) => declared(v.id))
      kind = 'decl'
    } else if ((d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration') && d.id) {
      names = [d.id.name]
      kind = 'decl'
    }
    let start = node.start
    // back to the beginning of its line, then up over the comment lines directly above (a blank line ends them)
    const ls = code.lastIndexOf('\n', start - 1) + 1
    if (!code.slice(ls, start).trim()) start = ls
    while (start > 0) {
      const prevStart = code.lastIndexOf('\n', start - 2) + 1
      const prev = code.slice(prevStart, start - 1).trim()
      if (prev.startsWith('//') || prev.startsWith('/*') || prev.startsWith('*')) start = prevStart
      else break
    }
    let end = node.end
    const nl = code.indexOf('\n', end)
    if (nl >= 0 && !code.slice(end, nl).trim()) end = nl + 1
    return {
      node,
      names,
      start,
      end,
      kind,
      exported: node.type === 'ExportNamedDeclaration',
      isDefault: node.type === 'ExportDefaultDeclaration',
    }
  })
}
