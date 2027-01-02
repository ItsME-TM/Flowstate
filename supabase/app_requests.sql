-- ---------------------------------------------------------------------------
-- Starter apps for new sign-ups, and asking the admin for the other apps
-- ---------------------------------------------------------------------------
-- Run once in the Supabase SQL Editor, after schema.sql and links.sql. Safe to run again.
--
-- 1) New sign-ups start with Tasks, Game Tracker, Book Collection and Links. Accounts that already
--    exist keep the apps they have; the admin changes those in Admin > Users as before.
-- 2) Trending ('songs'), Kickboxing Dojo ('kickboxing') and Master Drive ('drive') show on the
--    home screen of everyone without them as small locked tiles with "Request access". A request
--    lands in Admin > Requests, where the admin approves or rejects it. Approving switches that
--    app on for that account (the same as flipping its switch in Users).
--
-- Master Drive stays with its one pinned owner (master_drive.sql): it shows the owner's own Google
-- Drives, so it can't be given to anyone else yet. People can still ask for it, and the admin can
-- only reject (or leave) those requests; approve_app_request refuses it.
--
-- Nobody writes the requests table directly: request_app and decide_app_request below are the only
-- way in. Each account reads only its own requests; the admin reads all of them.

-- 1) Starter apps ----------------------------------------------------------------------------------
alter table public.app_access alter column apps set default array['tasks', 'games', 'books', 'links']::text[];

create or replace function public.app_access_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.app_access (user_id, email, apps)
  values (new.id, new.email, array['tasks', 'games', 'books', 'links']::text[])
  on conflict (user_id) do nothing;
  return new;
end $$;

revoke execute on function public.app_access_new_user() from public, anon, authenticated;

-- 2) Requests --------------------------------------------------------------------------------------
create table if not exists public.app_access_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  email       text,
  app         text not null check (app in ('songs', 'kickboxing', 'drive')),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  decided_at  timestamptz,
  decided_by  uuid references auth.users(id) on delete set null
);

-- At most one open request per account and app.
create unique index if not exists app_access_requests_one_pending
  on public.app_access_requests (user_id, app) where status = 'pending';
create index if not exists app_access_requests_user on public.app_access_requests (user_id, created_at desc);
create index if not exists app_access_requests_pending on public.app_access_requests (created_at) where status = 'pending';

alter table public.app_access_requests enable row level security;
revoke all on table public.app_access_requests from public, anon, authenticated;
grant select on table public.app_access_requests to authenticated;

drop policy if exists "app_access_requests_select" on public.app_access_requests;
create policy "app_access_requests_select" on public.app_access_requests for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_app_admin()));

-- Ask for an app. Answers 'requested', 'pending' (already asked and waiting) or 'has_app' (already
-- has it). A rejected request can be asked again, but only one request per app waits at a time,
-- and at most 10 a day per account, so nobody can flood the admin's list.
create or replace function public.request_app(p_app text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_row public.app_access%rowtype;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if p_app is null or p_app not in ('songs', 'kickboxing', 'drive') then
    raise exception 'This app can''t be requested' using errcode = '22023';
  end if;

  select * into v_row from public.app_access where user_id = v_user;
  if not found then
    raise exception 'This account isn''t set up yet' using errcode = '42501';
  end if;
  if v_row.role = 'admin' or p_app = any (v_row.apps) then
    return 'has_app';
  end if;

  if exists (select 1 from public.app_access_requests
             where user_id = v_user and app = p_app and status = 'pending') then
    return 'pending';
  end if;
  if (select count(*) from public.app_access_requests
      where user_id = v_user and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many requests today, try again tomorrow' using errcode = '54000';
  end if;

  insert into public.app_access_requests (user_id, email, app) values (v_user, v_row.email, p_app)
  on conflict (user_id, app) where status = 'pending' do nothing;
  return 'requested';
end $$;

-- The admin approves or rejects a waiting request. Approving adds the app to that account (Master
-- Drive is refused: it can't be shared). Answers the request's new status.
create or replace function public.decide_app_request(p_request uuid, p_approve boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_req public.app_access_requests%rowtype;
  v_status text;
begin
  if not (select public.is_app_admin()) then
    raise exception 'Only the admin can answer requests' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Choose approve or reject' using errcode = '22023';
  end if;

  select * into v_req from public.app_access_requests where id = p_request for update;
  if not found then
    raise exception 'Request not found' using errcode = 'P0002';
  end if;
  if v_req.status <> 'pending' then
    return v_req.status; -- already answered (another device, or a double tap)
  end if;

  if p_approve then
    if v_req.app = 'drive' then
      raise exception 'Master Drive can''t be shared yet: it only shows your own Google Drives' using errcode = '0A000';
    end if;
    update public.app_access
       set apps = (select array_agg(a order by a) from (select distinct unnest(apps || array[v_req.app]) as a) s)
     where user_id = v_req.user_id and role <> 'admin' and not (v_req.app = any (apps));
    v_status := 'approved';
  else
    v_status := 'rejected';
  end if;

  update public.app_access_requests
     set status = v_status, decided_at = now(), decided_by = (select auth.uid())
   where id = v_req.id;
  return v_status;
end $$;

revoke execute on function public.request_app(text), public.decide_app_request(uuid, boolean) from public, anon;
grant execute on function public.request_app(text), public.decide_app_request(uuid, boolean) to authenticated;
