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

-- Create the organisation (first device / owner only, once per account).
create or replace function public.create_org(p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare oid uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select org_id into oid from public.members where user_id = auth.uid() limit 1;
  if oid is not null then return oid; end if;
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
