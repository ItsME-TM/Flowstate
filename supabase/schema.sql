-- FlowState cloud schema. Run this ONCE in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- Each table stores one JSON document per row (the app's own object), scoped to the signed-in user.

create table if not exists public.tasks (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.projects (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.pages (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.property_defs (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table if not exists public.activity_logs (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Row Level Security: every user can only see and change their own rows.
do $$
declare t text;
begin
  foreach t in array array['tasks','projects','pages','property_defs','activity_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%1$s_select_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_insert_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_update_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_delete_own" on public.%1$I', t);
    execute format('create policy "%1$s_select_own" on public.%1$I for select to authenticated using (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_insert_own" on public.%1$I for insert to authenticated with check (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_update_own" on public.%1$I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_delete_own" on public.%1$I for delete to authenticated using (auth.uid() = user_id)', t);
  end loop;
end $$;

-- Table privileges for signed-in users. Newer Supabase projects don't grant these automatically to tables
-- created in the SQL editor, which shows up in the app as "permission denied for table tasks".
-- RLS above still limits each user to their own rows; anon (signed-out) gets no access.
grant usage on schema public to authenticated;
grant select, insert, update, delete
  on table public.tasks, public.projects, public.pages, public.property_defs, public.activity_logs
  to authenticated;

-- ---------------------------------------------------------------------------
-- Kickboxing Dojo
-- ---------------------------------------------------------------------------

-- One row per user: XP, streak, finished lessons, settings (the app's progress object without its log).
create table if not exists public.kickboxing_progress (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

-- One row per finished activity, kept forever. Real columns so history/charts can be queried directly.
-- kind: 'daily-session' | 'timer' | 'lesson'. details holds extra info (lesson id, completed all blocks, ...).
create table if not exists public.workout_logs (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id           text not null,
  performed_on date not null,
  kind         text not null,
  minutes      integer not null default 0,
  rounds       integer not null default 0,
  xp           integer not null default 0,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists workout_logs_user_day_idx on public.workout_logs (user_id, performed_on);

do $$
declare t text;
begin
  foreach t in array array['kickboxing_progress','workout_logs'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%1$s_select_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_insert_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_update_own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s_delete_own" on public.%1$I', t);
    execute format('create policy "%1$s_select_own" on public.%1$I for select to authenticated using (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_insert_own" on public.%1$I for insert to authenticated with check (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_update_own" on public.%1$I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', t);
    execute format('create policy "%1$s_delete_own" on public.%1$I for delete to authenticated using (auth.uid() = user_id)', t);
  end loop;
end $$;

grant select, insert, update, delete
  on table public.kickboxing_progress, public.workout_logs
  to authenticated;
-- ---------------------------------------------------------------------------
-- Exercise library (shared by every user, read-only from the app)
-- ---------------------------------------------------------------------------
-- Add or edit rows here (Table editor) and the app picks them up on next launch, no deploy needed.
-- anim_key must be one of the app's fighter clips (see src/lib/fighterAnimationManifest.ts);
-- an unknown key plays the guard idle. met = effort used for calorie estimates.

create table if not exists public.exercises (
  id             text primary key,
  name           text not null,
  style          text not null default 'conditioning' check (style in ('conditioning', 'calisthenics')),
  focus          text not null check (focus in ('upper', 'legs', 'core', 'cardio')),
  level          smallint not null check (level between 1 and 3),
  anim_key       text not null,
  met            numeric(4,1) not null default 3.8 check (met > 0),
  muscles        text not null default '',
  spoken         text not null default '',
  cues           text[] not null default '{}',
  common_mistake text not null default '',
  sort_order     integer not null default 0,
  is_active      boolean not null default true,
  updated_at     timestamptz not null default now()
);

alter table public.exercises enable row level security;
drop policy if exists "exercises_read_active" on public.exercises;
create policy "exercises_read_active" on public.exercises
  for select to anon, authenticated using (is_active);
grant select on table public.exercises to anon, authenticated;

-- Calories burned per workout (estimate). Null = logged before calories were tracked.
alter table public.workout_logs add column if not exists calories integer check (calories >= 0);

-- Seed / update the exercise library: run supabase/exercises_seed.sql after this file.

-- ---------------------------------------------------------------------------
-- Game Tracker
-- ---------------------------------------------------------------------------
-- One row per game (the app's own object in data: name, playing/finished, platform, dates, rating,
-- hours, notes and the cover found online). Each user sees and changes only their own games.

create table if not exists public.games (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.games enable row level security;
drop policy if exists "games_select_own" on public.games;
drop policy if exists "games_insert_own" on public.games;
drop policy if exists "games_update_own" on public.games;
drop policy if exists "games_delete_own" on public.games;
create policy "games_select_own" on public.games for select to authenticated using ((select auth.uid()) = user_id);
create policy "games_insert_own" on public.games for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "games_update_own" on public.games for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "games_delete_own" on public.games for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.games to authenticated;

-- ---------------------------------------------------------------------------
-- Book Collection
-- ---------------------------------------------------------------------------
-- One row per book (the app's own object in data: title, author, reading/finished, format, dates,
-- rating, pages, notes and the cover found online). Each user sees and changes only their own books.

create table if not exists public.books (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.books enable row level security;
drop policy if exists "books_select_own" on public.books;
drop policy if exists "books_insert_own" on public.books;
drop policy if exists "books_update_own" on public.books;
drop policy if exists "books_delete_own" on public.books;
create policy "books_select_own" on public.books for select to authenticated using ((select auth.uid()) = user_id);
create policy "books_insert_own" on public.books for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "books_update_own" on public.books for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "books_delete_own" on public.books for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.books to authenticated;

-- ---------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------
-- One row per saved link (the app's own object in data: address, name, platform such as YouTube
-- or Facebook, kind, picture, note, favourite and how often it was opened). Each user sees and
-- changes only their own links. supabase/links.sql adds this to a database made before it.

create table if not exists public.links (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id         text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.links enable row level security;
drop policy if exists "links_select_own" on public.links;
drop policy if exists "links_insert_own" on public.links;
drop policy if exists "links_update_own" on public.links;
drop policy if exists "links_delete_own" on public.links;
create policy "links_select_own" on public.links for select to authenticated using ((select auth.uid()) = user_id);
create policy "links_insert_own" on public.links for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "links_update_own" on public.links for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "links_delete_own" on public.links for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on table public.links to authenticated;

-- ---------------------------------------------------------------------------
-- App access (admin + which apps each account may use)
-- ---------------------------------------------------------------------------
-- One row per account. The admin can use every app and picks, on the home screen's "Users" card,
-- which apps everyone else may use. The database enforces it: every table of an app below only
-- lets an account read or change its rows while that account has the app. Rows are never deleted
-- when an app is switched off; they come back when it is switched on again.
--
-- New sign-ups get Tasks only here; app_requests.sql (run after this file) changes that to Tasks,
-- Games, Books and Links and lets people ask for the rest. There is no admin until the owner sets one, once, here:
--      update public.app_access set role = 'admin' where email = 'you@example.com';
-- (The app has no way to make someone admin, and nobody can change their own access.)
-- Keep this section after every app's tables: it replaces their row rules.

create table if not exists public.app_access (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text,
  role       text not null default 'user' check (role in ('admin', 'user')),
  apps       text[] not null default array['tasks']::text[]
             check (apps <@ array['tasks', 'kickboxing', 'games', 'books', 'songs', 'links']::text[]),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- New Songs ('songs') and Links ('links') were added later: widen the list on databases made before them.
alter table public.app_access drop constraint if exists app_access_apps_check;
alter table public.app_access add constraint app_access_apps_check
  check (apps <@ array['tasks', 'kickboxing', 'games', 'books', 'songs', 'links']::text[]);

alter table public.app_access enable row level security;

-- True when the signed-in account may use this app (the admin may use all of them).
create or replace function public.has_app(p_app text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.app_access a
    where a.user_id = (select auth.uid()) and (a.role = 'admin' or p_app = any (a.apps)));
$$;

create or replace function public.is_app_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.app_access a where a.user_id = (select auth.uid()) and a.role = 'admin');
$$;

-- For server-side code (Telegram bot): may this account use this app?
create or replace function public.user_has_app(p_user uuid, p_app text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.app_access a
    where a.user_id = p_user and (a.role = 'admin' or p_app = any (a.apps)));
$$;

revoke execute on function public.has_app(text), public.is_app_admin(), public.user_has_app(uuid, text)
  from public, anon;
grant execute on function public.has_app(text), public.is_app_admin() to authenticated;
revoke execute on function public.user_has_app(uuid, text) from authenticated;

-- Everyone sees their own row; the admin sees everyone's and may change which apps they have.
drop policy if exists "app_access_select" on public.app_access;
drop policy if exists "app_access_update_admin" on public.app_access;
create policy "app_access_select" on public.app_access for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_app_admin()));
create policy "app_access_update_admin" on public.app_access for update to authenticated
  using ((select public.is_app_admin())) with check ((select public.is_app_admin()));

-- Only the list of apps can be changed from the app; role, email and account can't.
revoke all on table public.app_access from anon, authenticated;
grant select on table public.app_access to authenticated;
grant update (apps) on table public.app_access to authenticated;

create or replace function public.app_access_touch()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists app_access_touch on public.app_access;
create trigger app_access_touch before update on public.app_access
  for each row execute function public.app_access_touch();

-- A row for every new account (Tasks only), and the email kept current.
create or replace function public.app_access_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.app_access (user_id, email) values (new.id, new.email)
  on conflict (user_id) do nothing;
  return new;
end $$;

create or replace function public.app_access_email_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.app_access set email = new.email where user_id = new.id;
  return new;
end $$;

revoke execute on function public.app_access_new_user(), public.app_access_email_changed()
  from public, anon, authenticated;

drop trigger if exists app_access_on_signup on auth.users;
create trigger app_access_on_signup after insert on auth.users
  for each row execute function public.app_access_new_user();
drop trigger if exists app_access_on_email_change on auth.users;
create trigger app_access_on_email_change after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.app_access_email_changed();

-- Accounts made before this section get a row too (Tasks only).
insert into public.app_access (user_id, email, created_at)
select id, email, created_at from auth.users
on conflict (user_id) do nothing;

-- Each app's tables: own rows only, and only while the account has that app.
do $$
declare
  r record;
  v_check text;
begin
  for r in
    select * from (values
      ('tasks', 'tasks'), ('projects', 'tasks'), ('pages', 'tasks'),
      ('property_defs', 'tasks'), ('activity_logs', 'tasks'),
      ('kickboxing_progress', 'kickboxing'), ('workout_logs', 'kickboxing'),
      ('games', 'games'), ('books', 'books'), ('links', 'links')
    ) as t(tbl, app)
  loop
    v_check := format('(select auth.uid()) = user_id and (select public.has_app(%L))', r.app);
    execute format('drop policy if exists "%1$s_select_own" on public.%1$I', r.tbl);
    execute format('drop policy if exists "%1$s_insert_own" on public.%1$I', r.tbl);
    execute format('drop policy if exists "%1$s_update_own" on public.%1$I', r.tbl);
    execute format('drop policy if exists "%1$s_delete_own" on public.%1$I', r.tbl);
    execute format('create policy "%1$s_select_own" on public.%1$I for select to authenticated using (%2$s)', r.tbl, v_check);
    execute format('create policy "%1$s_insert_own" on public.%1$I for insert to authenticated with check (%2$s)', r.tbl, v_check);
    execute format('create policy "%1$s_update_own" on public.%1$I for update to authenticated using (%2$s) with check (%2$s)', r.tbl, v_check);
    execute format('create policy "%1$s_delete_own" on public.%1$I for delete to authenticated using (%2$s)', r.tbl, v_check);
  end loop;
end $$;

-- When each task and project was last edited, for changes made on the server (also on its own in edit_times.sql).
-- The app writes data.updatedAt with every edit, so the newer of two devices' edits wins. The
-- Telegram bot changes tasks inside the database without it; this fills it in for those.
create or replace function public.stamp_edit_time() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data is distinct from old.data
     and (new.data->>'updatedAt') is not distinct from (old.data->>'updatedAt') then
    new.data := new.data || jsonb_build_object(
      'updatedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  end if;
  return new;
end $$;
revoke all on function public.stamp_edit_time() from public;

drop trigger if exists stamp_edit_time on public.tasks;
create trigger stamp_edit_time before update on public.tasks
  for each row execute function public.stamp_edit_time();

drop trigger if exists stamp_edit_time on public.projects;
create trigger stamp_edit_time before update on public.projects
  for each row execute function public.stamp_edit_time();
