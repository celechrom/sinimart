// Runs supabase/setup.sql in an in-memory Postgres (PGlite) with stand-ins for what Supabase provides,
// then checks who can do what.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const setupSql = readFileSync(new URL('../../supabase/setup.sql', import.meta.url), 'utf8')
const OWNER = '00000000-0000-0000-0000-000000000001'
const STRANGER = '00000000-0000-0000-0000-000000000002'
const TILL = '00000000-0000-0000-0000-000000000003'

let pg, org

// run one statement as a signed-in account (row-level security applies)
async function as(user, sql, params = []) {
  await pg.exec(`set test.uid = '${user}'; set role authenticated;`)
  try {
    return (await pg.query(sql, params)).rows
  } finally {
    await pg.exec('reset role; reset test.uid;')
  }
}

before(async () => {
  pg = new PGlite()
  await pg.exec(`
    create role anon nologin; create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon;
    grant usage on schema public to authenticated, anon;
    insert into auth.users values ('${OWNER}', 'owner@example.test'), ('${STRANGER}', 'stranger@example.test'), ('${TILL}', 'till@example.test');
  `)
  await pg.exec(setupSql)
  org = (await as(OWNER, `select public.create_org('Sini Mart') as id`))[0].id
})

test('the script is safe to run again', async () => {
  await pg.exec(setupSql)
  assert.equal((await pg.query('select count(*)::int as n from public.orgs')).rows[0].n, 1)
})

test('the owner gets the same business back, not a second one', async () => {
  assert.equal((await as(OWNER, `select public.create_org('Again') as id`))[0].id, org)
})

test('a stranger who signs up cannot start a business on this cloud', async () => {
  await assert.rejects(as(STRANGER, `select public.create_org('Mine') as id`), /already belongs to a business/)
})

test('a stranger cannot read or write the shop data', async () => {
  await as(OWNER, `insert into public.docs (org_id, coll, id, data) values ($1, 'items', 'i1', '{"name":"MILO"}')`, [
    org,
  ])
  assert.equal((await as(STRANGER, 'select * from public.docs')).length, 0)
  await assert.rejects(
    as(STRANGER, `insert into public.docs (org_id, coll, id, data) values ($1, 'items', 'i2', '{}')`, [org]),
    /row-level security/,
  )
  assert.equal((await as(STRANGER, 'select public.ai_allowed($1, null) as ok', [org]))[0].ok, false)
})

test('an account the owner adds can use the data and the AI', async () => {
  await as(OWNER, `select public.add_member('till@example.test')`)
  assert.equal((await as(TILL, 'select * from public.docs')).length, 1)
  assert.equal((await as(TILL, 'select public.ai_allowed($1, null) as ok', [org]))[0].ok, true)
})

test('a business that a stranger made before this rule gets no AI, by hand or on a schedule', async () => {
  const other = (
    await pg.query(`insert into public.orgs (name, created_at) values ('Stray', now() + interval '1 day') returning id`)
  ).rows[0].id
  await pg.query(`insert into public.members (org_id, user_id, role) values ($1, $2, 'owner')`, [other, STRANGER])
  assert.equal((await as(STRANGER, 'select public.ai_allowed($1, null) as ok', [other]))[0].ok, false)
  await assert.rejects(as(STRANGER, 'select public.ai_report_data($1, 0, 1)', [other]), /Not allowed/)
  const token = (await pg.query(`select v from public.ai_private where k = 'cron_token'`)).rows[0].v
  const scheduled = (await pg.query('select public.ai_orgs($1) as id', [token])).rows.map((r) => r.id)
  assert.deepEqual(scheduled, [org])
})

test('the database refuses badly formed records', async () => {
  const put = (coll, id, data) =>
    as(OWNER, 'insert into public.docs (org_id, coll, id, data) values ($1, $2, $3, $4::jsonb)', [org, coll, id, data])
  await assert.rejects(put('items', 'x1', '[1,2]'), /docs_data_is_object/)
  await assert.rejects(put('bad name!', 'x2', '{}'), /docs_coll_name/)
  await assert.rejects(put('items', 'x'.repeat(201), '{}'), /docs_id_length/)
})

test('the lookups the app makes can use an index', async () => {
  // the app's own questions: changes since the last sync, one kind of record by date, my shops, AI use this month
  // [question, the column the index must narrow down]
  const lookups = [
    [
      `select * from public.docs where org_id = '${org}' and updated_at > now() - interval '1 day' order by updated_at`,
      'updated_at',
    ],
    [
      `select * from public.docs where org_id = '${org}' and coll = 'receipts' and ts >= 0 and ts < 9000000000000`,
      'ts',
    ],
    [`select org_id from public.members where user_id = '${OWNER}'`, 'user_id'],
    [`select count(*) from public.ai_usage where org_id = '${org}' and at > 0`, 'at'],
  ]
  await pg.exec('set enable_seqscan = off') // a tiny test table would be read whole anyway; ask whether an index *can* answer
  try {
    for (const [sql, col] of lookups) {
      const plan = (await pg.query('explain ' + sql)).rows.map((r) => r['QUERY PLAN']).join(' ')
      assert.match(plan, new RegExp(`Index Cond: .*\\b${col}\\b`), sql + '\n' + plan)
    }
  } finally {
    await pg.exec('set enable_seqscan = on')
  }
})
