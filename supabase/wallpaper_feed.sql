-- The Horizon desktop wallpaper's read-only feed (/api/wallpaper).
-- Run once in the Supabase SQL editor (safe to run again), after schema.sql and free_games.sql.
--
-- public.wallpaper_feed(secret) returns one small JSON summary for the one account pinned below.
-- It only reads. The route calls it with the publishable key and the wallpaper's secret, so neither the route
-- nor the PC holds a database key. Notes, task descriptions and ids are never returned.
--
-- Then save the secret (use the output of: openssl rand -hex 32):
--   select vault.create_secret('<64 random characters>', 'wallpaper_secret');
-- To cut off a lost PC, save a new one: only the newest counts.

-- Whose data it shows: pinned once, so a later change in app_access never points it at someone else.
create table if not exists public.wallpaper_owner (
  only_row boolean primary key default true check (only_row),
  user_id  uuid not null references auth.users(id) on delete cascade
);
alter table public.wallpaper_owner enable row level security;
revoke all on table public.wallpaper_owner from anon, authenticated;

do $$ begin
  if not exists (select 1 from public.wallpaper_owner) then
    if (select count(*) from public.app_access where role = 'admin') <> 1 then
      raise exception 'The wallpaper needs exactly one admin in public.app_access to pin as its owner';
    end if;
    insert into public.wallpaper_owner (user_id) select user_id from public.app_access where role = 'admin';
  end if;
end $$;

create or replace function public.wallpaper_feed(p_secret text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  c_tz     constant text := 'Asia/Colombo';
  v_secret text;
  v_user   uuid;
  v_today  date := (now() at time zone c_tz)::date;
  v_weight numeric;
  v_band   jsonb := '[]';
  v_body   jsonb;
  v_sessions jsonb;
  v_streak integer;
  v_out    jsonb;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name = 'wallpaper_secret' order by created_at desc limit 1;
  -- Comparing hashes keeps the time taken from hinting at how much of a guess was right.
  if v_secret is null or length(v_secret) < 32 or p_secret is null
     or sha256(convert_to(p_secret, 'UTF8')) <> sha256(convert_to(v_secret, 'UTF8')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select user_id into v_user from public.wallpaper_owner;
  if v_user is null then raise exception 'No owner is pinned'; end if;

  select case when (data->>'bodyWeightKg') ~ '^\d+(\.\d+)?$' then least(250, greatest(30, (data->>'bodyWeightKg')::numeric)) end
  into v_weight from public.kickboxing_progress where user_id = v_user;
  v_weight := coalesce(v_weight, 70);

  -- Workouts from the band, once band_data.sql has been run; the feed works without it.
  if to_regclass('public.band_workouts') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('start', started_at, 'end', ended_at, 'minutes', minutes, 'kcal', kcal)), '[]'::jsonb)
    into v_band from public.band_workouts where user_id = v_user;
  end if;

  -- Steps and average heart rate. Null for a day without a number, which isn't the same as 0.
  if to_regclass('public.band_days') is not null then
    select jsonb_build_object(
      'stepsToday', max(b.steps) filter (where g.d::date = v_today),
      'heartToday', max(b.avg_hr) filter (where g.d::date = v_today),
      -- Monday to Sunday of this week.
      'stepsWeek', jsonb_agg(case when g.d::date <= v_today then b.steps end order by g.d))
    into v_body
    from generate_series(date_trunc('week', v_today::timestamp), date_trunc('week', v_today::timestamp) + interval '6 days', interval '1 day') g(d)
    left join public.band_days b on b.user_id = v_user and b.day = g.d::date;
  end if;

  -- Every training session once. When the band recorded the same time as a workout done in the app, the band's
  -- measured calories and minutes count and the app's estimate doesn't (its rounds still do).
  with band as (
    select * from jsonb_to_recordset(v_band) as b(start timestamptz, "end" timestamptz, minutes integer, kcal integer)
  ), app as (
    -- Same estimate as src/lib/calories.ts for workouts logged before calories were stored.
    select w.performed_on as d, w.minutes, w.rounds, coalesce((w.details->>'backfilled')::boolean, false) as backfilled,
           coalesce(w.calories, round(w.minutes * (case w.kind when 'timer' then 6.0 when 'lesson' then 4.0 else 5.0 end) * 3.5 * v_weight / 200)) as kcal,
           w.created_at - make_interval(mins => w.minutes) as start, w.created_at as "end"
    from public.workout_logs w where w.user_id = v_user and w.performed_on <= v_today
  ), sessions as (
    select a.d, a.rounds, a.backfilled, case when m.measured then 0 else a.minutes end as minutes, case when m.measured then 0 else a.kcal end as kcal
    from app a cross join lateral (
      select exists (select 1 from band b where b.kcal is not null and b.start < a."end" and b."end" > a.start) as measured) m
    union all
    select (b.start at time zone c_tz)::date, 0, false, b.minutes, coalesce(b.kcal, round(b.minutes * 5.0 * 3.5 * v_weight / 200))
    from band b
    where (b.start at time zone c_tz)::date <= v_today
      -- Without measured calories the app's own entry is the better one.
      and (b.kcal is not null or not exists (select 1 from app a where b.start < a."end" and b."end" > a.start))
  )
  select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) into v_sessions from sessions s;

  -- Days in a row with any training, ending today, or yesterday when today has none yet.
  with days as (
    select distinct d from jsonb_to_recordset(v_sessions) as s(d date, backfilled boolean) where not backfilled
  ), runs as (
    select d, d + (row_number() over (order by d desc))::integer as run from days
  )
  select count(*) into v_streak from runs
  where run = (select run from runs order by d desc limit 1) and (select max(d) from days) >= v_today - 1;

  with tasks as (
    select left(data->>'title', 80) as title, data->>'dueDate' as due,
           case when data->>'dueTime' ~ '^\d\d:\d\d$' then data->>'dueTime' end as at,
           case when data->>'durationMinutes' ~ '^\d{1,4}$' then (data->>'durationMinutes')::integer end as minutes,
           coalesce((data->>'isCompleted')::boolean, false) as done,
           case when data->>'priority' ~ '^[1-4]$' then (data->>'priority')::integer else 4 end as priority
    from public.tasks where user_id = v_user
  ), focus as (
    select ((data->>'createdAt')::timestamptz at time zone c_tz)::date as d,
           sum(case when data->'metadata'->>'minutesSpent' ~ '^\d+(\.\d+)?$' then (data->'metadata'->>'minutesSpent')::numeric else 0 end) as minutes
    from public.activity_logs
    where user_id = v_user and data->>'actionType' = 'FOCUS_SESSION' and data->>'createdAt' ~ '^\d{4}-\d\d-\d\dT'
      and updated_at > now() - interval '60 days'
    group by 1
  ), training as (
    select d, sum(minutes) as minutes, sum(rounds) as rounds, sum(kcal)::integer as kcal
    from jsonb_to_recordset(v_sessions) as s(d date, minutes integer, rounds integer, kcal numeric)
    where d >= v_today - 90
    group by 1
  )
  select jsonb_build_object(
    'version', 1,
    'asOf', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'today', v_today,
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'time', at, 'minutes', minutes, 'done', done) order by at nulls last, priority, title), '[]'::jsonb)
              from (select * from tasks where due = v_today::text order by at nulls last, priority, title limit 12) t),
    'tasksDone', (select count(*) from tasks where due = v_today::text and done),
    'tasksTotal', (select count(*) from tasks where due = v_today::text),
    'overdue', (select count(*) from tasks where due < v_today::text and not done),
    'tomorrow', (select coalesce(jsonb_agg(title order by at nulls last, priority, title), '[]'::jsonb)
                 from (select * from tasks where due = (v_today + 1)::text and not done order by at nulls last, priority, title limit 3) t),
    'focusToday', coalesce((select minutes from focus where d = v_today), 0)::integer,
    'focusDays', (select jsonb_agg(coalesce(f.minutes, 0)::integer order by g.d)
                  from generate_series(v_today - 29, v_today, interval '1 day') g(d) left join focus f on f.d = g.d::date),
    'training', jsonb_build_object(
      'streak', v_streak,
      'kcalToday', coalesce((select kcal from training where d = v_today), 0),
      'minutesToday', coalesce((select minutes from training where d = v_today), 0),
      'roundsToday', coalesce((select rounds from training where d = v_today), 0),
      -- Monday to Sunday of this week; days still to come are null.
      'week', (select jsonb_agg(case when g.d::date > v_today then null else coalesce(t.kcal, 0) end order by g.d)
               from generate_series(date_trunc('week', v_today::timestamp), date_trunc('week', v_today::timestamp) + interval '6 days', interval '1 day') g(d)
               left join training t on t.d = g.d::date),
      'weeks', (select jsonb_agg((select coalesce(sum(kcal), 0) from training where d >= w.s::date and d < w.s::date + 7) order by w.s)
                from generate_series(date_trunc('week', v_today::timestamp) - interval '77 days', date_trunc('week', v_today::timestamp), interval '7 days') w(s))),
    'body', v_body,
    'games', (select jsonb_build_object(
                'playing', count(*) filter (where data->>'status' = 'playing'),
                'finished', count(*) filter (where data->>'status' = 'finished')) from public.games where user_id = v_user),
    'freeGames', (select count(distinct alert_key) from public.free_game_offers
                  where last_seen_at > now() - interval '7 days' and (starts_at is null or starts_at <= now()) and ends_at > now()),
    'books', (select jsonb_build_object(
                'reading', (select left(data->>'title', 60) from public.books where user_id = v_user and data->>'status' = 'reading' order by data->>'updatedAt' desc limit 1),
                'finishedThisYear', count(*) filter (where data->>'status' = 'finished' and left(data->>'finishedOn', 4) = extract(year from v_today)::text))
              from public.books where user_id = v_user)
  ) into v_out;
  return v_out;
end $$;

-- The secret check guards it; signed-in accounts have no use for it.
revoke execute on function public.wallpaper_feed(text) from public, authenticated;
grant execute on function public.wallpaper_feed(text) to anon;
