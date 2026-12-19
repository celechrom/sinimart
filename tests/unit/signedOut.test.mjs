// 13 Dec 2026, 8:22 pm: "Disconnect this device" on one iPhone ended the cloud sign-in of EVERY till. Every device
// signs in with the owner's one account, and a sign-out that does not say "this device only" ends every sign-in of
// that account. Each till kept going on the sign-in it had for up to an hour, then sent its changes as nobody, and the
// cloud refused them all night ("permission denied for table docs") while the alert said to check the internet.
// The only way back on the till was Disconnect, which throws away the changes waiting for the cloud.
// Now: a sign-out ends this device's sign-in only; a till that lost its sign-in says so, stops sending, keeps every
// waiting change, and the owner signs in again on it; the waiting changes then go up.
import './resolve.mjs'
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// the alerts module is read before there is a window (it would otherwise start its retry timer)
const { stalledText } = await import('../../src/core/alerts.js')
const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  key: (i) => [...store.keys()][i],
  get length() {
    return store.size
  },
}
globalThis.window = { addEventListener() {}, removeEventListener() {} }
const { Cloud, signOutHere } = await import('../../src/core/cloud.js')

const REFUSED = { code: '42501', message: 'permission denied for table docs' }
// a stand-in for the Supabase client: signed in or not, and what the cloud answers
function fakeClient({ session = { access_token: 't' } } = {}) {
  const calls = { upsert: 0, select: 0, signOut: [] }
  let listener = null
  const answer = () => (session ? { data: [], error: null } : { data: null, error: REFUSED })
  const query = () => {
    const q = new Proxy(
      {},
      { get: (_, k) => (k === 'then' ? (ok, no) => Promise.resolve(answer()).then(ok, no) : () => q) },
    )
    return q
  }
  return {
    calls,
    auth: {
      getSession: async () => ({ data: { session } }),
      onAuthStateChange: (cb) => {
        listener = cb
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                listener = null
              },
            },
          },
        }
      },
      signOut: async (o) => {
        calls.signOut.push(o)
        return { error: null }
      },
      // what the client does when its sign-in is ended somewhere else and it cannot renew it
      lose: () => {
        session = null
        listener?.('SIGNED_OUT', null)
      },
    },
    from: () => ({
      upsert: async () => {
        calls.upsert++
        return { error: session ? null : REFUSED }
      },
      select: () => {
        calls.select++
        return query()
      },
    }),
    channel: () => {
      const ch = { on: () => ch, subscribe: () => ch }
      return ch
    },
    removeChannel() {},
  }
}
const engines = []
const engine = (client, h = {}) => {
  const e = new Cloud(
    { orgId: 'o1' },
    {
      client,
      keep: { read: async () => [], write: async () => true },
      applyRows() {},
      setStock() {},
      onStatus() {},
      ...h,
    },
  )
  engines.push(e)
  return e
}
after(() => {
  for (const e of engines) e.stop()
})
const sale = (id) => [
  { coll: 'receipts', id, data: { id, total: 5 } },
  { coll: 'stockMoves', id: 'm' + id, data: { id: 'm' + id, qty: -1 } },
]

test('signing out ends the sign-in of this device only, never of every till', async () => {
  const c = fakeClient()
  await signOutHere(c)
  assert.deepEqual(c.calls.signOut, [{ scope: 'local' }])
  // nothing in the app signs out without saying "this device only"
  const bad = []
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) {
        walk(p)
        continue
      }
      if (!/\.(js|jsx)$/.test(f)) continue
      for (const m of readFileSync(p, 'utf8').matchAll(/auth\??\.signOut\(([^)]*)\)/g))
        if (!/scope:\s*'local'/.test(m[1])) bad.push(`${f}: ${m[0]}`)
    }
  }
  walk(fileURLToPath(new URL('../../src', import.meta.url)))
  assert.deepEqual(bad, [])
})

test('a till whose sign-in was ended keeps every waiting change, stops sending and says it is signed out', async () => {
  store.clear()
  const c = fakeClient({ session: null })
  const told = [],
    stalls = []
  const kept = []
  const eng = engine(c, {
    keep: {
      read: async () => [],
      write: async (l) => {
        kept.push(l.length)
        return true
      },
    },
    onSignedOut: (n) => told.push(n),
    onStalled: (s) => stalls.push(s),
  })
  await eng.loadOutbox()
  eng.enqueue(sale('r1'))
  clearTimeout(eng.timer)
  await eng.flush()
  assert.equal(eng.status.state, 'signed-out')
  assert.equal(eng.status.error, null, 'not shown as a data problem')
  assert.equal(eng.outbox.size, 2, 'nothing waiting is dropped')
  assert.equal(kept.at(-1), 2, 'the waiting list is still saved on the device')
  assert.deepEqual(told, [2], 'the till is told once, with how many changes wait')
  // while signed out it does not keep sending as nobody
  const sent = c.calls.upsert,
    read = c.calls.select
  await eng.flush()
  await eng.pull()
  await eng.refreshStock()
  assert.equal(c.calls.upsert, sent)
  assert.equal(c.calls.select, read)
  // a sale made meanwhile waits too
  eng.enqueue(sale('r2'))
  clearTimeout(eng.timer)
  await eng.flush()
  assert.equal(eng.outbox.size, 4)
  assert.deepEqual(told, [2])
  // the owner's alert says what happened
  eng.checkStall(Date.now() + 31 * 60000)
  assert.equal(stalls.length, 1)
  assert.equal(stalls[0].why, 'signed out of the cloud')
  eng.stop()
})

test('a sign-in ended while the till runs is noticed at once, not after the next refusal', async () => {
  const c = fakeClient()
  const told = []
  const eng = engine(c, { onSignedOut: (n) => told.push(n) })
  assert.equal(await eng.start(), true)
  assert.notEqual(eng.status.state, 'signed-out')
  c.auth.lose()
  assert.equal(eng.status.state, 'signed-out')
  assert.deepEqual(told, [0])
  eng.stop()
})

test('a till started with no sign-in says it is signed out and keeps the waiting changes it had', async () => {
  const c = fakeClient({ session: null })
  const told = []
  const eng = engine(c, {
    keep: { read: async () => sale('r9'), write: async () => true },
    onSignedOut: (n) => told.push(n),
  })
  assert.equal(await eng.start(), false)
  assert.equal(eng.status.state, 'signed-out')
  assert.equal(eng.outbox.size, 2)
  assert.deepEqual(told, [2])
  eng.stop()
})

test('after signing in again, the new sync takes over every waiting change, also ones not yet written to the device', async () => {
  const c = fakeClient()
  const stored = [{ coll: 'receipts', id: 'r1', data: { id: 'r1', v: 1 } }]
  // the list the signed-out engine still held: a newer r1, and r2 whose save had not reached the device yet
  const carry = [
    { coll: 'receipts', id: 'r1', data: { id: 'r1', v: 2 } },
    { coll: 'receipts', id: 'r2', data: { id: 'r2' } },
  ]
  const writes = []
  const eng = engine(c, {
    carry,
    keep: {
      read: async () => stored,
      write: async (l) => {
        writes.push(l.map((x) => x.id))
        return true
      },
    },
  })
  eng.enqueue([{ coll: 'receipts', id: 'r3', data: { id: 'r3' } }]) // a sale made while the list was being read
  clearTimeout(eng.timer)
  await eng.loadOutbox()
  await eng.saving
  assert.deepEqual([...eng.outbox.keys()].sort(), ['receipts/r1', 'receipts/r2', 'receipts/r3'])
  assert.equal(eng.outbox.get('receipts/r1').data.v, 2, 'the newer copy wins')
  assert.deepEqual(writes.at(-1)?.sort(), ['r1', 'r2', 'r3'], 'the whole list is written to the device straight away')
  // and it is sent
  await eng.flush()
  assert.equal(eng.outbox.size, 0)
  assert.equal(c.calls.upsert, 1)
  eng.stop()
})

test('an engine that was replaced never writes its old list over the new one', async () => {
  const writes = []
  const eng = engine(fakeClient(), {
    keep: {
      read: async () => [],
      write: async (l) => {
        writes.push(l.length)
        return true
      },
    },
  })
  await eng.loadOutbox()
  eng.stop()
  eng.enqueue(sale('late'))
  clearTimeout(eng.timer)
  await eng.saving
  assert.deepEqual(writes, [])
})

test("the owner's alert for a signed-out till says to sign in again, not to check the internet", () => {
  const t = stalledText('pos', {
    pending: 200,
    minutes: 393,
    why: 'signed out of the cloud',
    device: 'MU5',
    shop: 'Sini Mart Seri Riana',
  })
  assert.match(t, /Till MU5 at Sini Mart Seri Riana: 200 changes not saved to the cloud for 393 minutes/)
  assert.match(t, /sign in again/i)
  assert.match(t, /Disconnect/)
  assert.doesNotMatch(t, /check the internet/)
  // other causes keep the usual advice
  assert.match(
    stalledText('bo', { pending: 1, minutes: 40, why: 'no internet', device: 'UW2' }),
    /Back Office UW2: 1 change not saved .* check the internet/,
  )
})
