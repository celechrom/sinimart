// Slow or broken connections: time limits, one bad record, changes stuck on a device, queued alerts.
import './resolve.mjs'
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

const store = new Map()
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}

const { fetchT, cloudLimit, TimedOut } = await import('../../src/core/net.js')
const { Cloud, STALL_MS } = await import('../../src/core/cloud.js')
const { flushAlerts, notify, sendTelegram } = await import('../../src/core/alerts.js')

const realFetch = globalThis.fetch
beforeEach(() => {
  store.clear()
  globalThis.fetch = realFetch
})

// a server that never answers, but gives up when told to
const silent = () => (url, opts) =>
  new Promise((_, reject) => {
    const hold = setTimeout(() => reject(new Error('test gave up')), 5000)
    opts.signal.addEventListener('abort', () => {
      clearTimeout(hold)
      reject(opts.signal.reason)
    })
  })

test('a server that never answers ends in a clear error', async () => {
  globalThis.fetch = silent()
  await assert.rejects(
    fetchT('http://x.test', {}, 30),
    (e) => e instanceof TimedOut && /check the internet/.test(e.message),
  )
})

test('the AI gets longer than an ordinary cloud call', () => {
  assert.ok(cloudLimit('https://p.supabase.co/functions/v1/ai') > cloudLimit('https://p.supabase.co/rest/v1/docs'))
})

// stand-in cloud: refuses any batch that contains a record with data.bad
function cloudWith(failWith) {
  const saved = []
  const client = {
    from: () => ({
      upsert: async (rows) => {
        const error = failWith(rows)
        if (!error) saved.push(...rows.map((r) => r.id))
        return { error }
      },
    }),
  }
  let status
  const stalls = []
  const c = new Cloud(
    { orgId: 'o1' },
    {
      client,
      onStatus: (s) => {
        status = s
      },
      onStalled: (s) => stalls.push(s),
    },
  )
  c.stopped = true // no timers in tests
  return { c, saved, stalls, status: () => status }
}
const change = (id, data = {}) => ({ coll: 'receipts', id, data: { id, ...data } })

test('one record the database refuses does not hold back the others', async () => {
  const t = cloudWith((rows) =>
    rows.some((r) => r.data.bad) ? { code: '23514', message: 'violates check constraint' } : null,
  )
  t.c.enqueue([change('a'), change('b'), change('c', { bad: true }), change('d'), change('e')])
  await t.c.flush()
  assert.deepEqual(t.saved.sort(), ['a', 'b', 'd', 'e'])
  assert.equal(t.status().pending, 1, 'the refused record stays on the device')
  assert.equal(t.status().state, 'error')
  assert.match(t.status().error, /1 record was refused/)
  t.c.enqueue([change('c')]) // edited and now fine
  await t.c.flush()
  assert.equal(t.status().pending, 0)
  assert.equal(t.status().state, 'synced')
})

test('when the server is down nothing is dropped or skipped', async () => {
  const t = cloudWith(() => ({ message: 'Service unavailable' }))
  t.c.enqueue([change('a'), change('b')])
  await t.c.flush()
  assert.equal(t.status().pending, 2)
  assert.equal(t.status().state, 'error')
})

test('the owner is told once when changes have waited 30 minutes', async () => {
  const t = cloudWith(() => ({ message: 'Service unavailable' }))
  t.c.enqueue([change('a')])
  await t.c.flush()
  const now = Date.now()
  t.c.checkStall(now + STALL_MS - 60000)
  assert.equal(t.stalls.length, 0)
  t.c.checkStall(now + STALL_MS + 60000)
  t.c.checkStall(now + STALL_MS + 120000)
  assert.equal(t.stalls.length, 1)
  assert.equal(t.stalls[0].pending, 1)
  assert.equal(t.stalls[0].why, 'Service unavailable')
})

test('nothing waiting means no alert, however long it has been', () => {
  const t = cloudWith(() => null)
  t.c.checkStall(Date.now() + 10 * STALL_MS)
  assert.equal(t.stalls.length, 0)
})

const db = { settings: { storeName: 'Sini Mart', telegram: { token: 't', chatId: '1' } } }
const queued = () => JSON.parse(localStorage.getItem('sinimart-tg-queue') || '[]')

test('an alert that times out is queued, not sent twice', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    throw new TimedOut(15000)
  }
  await assert.rejects(sendTelegram('t', '1', 'hi'), TimedOut)
  assert.equal(calls, 1)
  notify(db, 'sync', 'stuck')
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(queued().length, 1)
})

test('queued alerts are sent later, and one that arrives meanwhile is kept', async () => {
  localStorage.setItem('sinimart-tg-queue', JSON.stringify([{ ch: 'tg', msg: 'first' }]))
  globalThis.fetch = async () => {
    localStorage.setItem('sinimart-tg-queue', JSON.stringify([...queued(), { ch: 'tg', msg: 'second' }]))
    return new Response('{"ok":true}')
  }
  await flushAlerts(db)
  assert.deepEqual(
    queued().map((x) => x.msg),
    ['second'],
  )
})

test('changes waiting for the cloud survive the app closing', async () => {
  let kept = [{ coll: 'receipts', id: 'old', data: { id: 'old' } }]
  const keep = {
    read: async () => kept,
    write: async (list) => {
      kept = list
      return true
    },
  }
  const client = { from: () => ({ upsert: async () => ({ error: { message: 'Service unavailable' } }) }) }
  const a = new Cloud({ orgId: 'o1' }, { client, keep, onStatus: () => {} })
  a.stopped = true
  a.enqueue([change('new')]) // made before the saved list was read: must not replace it
  await a.loadOutbox()
  await a.saving
  assert.deepEqual(kept.map((c) => c.id).sort(), ['new', 'old'])
  let after
  const b = new Cloud(
    { orgId: 'o1' },
    {
      client,
      keep,
      onStatus: (s) => {
        after = s
      },
    },
  )
  b.stopped = true
  await b.loadOutbox()
  assert.equal(after.pending, 2, 'the next start still has both')
})

test('a device too full to keep waiting changes says so', async () => {
  let status
  const keep = { read: async () => [], write: async () => false }
  const client = { from: () => ({ upsert: async () => ({ error: { message: 'Service unavailable' } }) }) }
  const c = new Cloud(
    { orgId: 'o1' },
    {
      client,
      keep,
      onStatus: (s) => {
        status = s
      },
    },
  )
  c.stopped = true
  await c.loadOutbox()
  c.enqueue([change('a')])
  await c.saving
  assert.equal(status.state, 'error')
  assert.match(status.error, /device is full/)
})
