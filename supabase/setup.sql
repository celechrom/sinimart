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
