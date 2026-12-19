// Loads the AI server function with stand-ins for Supabase and Claude, and checks who it answers.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'

let handler,
  allowed = true
const calls = []
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

before(async () => {
  globalThis.Deno = {
    env: { get: (k) => (k === 'ANTHROPIC_API_KEY' ? 'stand-in' : undefined) },
    serve: (h) => {
      handler = h
    },
  }
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), signal: opts.signal })
    if (String(url).endsWith('/rpc/my_org')) return json([{ id: 'org-1', name: 'Sini Mart' }])
    if (String(url).endsWith('/rpc/ai_allowed'))
      return allowed === 'missing' ? json({ message: 'function does not exist' }, 404) : json(allowed)
    if (String(url).includes('api.anthropic.com'))
      return json({ content: [{ type: 'text', text: 'Press SHIFT.' }], usage: { input_tokens: 10, output_tokens: 5 } })
    return json(null)
  }
  await import('../../supabase/functions/ai/index.ts')
})

const ask = async (headers = { authorization: 'Bearer ey.stand-in' }) => {
  calls.length = 0
  const r = await handler(
    new Request('http://local/ai', {
      method: 'POST',
      headers,
      body: JSON.stringify({ job: 'help', question: 'How do I open a shift?' }),
    }),
  )
  return r.json()
}
const spent = () => calls.some((c) => c.url.includes('api.anthropic.com'))

test('the Sini Mart business gets an answer, and every outside call has a time limit', async () => {
  allowed = true
  const out = await ask()
  assert.equal(out.ok, true)
  assert.equal(out.text, 'Press SHIFT.')
  assert.ok(calls.length >= 3)
  for (const c of calls) assert.ok(c.signal, 'no time limit on ' + c.url)
})

test('another business on the same cloud is refused before any AI credit is used', async () => {
  allowed = false
  const out = await ask()
  assert.equal(out.ok, false)
  assert.match(out.error, /only for the Sini Mart business/)
  assert.equal(spent(), false)
})

test('an old database script is reported, and nothing is spent', async () => {
  allowed = 'missing'
  const out = await ask()
  assert.equal(out.ok, false)
  assert.match(out.error, /updated setup script/)
  assert.equal(spent(), false)
})

test('someone not signed in is refused', async () => {
  const out = await ask({})
  assert.equal(out.ok, false)
  assert.equal(spent(), false)
})
