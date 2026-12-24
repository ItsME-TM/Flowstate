-- Tests for supabase/band_data.sql, and for the band's part of wallpaper_feed.sql, on plain Postgres
-- (see scripts/test-sql.sh). Rolled back at the end.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create temp table t as select (select user_id from public.wallpaper_owner) as me, (now() at time zone 'Asia/Colombo')::date as today;
-- Noon in Colombo, some days ago.
create function pg_temp.noon(ago integer) returns timestamptz language sql as $$ select ((select today from t) - ago + time '12:00') at time zone 'Asia/Colombo' $$;
create function pg_temp.workout(at timestamptz, mins integer, kcal integer) returns jsonb language sql as $$
  select jsonb_build_object('start', at, 'end', at + make_interval(mins => mins), 'name', 'Run', 'minutes', mins, 'kcal', kcal) $$;
delete from public.workout_logs; delete from public.kickboxing_progress;
delete from vault.decrypted_secrets where name in ('band_secret', 'wallpaper_secret');
select vault.create_secret(repeat('w', 64), 'wallpaper_secret');

-- 1) Closed with no secret, to a wrong one, to the wallpaper's one and to signed-in accounts; tables can't be read.
set local role anon;
do $$ begin
  begin perform public.band_ingest(repeat('b', 64), '[]', '[]'); raise exception '1: open with no secret saved';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select vault.create_secret(repeat('b', 64), 'band_secret');
set local role anon;
do $$ begin
  begin perform public.band_ingest(null, '[]', '[]'); raise exception '1: open without a secret';
  exception when insufficient_privilege then null; end;
  begin perform public.band_ingest(repeat('w', 64), '[]', '[]'); raise exception '1: the wallpaper''s secret works';
  exception when insufficient_privilege then null; end;
  begin perform public.wallpaper_feed(repeat('b', 64)); raise exception '1: the band''s secret reads the feed';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.band_workouts; raise exception '1: workouts can be read';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.band_days; raise exception '1: days can be read';
  exception when insufficient_privilege then null; end;
end $$;
set local role authenticated;
do $$ begin
  begin perform public.band_ingest(repeat('b', 64), '[]', '[]'); raise exception '1: signed-in accounts can call it';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.band_workouts; raise exception '1: signed-in accounts can read workouts';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 2) Sending the same thing again updates it; a day cut short or a missing number never lowers what is there.
do $$ declare r jsonb; d date := (select today from t); begin
  r := public.band_ingest(repeat('b', 64), jsonb_build_array(pg_temp.workout(pg_temp.noon(0), 30, 250)), jsonb_build_array(
    jsonb_build_object('day', d, 'steps', 4000, 'avgHr', 60), jsonb_build_object('day', d - 7, 'steps', 8000, 'avgHr', 70, 'avgSpo2', 97.5)));
  if r <> '{"workouts": 1, "days": 2}' then raise exception '2: answer %', r; end if;
  perform public.band_ingest(repeat('b', 64), jsonb_build_array(pg_temp.workout(pg_temp.noon(0), 30, 300)), jsonb_build_array(
    jsonb_build_object('day', d, 'steps', 9000, 'avgHr', 65, 'avgSpo2', 96, 'sleepMinutes', 450), jsonb_build_object('day', d - 7, 'steps', 100, 'avgHr', 99, 'avgSpo2', 90)));
  perform public.band_ingest(repeat('b', 64), jsonb_build_array(pg_temp.workout(pg_temp.noon(0), 30, null)), '[]');
  if (select array_agg(kcal) from public.band_workouts) <> array[300] then raise exception '2: workouts'; end if;
  if (select array_agg((b.user_id = t.me, day, steps, avg_hr, avg_spo2, sleep_minutes)::text order by day) from public.band_days b, t)
     <> array[(true, d - 7, 8000, 70, 97.5, null::integer)::text, (true, d, 9000, 65, 96.0, 450)::text] then raise exception '2: days'; end if;
end $$;

-- 3) The wallpaper counts each session once.
insert into public.workout_logs (user_id, id, performed_on, kind, minutes, rounds, calories, created_at)
select me, v.id, today - v.ago, 'timer', 20, 3, v.kcal, pg_temp.noon(v.ago) + v.after from t, (values
  ('same time as the band', 0, 200, interval '25 minutes'), ('later the same day', 0, 100, interval '5 hours'),
  ('band has no calories', 2, 150, interval '25 minutes')) v(id, ago, kcal, after);
do $$ declare f jsonb; begin
  perform public.band_ingest(repeat('b', 64), jsonb_build_array(pg_temp.workout(pg_temp.noon(1), 40, 400), pg_temp.workout(pg_temp.noon(2), 30, null),
    pg_temp.workout(pg_temp.noon(3), 20, null), pg_temp.workout(pg_temp.noon(-1), 20, 999)), '[]');
  f := public.wallpaper_feed(repeat('w', 64))->'training';
  -- Today: the band's 300 and 30 min, plus the later 100 and 20 min; rounds of both app workouts. Yesterday to 3 days ago make the streak.
  if not (f @> '{"streak": 4, "kcalToday": 400, "minutesToday": 50, "roundsToday": 6}') then raise exception '3: %', f; end if;
  -- 400 today + 400 + the app's 150 + an estimate for 20 minutes (20 * 5 * 3.5 * 70 / 200 = 123); tomorrow's isn't counted.
  if (select sum(x::integer) from jsonb_array_elements_text(f->'weeks') x) <> 1073 then raise exception '3: weeks %', f; end if;
end $$;

-- The wallpaper's steps and heart rate: this account's, for this week; days without a number are null, never 0.
do $$ declare f jsonb; d date := (select today from t); monday date := date_trunc('week', d)::date; begin
  insert into public.band_days (user_id, day, steps, avg_hr) select u.id, d, 55555, 200 from auth.users u, t where u.id <> t.me;
  f := public.wallpaper_feed(repeat('w', 64))->'body';
  if not (f @> '{"stepsToday": 9000, "heartToday": 65}') then raise exception '3: body %', f; end if;
  if jsonb_array_length(f->'stepsWeek') <> 7 or (f->'stepsWeek'->>(d - monday))::integer <> 9000
     or (select count(*) from jsonb_array_elements(f->'stepsWeek') x where x <> 'null') <> 1 then raise exception '3: week %', f; end if;
  delete from public.band_days;
  f := public.wallpaper_feed(repeat('w', 64))->'body';
  if f <> '{"stepsToday": null, "heartToday": null, "stepsWeek": [null, null, null, null, null, null, null]}' then raise exception '3: empty body %', f; end if;
end $$;

-- 4) Broken entries are refused whole.
do $$ begin
  begin perform public.band_ingest(repeat('b', 64), jsonb_build_array(pg_temp.workout(pg_temp.noon(5), 30, -1)), '[]'); raise exception '4: negative calories saved';
  exception when check_violation then null; end;
end $$;
rollback;
select 'band data: ok';
