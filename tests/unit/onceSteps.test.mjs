// One-time start-up steps: a step that must run once looks for its mark in the settings as SAVED, so it also runs on a
// shop that already exists (the older marks came with an empty shop's settings and never ran there).
import './resolve.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} }
const { migrate, seedDb } = await import('../../src/core/data.js')

// a shop like the real ones: every old mark saved, the manager role saved before quotations existed
function shopFromBefore(managerBo = {}) {
  const d = migrate(seedDb())
  d.settings = { ...d.settings }
  for (const k of Object.keys(d.settings)) if (k.startsWith('once')) delete d.settings[k]
  const m = d.roles.find((r) => r.id === 'r_manager')
  m.boPerms = { reports: true, items: true, employees: true, settings: false, ...managerBo }
  delete m.boPerms.documents
  Object.assign(m.boPerms, managerBo)
  return structuredClone(d)
}
const manager = (d) => d.roles.find((r) => r.id === 'r_manager')

test('managers of a shop that already exists get quotations, invoices and bills', () => {
  const saved = shopFromBefore()
  const before = manager(saved)
  const d = migrate(saved)
  assert.equal(manager(d).boPerms.documents, true)
  assert.notEqual(manager(d), before, 'a new role record, so the first save after the start carries it')
  assert.equal(manager(d).boPerms.employees, true, "the owner's other choices stay")
  assert.equal(d.settings.onceManagerDocs, true)
})

test('a manager role the owner set to NO quotations keeps no', () => {
  const d = migrate(shopFromBefore({ documents: false }))
  assert.equal(manager(d).boPerms.documents, false)
})

test('once the mark is saved, the step does not run again (the owner can turn it off afterwards)', () => {
  const first = migrate(shopFromBefore())
  manager(first).boPerms = { ...manager(first).boPerms, documents: false }
  const again = migrate(structuredClone(first))
  assert.equal(manager(again).boPerms.documents, false)
})

test('an empty shop carries no once-only mark, so the step is judged on what is saved', () => {
  assert.equal(Object.keys(seedDb().settings).filter((k) => k.startsWith('once')).length, 0)
})

test('a shop whose saved settings already carry the mark is left as it is', () => {
  const saved = shopFromBefore()
  saved.settings.onceManagerDocs = true
  assert.equal(manager(migrate(saved)).boPerms.documents, undefined)
})
