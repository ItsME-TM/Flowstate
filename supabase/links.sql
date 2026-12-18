-- Links: adds the Links app to a database made before it (supabase/schema.sql already has all of
-- this for a new database). Run it once in the Supabase SQL editor; running it again is safe.
--
-- What it does:
--   1. Makes public.links (one row per saved link, the same shape as books and games).
--   2. Lets 'links' be switched on in app_access. Whether 'songs' (Trending) may be switched on
--      stays exactly as it is on this database.
--   3. Only answers an account's own links while that account has the Links app (the admin always
--      has it). Switching Links off hides the rows and deletes nothing.

begin;

create table if not exists public.links (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.links enable row level security;

-- 2. Add 'links' to the apps that may be switched on, keeping 'songs' only where it was allowed.
do $$
declare
  v_def text;
  v_apps text[] := array['tasks', 'kickboxing', 'games', 'books'];
begin
  select pg_get_constraintdef(c.oid) into v_def
  from pg_constraint c
  where c.conrelid = 'public.app_access'::regclass and c.conname = 'app_access_apps_check';

  -- The check reads ARRAY['tasks', ...] or '{tasks,...}' depending on how it was written.
  if v_def is not null and v_def ~ '\msongs\M' then
    v_apps := v_apps || 'songs'::text;
  end if;
  v_apps := v_apps || 'links'::text;

  alter table public.app_access drop constraint if exists app_access_apps_check;
  execute format(
    'alter table public.app_access add constraint app_access_apps_check check (apps <@ %L::text[])',
    v_apps);
end;
$$;

-- 3. Own rows only, and only while the account has Links.
drop policy if exists "links_select_own" on public.links;
drop policy if exists "links_insert_own" on public.links;
drop policy if exists "links_update_own" on public.links;
drop policy if exists "links_delete_own" on public.links;
create policy "links_select_own" on public.links for select to authenticated
  using ((select auth.uid()) = user_id and (select public.has_app('links')));
create policy "links_insert_own" on public.links for insert to authenticated
  with check ((select auth.uid()) = user_id and (select public.has_app('links')));
create policy "links_update_own" on public.links for update to authenticated
  using ((select auth.uid()) = user_id and (select public.has_app('links')))
  with check ((select auth.uid()) = user_id and (select public.has_app('links')));
create policy "links_delete_own" on public.links for delete to authenticated
  using ((select auth.uid()) = user_id and (select public.has_app('links')));

revoke all on table public.links from anon;
grant select, insert, update, delete on table public.links to authenticated;

commit;
