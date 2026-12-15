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
