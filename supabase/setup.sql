-- =====================================================================
-- Sini Mart — cloud database setup (run once in Supabase → SQL Editor)
-- Safe to run again: everything is "create if not exists" / "or replace".
-- =====================================================================

-- One organisation = the Sini Mart business (all shops).
create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

-- Which sign-in accounts belong to which organisation.
create table if not exists public.members (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- All shop data, stored as documents (items, receipts, stock history, ...).
create table if not exists public.docs (
  org_id uuid not null references public.orgs(id) on delete cascade,
  coll text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  store_id text,
  ts bigint,
  updated_at timestamptz not null default now(),
  updated_by text,
  primary key (org_id, coll, id)
);
create index if not exists docs_org_updated on public.docs (org_id, updated_at);
create index if not exists docs_org_coll_ts on public.docs (org_id, coll, ts);

-- Server clock decides the order of changes.
create or replace function public.docs_touch() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before insert or update on public.docs
  for each row execute function public.docs_touch();

-- Stock on hand per item per shop = sum of the stock history.
create or replace view public.stock_levels with (security_invoker = true) as
  select org_id, data->>'itemId' as item_id, data->>'storeId' as store_id,
         sum((data->>'qty')::numeric) as qty
  from public.docs
  where coll = 'stockMoves' and not deleted
  group by org_id, data->>'itemId', data->>'storeId';

-- ---------- security: a signed-in account only sees its own organisation ----------
create or replace function public.is_member(o uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where org_id = o and user_id = auth.uid())
$$;

alter table public.orgs enable row level security;
alter table public.members enable row level security;
alter table public.docs enable row level security;

drop policy if exists orgs_read on public.orgs;
create policy orgs_read on public.orgs for select to authenticated using (public.is_member(id));

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (user_id = auth.uid() or public.is_member(org_id));

drop policy if exists docs_rw on public.docs;
create policy docs_rw on public.docs for all to authenticated
  using (public.is_member(org_id)) with check (public.is_member(org_id));

-- ---------- functions the app calls ----------
-- The organisation of the signed-in account (null if none yet).
create or replace function public.my_org() returns table (id uuid, name text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name from public.orgs o join public.members m on m.org_id = o.id
  where m.user_id = auth.uid() order by m.created_at limit 1
$$;

-- Create the organisation (first device / owner only). One cloud = one business: after it exists,
-- another sign-in account can't start a second one — it joins only when the owner adds it.
create or replace function public.create_org(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select org_id into oid from public.members where user_id = auth.uid() limit 1;
  if oid is not null then return oid; end if;
  if exists (select 1 from public.orgs) then
    raise exception 'This cloud already belongs to a business. Sign in with the owner account, or ask the owner to add this one.';
  end if;
  insert into public.orgs(name) values (coalesce(nullif(p_name, ''), 'Sini Mart')) returning id into oid;
  insert into public.members(org_id, user_id, role) values (oid, auth.uid(), 'owner');
  return oid;
end $$;

-- Owner adds another sign-in account (e.g. a separate login per shop device).
create or replace function public.add_member(p_email text) returns boolean
language plpgsql security definer set search_path = public as $$
declare oid uuid; uid uuid;
begin
  select org_id into oid from public.members where user_id = auth.uid() and role = 'owner' limit 1;
  if oid is null then raise exception 'Only the owner can add accounts'; end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'That email has not signed up yet'; end if;
  insert into public.members(org_id, user_id, role) values (oid, uid, 'device') on conflict do nothing;
  return true;
end $$;

-- ---------- reports over the full history (devices only keep recent sales) ----------
-- Daily totals per shop. Times are turned into dates in the shop's time zone.
create or replace function public.sales_daily(p_org uuid, p_from bigint, p_to bigint, p_store text default null, p_tz text default 'Asia/Kuala_Lumpur')
returns table (day date, store_id text, receipts bigint, gross numeric, returns numeric, discounts numeric, net numeric, rounding numeric, total numeric, cost numeric)
language sql stable security invoker set search_path = public as $$
  with r as (
    select d.store_id, (to_timestamp(d.ts / 1000.0) at time zone p_tz)::date as day, d.data
    from public.docs d
    where d.org_id = p_org and d.coll = 'receipts' and not d.deleted and d.ts >= p_from and d.ts < p_to
      and (p_store is null or d.store_id = p_store)
  ), l as (
    select r.day, r.store_id,
      sum(case when r.data->>'type' = 'sale' and (x->>'qty')::numeric > 0 then (x->>'gross')::numeric else 0 end) as gross,
      sum(case when r.data->>'type' = 'refund' or (x->>'qty')::numeric < 0 then -(x->>'gross')::numeric else 0 end) as returns
    from r, jsonb_array_elements(r.data->'lines') x group by 1, 2
  ), t as (
    select day, store_id, count(*) filter (where data->>'type' = 'sale') as receipts,
      sum((data->>'discountTotal')::numeric) as discounts,
      sum((data->>'subtotal')::numeric - (data->>'discountTotal')::numeric) as net,
      sum(coalesce((data->>'rounding')::numeric, 0)) as rounding,
      sum((data->>'total')::numeric) as total,
      sum(coalesce((data->>'costTotal')::numeric, 0)) as cost
    from r group by 1, 2
  )
  select t.day, t.store_id, t.receipts, coalesce(l.gross, 0), coalesce(l.returns, 0), t.discounts, t.net, t.rounding, t.total, t.cost
  from t left join l on l.day = t.day and l.store_id is not distinct from t.store_id
  order by 1, 2
$$;

-- Daily totals per payment type.
create or replace function public.sales_payments(p_org uuid, p_from bigint, p_to bigint, p_store text default null, p_tz text default 'Asia/Kuala_Lumpur')
returns table (day date, store_id text, type text, amount numeric)
language sql stable security invoker set search_path = public as $$
  select (to_timestamp(d.ts / 1000.0) at time zone p_tz)::date, d.store_id, p->>'type', sum((p->>'amount')::numeric)
  from public.docs d, jsonb_array_elements(d.data->'payments') p
  where d.org_id = p_org and d.coll = 'receipts' and not d.deleted and d.ts >= p_from and d.ts < p_to
    and (p_store is null or d.store_id = p_store)
  group by 1, 2, 3 order by 1, 2, 3
$$;

-- Totals per item (refund and return lines are negative, so plain sums are right).
create or replace function public.sales_items(p_org uuid, p_from bigint, p_to bigint, p_store text default null)
returns table (item_id text, name text, qty numeric, gross numeric, discounts numeric, net numeric, cost numeric)
language sql stable security invoker set search_path = public as $$
  select x->>'itemId', max(x->>'name'), sum((x->>'qty')::numeric), sum((x->>'gross')::numeric),
    sum(coalesce((x->>'discountTotal')::numeric, 0)), sum(coalesce((x->>'net')::numeric, (x->>'gross')::numeric)),
    sum(coalesce((x->>'cost')::numeric, 0) * (x->>'qty')::numeric)
  from public.docs d, jsonb_array_elements(d.data->'lines') x
  where d.org_id = p_org and d.coll = 'receipts' and not d.deleted and d.ts >= p_from and d.ts < p_to
    and (p_store is null or d.store_id = p_store)
  group by 1 order by 6 desc
$$;

grant execute on function public.sales_daily(uuid, bigint, bigint, text, text) to authenticated;
grant execute on function public.sales_payments(uuid, bigint, bigint, text, text) to authenticated;
grant execute on function public.sales_items(uuid, bigint, bigint, text) to authenticated;
grant execute on function public.my_org() to authenticated;
grant execute on function public.create_org(text) to authenticated;
grant execute on function public.add_member(text) to authenticated;
grant select, insert, update, delete on public.docs to authenticated;
grant select on public.orgs, public.members, public.stock_levels to authenticated;
revoke all on public.docs, public.orgs, public.members from anon;

-- ---------- live updates between devices ----------
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.docs;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- ---------- Checks on what the cloud accepts (safe to re-run) ----------
-- Every record must be a JSON object of a sane size, in a named collection with a short id;
-- anything else is refused by the database itself, whatever a device sends.
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'docs_data_is_object') then
    alter table public.docs add constraint docs_data_is_object check (jsonb_typeof(data) = 'object') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'docs_data_size') then
    alter table public.docs add constraint docs_data_size check (pg_column_size(data) <= 2097152) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'docs_coll_name') then
    alter table public.docs add constraint docs_coll_name check (coll ~ '^[A-Za-z_]{1,40}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'docs_id_length') then
    alter table public.docs add constraint docs_id_length check (char_length(id) between 1 and 200) not valid;
  end if;
end $$;
-- the member list is looked up by sign-in account
create index if not exists members_user on public.members (user_id);

-- =====================================================================
-- AI assistant (Claude). The Claude key lives only in Supabase
-- (Edge Functions → Secrets), never in the app. Safe to re-run.
-- =====================================================================
-- a number from text, or null (item fields can be '' or text)
create or replace function public.num_or_null(t text) returns numeric
language sql immutable as $$ select case when t ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$' then t::numeric end $$;

-- private values only the database itself reads (the morning-report schedule uses this token)
create table if not exists public.ai_private (k text primary key, v text not null);
alter table public.ai_private enable row level security;
revoke all on public.ai_private from anon, authenticated;
insert into public.ai_private (k, v) values ('cron_token', md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text))
  on conflict (k) do nothing;

-- The business this cloud belongs to: the one holding the shop data, recorded once. Only it may use
-- the AI (the AI is paid for by the owner), whatever other accounts exist.
insert into public.ai_private (k, v)
  select 'home_org', o.id::text from public.orgs o left join public.docs d on d.org_id = o.id
  group by o.id, o.created_at order by count(d.id) desc, o.created_at limit 1
  on conflict (k) do nothing;
create or replace function public.home_org() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select v::uuid from public.ai_private where k = 'home_org'),
    (select id from public.orgs order by created_at, id limit 1))
$$;
revoke all on function public.home_org() from public, anon, authenticated;

create or replace function public.ai_allowed(p_org uuid, p_token text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(p_token = (select v from public.ai_private where k = 'cron_token'), false)
      or (p_org is not null and p_org = public.home_org() and public.is_member(p_org))
$$;

-- the business the scheduled reports are written for
create or replace function public.ai_orgs(p_token text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.orgs where public.ai_allowed(null, p_token) and id = public.home_org()
$$;

-- Everything the AI needs to write a report for a period (p_from..p_to, epoch ms).
create or replace function public.ai_report_data(p_org uuid, p_from bigint, p_to bigint, p_token text default null)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  d28 bigint := 28::bigint * 86400000;
  wk bigint := 7::bigint * 86400000;
  len bigint := greatest(p_to - p_from, 1);
  res jsonb;
begin
  if not public.ai_allowed(p_org, p_token) then raise exception 'Not allowed'; end if;

  create temp table if not exists _rc (store_id text, ts bigint, data jsonb) on commit drop;
  truncate _rc;
  insert into _rc select store_id, ts, data from public.docs
    where org_id = p_org and coll = 'receipts' and not deleted and ts >= least(p_from, p_to - d28) - d28 and ts < p_to;

  create temp table if not exists _ln (store_id text, ts bigint, item_id text, name text, qty numeric, net numeric, cost numeric, emp text) on commit drop;
  truncate _ln;
  insert into _ln select r.store_id, r.ts, x->>'itemId', x->>'name',
      coalesce(public.num_or_null(x->>'qty'), 0) * coalesce(public.num_or_null(x->>'unitQty'), 1),
      coalesce(public.num_or_null(x->>'net'), public.num_or_null(x->>'gross'), 0),
      coalesce(public.num_or_null(x->>'cost'), 0) * coalesce(public.num_or_null(x->>'qty'), 0),
      r.data->>'employeeId'
    from _rc r, jsonb_array_elements(case when jsonb_typeof(r.data->'lines') = 'array' then r.data->'lines' else '[]'::jsonb end) x;

  create temp table if not exists _it (id text, name text, cost numeric, price numeric, low numeric, low_by jsonb, track boolean, cat text) on commit drop;
  truncate _it;
  insert into _it select id, data->>'name', public.num_or_null(data->>'cost'), public.num_or_null(data->>'price'),
      coalesce(public.num_or_null(data->>'lowStock'), 0), coalesce(data->'lowBy', '{}'::jsonb),
      coalesce((data->>'trackStock')::boolean, false), data->>'categoryId'
    from public.docs where org_id = p_org and coll = 'items' and not deleted;

  create temp table if not exists _sk (item_id text, store_id text, qty numeric, sold28 numeric, low numeric) on commit drop;
  truncate _sk;
  insert into _sk
    select coalesce(s.item_id, v.item_id), coalesce(s.store_id, v.store_id), coalesce(s.qty, 0), coalesce(v.sold, 0), 0
    from (select data->>'itemId' as item_id, data->>'storeId' as store_id, sum(coalesce(public.num_or_null(data->>'qty'), 0)) as qty
          from public.docs where org_id = p_org and coll = 'stockMoves' and not deleted group by 1, 2) s
    full join (select item_id, store_id, sum(qty) as sold from _ln where ts >= p_to - d28 group by 1, 2) v
      on v.item_id = s.item_id and v.store_id = s.store_id;
  update _sk k set low = coalesce(public.num_or_null(i.low_by->>k.store_id), i.low) from _it i where i.id = k.item_id;

  select jsonb_build_object(
    'settings', (select jsonb_build_object('storeName', data->>'storeName', 'currency', coalesce(data->>'currency', 'RM'),
        'telegram', data->'telegram', 'whatsapp', data->'whatsapp', 'ai', data->'ai')
      from public.docs where org_id = p_org and coll = 'settings' and id = 'main'),
    'stores', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.data->>'name',
        'receipts', (select count(*) from _rc where store_id = s.id and ts >= p_from and data->>'type' = 'sale'),
        'net', (select round(coalesce(sum(public.num_or_null(data->>'subtotal') - coalesce(public.num_or_null(data->>'discountTotal'), 0)), 0), 2) from _rc where store_id = s.id and ts >= p_from),
        'cost', (select round(coalesce(sum(public.num_or_null(data->>'costTotal')), 0), 2) from _rc where store_id = s.id and ts >= p_from),
        'discounts', (select round(coalesce(sum(public.num_or_null(data->>'discountTotal')), 0), 2) from _rc where store_id = s.id and ts >= p_from),
        'refunds', (select count(*) from _rc where store_id = s.id and ts >= p_from and data->>'type' = 'refund'),
        'refundAmount', (select round(coalesce(sum(abs(public.num_or_null(data->>'total'))), 0), 2) from _rc where store_id = s.id and ts >= p_from and data->>'type' = 'refund'),
        'netSamePeriodLastWeek', (select round(coalesce(sum(public.num_or_null(data->>'subtotal') - coalesce(public.num_or_null(data->>'discountTotal'), 0)), 0), 2) from _rc where store_id = s.id and ts >= p_from - wk and ts < p_to - wk),
        'netAvgPrev4Weeks', (select round(coalesce(sum(public.num_or_null(data->>'subtotal') - coalesce(public.num_or_null(data->>'discountTotal'), 0)), 0) * len / d28, 2) from _rc where store_id = s.id and ts >= p_from - d28 and ts < p_from),
        'payments', (select coalesce(jsonb_object_agg(t, a), '{}'::jsonb) from (select p->>'type' as t, round(sum(public.num_or_null(p->>'amount')), 2) as a from _rc r, jsonb_array_elements(case when jsonb_typeof(r.data->'payments') = 'array' then r.data->'payments' else '[]'::jsonb end) p where r.store_id = s.id and r.ts >= p_from group by 1) q),
        'outOfStockItems', (select count(*) from _sk k join _it i on i.id = k.item_id where k.store_id = s.id and i.track and k.qty <= 0 and k.sold28 > 0),
        'negativeStockItems', (select count(*) from _sk k where k.store_id = s.id and k.qty < 0)
      ) order by s.data->>'name'), '[]'::jsonb) from public.docs s where s.org_id = p_org and s.coll = 'stores' and not s.deleted),
    'topItems', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select max(name) as name, round(sum(qty), 2) as qty, round(sum(net), 2) as net, round(sum(net) - sum(cost), 2) as profit
        from _ln where ts >= p_from group by item_id order by sum(net) desc limit 12) q),
    'lowStock', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select i.name as item, k.store_id as shop, round(k.qty, 2) as stock, k.low as "alertAt", round(k.sold28 / 28.0, 2) as "perDay"
        from _sk k join _it i on i.id = k.item_id where i.track and k.qty <= k.low and (k.low > 0 or k.sold28 > 0) order by k.sold28 desc limit 40) q),
    'reorderSoon', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select i.name as item, k.store_id as shop, round(k.qty, 2) as stock, round(k.sold28 / 28.0, 2) as "perDay", round(k.qty / (k.sold28 / 28.0), 1) as "daysLeft"
        from _sk k join _it i on i.id = k.item_id where i.track and k.sold28 > 0 and k.qty > k.low and k.qty / (k.sold28 / 28.0) < 7 order by k.qty / (k.sold28 / 28.0) limit 30) q),
    'slowMovers', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select i.name as item, k.store_id as shop, round(k.qty, 2) as stock, round(k.qty * coalesce(i.cost, 0), 2) as "stockValue"
        from _sk k join _it i on i.id = k.item_id where k.qty > 0 and k.sold28 = 0 order by k.qty * coalesce(i.cost, 0) desc limit 15) q),
    'sellingBelowCost', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select name as item, price, cost from _it where price > 0 and cost > price order by cost - price desc limit 15) q),
    'staff', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select coalesce((select data->>'name' from public.docs where org_id = p_org and coll = 'employees' and id = r.data->>'employeeId'), r.data->>'employeeId', '?') as name,
        r.store_id as shop, count(*) filter (where r.data->>'type' = 'sale') as sales,
        round(coalesce(sum(public.num_or_null(r.data->>'subtotal') - coalesce(public.num_or_null(r.data->>'discountTotal'), 0)) filter (where r.data->>'type' = 'sale'), 0), 2) as net,
        count(*) filter (where r.data->>'type' = 'refund') as refunds,
        round(coalesce(sum(abs(public.num_or_null(r.data->>'total'))) filter (where r.data->>'type' = 'refund'), 0), 2) as "refundAmount",
        round(coalesce(sum(public.num_or_null(r.data->>'discountTotal')), 0), 2) as discounts
        from _rc r where r.ts >= p_from group by 1, 2 order by 1) q),
    'auditEvents', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select coalesce((select data->>'name' from public.docs where org_id = p_org and coll = 'employees' and id = a.data->>'employeeId'), a.data->>'employeeId', '?') as name,
        a.data->>'storeId' as shop, a.data->>'type' as event, count(*) as times, round(coalesce(sum(public.num_or_null(a.data->>'amount')), 0), 2) as amount
        from public.docs a where a.org_id = p_org and a.coll = 'auditLog' and not a.deleted and coalesce(a.ts, public.num_or_null(a.data->>'at')) >= p_from and coalesce(a.ts, public.num_or_null(a.data->>'at')) < p_to
        group by 1, 2, 3 order by 4 desc limit 40) q),
    'expenses', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (select coalesce(data->>'category', 'Other') as category, data->>'storeId' as shop, round(sum(public.num_or_null(data->>'amount')), 2) as amount
        from public.docs where org_id = p_org and coll = 'expenses' and not deleted and public.num_or_null(data->>'date') >= p_from and public.num_or_null(data->>'date') < p_to group by 1, 2) q)
  ) into res;
  return res;
end $$;
grant execute on function public.ai_report_data(uuid, bigint, bigint, text) to anon, authenticated;
grant execute on function public.ai_orgs(text) to anon, authenticated;
grant execute on function public.num_or_null(text) to anon, authenticated;

-- ---------------- AI spend meter ----------------
create table if not exists public.ai_usage (
  id bigserial primary key, org_id uuid not null, at bigint not null, job text not null,
  in_tokens integer not null default 0, out_tokens integer not null default 0
);
create index if not exists ai_usage_org_at on public.ai_usage (org_id, at);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.ai_log_usage(p_org uuid, p_job text, p_in integer, p_out integer, p_token text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.ai_allowed(p_org, p_token) then raise exception 'Not allowed'; end if;
  insert into public.ai_usage (org_id, at, job, in_tokens, out_tokens)
    values (p_org, (extract(epoch from now()) * 1000)::bigint, left(coalesce(p_job, '?'), 40), greatest(coalesce(p_in, 0), 0), greatest(coalesce(p_out, 0), 0));
end $$;

create or replace function public.ai_usage_month(p_org uuid, p_from bigint, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ai_allowed(p_org, p_token) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'calls', (select count(*) from public.ai_usage where org_id = p_org and at >= p_from),
    'in', (select coalesce(sum(in_tokens), 0) from public.ai_usage where org_id = p_org and at >= p_from),
    'out', (select coalesce(sum(out_tokens), 0) from public.ai_usage where org_id = p_org and at >= p_from),
    'byJob', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select job, count(*) as calls, sum(in_tokens) as "in", sum(out_tokens) as "out"
        from public.ai_usage where org_id = p_org and at >= p_from group by job order by sum(in_tokens) + 5 * sum(out_tokens) desc) q));
end $$;
grant execute on function public.ai_log_usage(uuid, text, integer, integer, text) to anon, authenticated;
grant execute on function public.ai_usage_month(uuid, bigint, text) to anon, authenticated;

-- ---------------- Loss watch: what staff did in the period vs what is usual ----------------
create or replace function public.ai_watch_data(p_org uuid, p_from bigint, p_to bigint, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d28 bigint := 28::bigint * 86400000; res jsonb;
begin
  if not public.ai_allowed(p_org, p_token) then raise exception 'Not allowed'; end if;
  with au as (
    select coalesce(a.ts, public.num_or_null(a.data->>'at'))::bigint as t, a.data->>'type' as ev, a.data->>'storeId' as shop, a.data->>'employeeId' as emp,
           abs(coalesce(public.num_or_null(a.data->>'amount'), 0)) as amt
    from public.docs a where a.org_id = p_org and a.coll = 'auditLog' and not a.deleted
      and coalesce(a.ts, public.num_or_null(a.data->>'at')) >= p_from - d28 and coalesce(a.ts, public.num_or_null(a.data->>'at')) < p_to
      and a.data->>'type' <> 'voucher_sold'
  ), nm as (select id, data->>'name' as name from public.docs where org_id = p_org and coll = 'employees'),
  st as (select id, data->>'name' as name from public.docs where org_id = p_org and coll = 'stores'),
  rc as (
    select r.ts as t, r.store_id as shop, r.data->>'employeeId' as emp, r.data->>'type' as ty,
           coalesce(public.num_or_null(r.data->>'discountTotal'), 0) as disc, abs(coalesce(public.num_or_null(r.data->>'total'), 0)) as tot
    from public.docs r where r.org_id = p_org and r.coll = 'receipts' and not r.deleted and r.ts >= p_from - d28 and r.ts < p_to
  )
  select jsonb_build_object(
    'settings', (select jsonb_build_object('storeName', data->>'storeName', 'telegram', data->'telegram', 'whatsapp', data->'whatsapp', 'ai', data->'ai')
                 from public.docs where org_id = p_org and coll = 'settings' and id = 'main'),
    'events', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select coalesce(nm.name, au.emp, 'unknown') as staff, coalesce(st.name, au.shop) as shop, au.ev as event, count(*) as times, round(sum(au.amt), 2) as amount
        from au left join nm on nm.id = au.emp left join st on st.id = au.shop where au.t >= p_from group by 1, 2, 3 order by 4 desc limit 60) q),
    'usualPerDay', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select coalesce(nm.name, au.emp, 'unknown') as staff, au.ev as event, round(count(*) / 28.0, 2) as "timesPerDay", round(sum(au.amt) / 28.0, 2) as "amountPerDay"
        from au left join nm on nm.id = au.emp where au.t < p_from group by 1, 2 order by 3 desc limit 80) q),
    'sales', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select coalesce(nm.name, rc.emp, 'unknown') as staff,
               count(*) filter (where rc.t >= p_from and rc.ty = 'sale') as sales,
               count(*) filter (where rc.t >= p_from and rc.ty = 'refund') as refunds,
               round(coalesce(sum(rc.tot) filter (where rc.t >= p_from and rc.ty = 'refund'), 0), 2) as "refundAmount",
               round(coalesce(sum(rc.disc) filter (where rc.t >= p_from), 0), 2) as discounts,
               round(count(*) filter (where rc.t < p_from and rc.ty = 'refund') / 28.0, 2) as "refundsPerDayUsually",
               round(coalesce(sum(rc.disc) filter (where rc.t < p_from), 0) / 28.0, 2) as "discountsPerDayUsually",
               round(count(*) filter (where rc.t < p_from and rc.ty = 'sale') / 28.0, 1) as "salesPerDayUsually"
        from rc left join nm on nm.id = rc.emp group by 1 order by 2 desc limit 30) q)
  ) into res;
  return res;
end $$;
grant execute on function public.ai_watch_data(uuid, bigint, bigint, text) to anon, authenticated;

-- ---------------- Reorder: stock, sales speed, supplier, incoming orders per item and shop ----------------
create or replace function public.ai_reorder_data(p_org uuid, p_token text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare now_ms bigint := (extract(epoch from now()) * 1000)::bigint; res jsonb;
begin
  if not public.ai_allowed(p_org, p_token) then raise exception 'Not allowed'; end if;
  with it as (
    select i.id, i.data->>'name' as name, public.num_or_null(i.data->>'cost') as cost, public.num_or_null(i.data->>'price') as price,
           coalesce(public.num_or_null(i.data->>'lowStock'), 0) as low, coalesce(i.data->'lowBy', '{}'::jsonb) as low_by,
           (select s.data->>'name' from public.docs s where s.org_id = p_org and s.coll = 'suppliers' and s.id = i.data->>'supplierId') as supplier,
           i.data->'units' as units
    from public.docs i where i.org_id = p_org and i.coll = 'items' and not i.deleted and coalesce((i.data->>'trackStock')::boolean, false)
  ), sold as (
    select r.store_id, x->>'itemId' as item_id,
           sum(coalesce(public.num_or_null(x->>'qty'), 0) * coalesce(public.num_or_null(x->>'unitQty'), 1)) filter (where r.ts >= now_ms - 7::bigint * 86400000) as s7,
           sum(coalesce(public.num_or_null(x->>'qty'), 0) * coalesce(public.num_or_null(x->>'unitQty'), 1)) as s28
    from public.docs r, jsonb_array_elements(case when jsonb_typeof(r.data->'lines') = 'array' then r.data->'lines' else '[]'::jsonb end) x
    where r.org_id = p_org and r.coll = 'receipts' and not r.deleted and r.ts >= now_ms - 28::bigint * 86400000 and r.data->>'type' = 'sale'
    group by 1, 2
  ), stock as (
    select data->>'itemId' as item_id, data->>'storeId' as store_id, sum(coalesce(public.num_or_null(data->>'qty'), 0)) as qty
    from public.docs where org_id = p_org and coll = 'stockMoves' and not deleted group by 1, 2
  ), inc as (
    select po.data->>'storeId' as store_id, l->>'itemId' as item_id,
           sum(greatest(coalesce(public.num_or_null(l->>'qty'), 0) - coalesce(public.num_or_null(l->>'received'), 0), 0) * coalesce(public.num_or_null(l->>'unitQty'), 1)) as qty
    from public.docs po, jsonb_array_elements(case when jsonb_typeof(po.data->'lines') = 'array' then po.data->'lines' else '[]'::jsonb end) l
    where po.org_id = p_org and po.coll = 'purchaseOrders' and not po.deleted and po.data->>'status' in ('ordered', 'partial') group by 1, 2
  ), rows as (
    select it.id as item_id, it.name as item, st.id as store_id, st.data->>'name' as shop, it.supplier, it.cost, it.price,
           coalesce(public.num_or_null(it.low_by->>st.id), it.low) as low, coalesce(k.qty, 0) as stock, coalesce(sd.s7, 0) as s7, coalesce(sd.s28, 0) as s28,
           coalesce(n.qty, 0) as incoming, it.units
    from it cross join (select id, data from public.docs where org_id = p_org and coll = 'stores' and not deleted) st
    left join stock k on k.item_id = it.id and k.store_id = st.id
    left join sold sd on sd.item_id = it.id and sd.store_id = st.id
    left join inc n on n.item_id = it.id and n.store_id = st.id
  )
  select jsonb_build_object(
    'settings', (select jsonb_build_object('storeName', data->>'storeName', 'telegram', data->'telegram', 'whatsapp', data->'whatsapp', 'ai', data->'ai')
                 from public.docs where org_id = p_org and coll = 'settings' and id = 'main'),
    'rows', (select coalesce(jsonb_agg(q), '[]'::jsonb) from (
        select item_id as "itemId", item, shop, supplier, cost, price, low, round(stock, 2) as stock, round(s7, 2) as sold7, round(s28, 2) as sold28, round(incoming, 2) as incoming,
               (select jsonb_agg(jsonb_build_object('name', u->>'name', 'qty', u->'qty')) from jsonb_array_elements(case when jsonb_typeof(units) = 'array' then units else '[]'::jsonb end) u) as packs
        from rows where (s28 > 0 or stock <= low) and (stock + incoming) < greatest(low, s28 / 28.0 * 21) order by s28 * coalesce(cost, 0) desc limit 250) q)
  ) into res;
  return res;
end $$;
grant execute on function public.ai_reorder_data(uuid, text) to anon, authenticated;

-- Morning report at 7:00 Malaysia time (23:00 UTC), sent by the "ai" Edge Function.
-- Needs the pg_cron and pg_net extensions (both come with Supabase); skipped quietly elsewhere.
do $$
begin
  begin
    execute 'create extension if not exists pg_cron with schema pg_catalog';
    execute 'create extension if not exists pg_net with schema extensions';
    begin execute $q$ select cron.unschedule('sinimart-ai-morning') $q$; exception when others then null; end;
    execute $q$ select cron.schedule('sinimart-ai-morning', '0 23 * * *', $job$
      select net.http_post(
        url := 'https://pspmhzseebgskmmxdvkh.supabase.co/functions/v1/ai',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', (select v from public.ai_private where k = 'cron_token')),
        body := '{"job":"morning"}'::jsonb, timeout_milliseconds := 120000)
    $job$) $q$;
    begin execute $q$ select cron.unschedule('sinimart-ai-watch') $q$; exception when others then null; end;
    execute $q$ select cron.schedule('sinimart-ai-watch', '15 23 * * *', $job$
      select net.http_post(
        url := 'https://pspmhzseebgskmmxdvkh.supabase.co/functions/v1/ai',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', (select v from public.ai_private where k = 'cron_token')),
        body := '{"job":"watch"}'::jsonb, timeout_milliseconds := 120000)
    $job$) $q$;
    begin execute $q$ select cron.unschedule('sinimart-ai-reorder') $q$; exception when others then null; end;
    execute $q$ select cron.schedule('sinimart-ai-reorder', '30 23 * * 0', $job$
      select net.http_post(
        url := 'https://pspmhzseebgskmmxdvkh.supabase.co/functions/v1/ai',
        headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-token', (select v from public.ai_private where k = 'cron_token')),
        body := '{"job":"reorderweekly"}'::jsonb, timeout_milliseconds := 120000)
    $job$) $q$;
  exception when others then raise notice 'Morning report schedule not set up: %', sqlerrm;
  end;
end $$;
