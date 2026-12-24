-- Tests for supabase/wallpaper_feed.sql on plain Postgres (see scripts/test-sql.sh). Rolled back at the end.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
begin;
create temp table t as select (select user_id from public.wallpaper_owner) as me, (now() at time zone 'Asia/Colombo')::date as today,
  (select u.id from auth.users u where u.id <> (select user_id from public.wallpaper_owner) limit 1) as other;
grant select on t to anon, authenticated;
delete from public.tasks; delete from public.activity_logs; delete from public.workout_logs; delete from public.kickboxing_progress;
delete from public.games; delete from public.books; delete from public.free_game_offers;
delete from vault.decrypted_secrets where name = 'wallpaper_secret';

insert into public.tasks (user_id, id, data)
select me, v.id, jsonb_build_object('title', v.title, 'dueDate', (today + v.off)::text, 'dueTime', v.at, 'isCompleted', v.done, 'priority', 2, 'durationMinutes', 30, 'description', 'private note')
from t, (values ('1', 'Second', 0, '16:00', false), ('2', 'First', 0, '08:00', true), ('3', 'No time', 0, null, false),
  ('4', 'Late', -2, null, false), ('5', 'Late but done', -2, null, true), ('6', 'Next day', 1, null, false)) v(id, title, off, at, done);
insert into public.tasks (user_id, id, data) select other, 'x', jsonb_build_object('title', 'Not mine', 'dueDate', today::text, 'isCompleted', false) from t;
insert into public.activity_logs (user_id, id, data)
select me, '1', jsonb_build_object('actionType', 'FOCUS_SESSION', 'createdAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'metadata', jsonb_build_object('minutesSpent', 25)) from t;
insert into public.workout_logs (user_id, id, performed_on, kind, minutes, rounds, calories)
select me, v.id, today - v.ago, v.kind, v.minutes, 3, v.kcal from t, (values ('a', 0, 'daily-session', 30, 300), ('b', 0, 'lesson', 10, null),
  ('c', 1, 'timer', 20, 200), ('d', 3, 'timer', 20, 200)) v(id, ago, kind, minutes, kcal);
insert into public.books (user_id, id, data) select me, v.id, v.data from t, (values ('1', '{"title":"Dune","status":"reading","updatedAt":"2026-01-01"}'::jsonb)) v(id, data);
insert into public.games (user_id, id, data) select me, v.id, v.data from t, (values ('1', '{"status":"playing"}'::jsonb), ('2', '{"status":"finished"}'::jsonb)) v(id, data);

-- 1) Closed until a long enough secret is saved, and to every wrong one.
set local role anon;
do $$ begin
  begin perform public.wallpaper_feed(null); raise exception '1: open with no secret saved';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select vault.create_secret('short', 'wallpaper_secret');
set local role anon;
do $$ begin
  begin perform public.wallpaper_feed('short'); raise exception '1: a short secret works';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from vault.decrypted_secrets where name = 'wallpaper_secret';
select vault.create_secret(repeat('s', 64), 'wallpaper_secret');
set local role anon;
do $$ begin
  begin perform public.wallpaper_feed(repeat('x', 64)); raise exception '1: a wrong secret works';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.wallpaper_owner; raise exception '1: the owner can be read';
  exception when insufficient_privilege then null; end;
end $$;

-- 2) The right secret: this account's numbers only.
do $$ declare f jsonb; begin
  f := public.wallpaper_feed(repeat('s', 64));
  if f->'tasks'->0->>'title' <> 'First' or f->'tasks'->1->>'title' <> 'Second' or f->'tasks'->2->>'title' <> 'No time' then raise exception '2: order %', f->'tasks'; end if;
  if not (f @> '{"tasksDone": 1, "tasksTotal": 3, "overdue": 1, "tomorrow": ["Next day"], "focusToday": 25, "freeGames": 0,
                 "games": {"playing": 1, "finished": 1}, "books": {"reading": "Dune", "finishedThisYear": 0}}') then raise exception '2: wrong %', f; end if;
  if f::text ~ 'Not mine|private note' then raise exception '2: leaks %', f; end if;
  -- 300 stored + 10 min lesson: 10 * 4 * 3.5 * 70 / 200 = 49. Today and yesterday, then a gap.
  if not (f->'training' @> '{"streak": 2, "kcalToday": 349, "minutesToday": 40, "roundsToday": 6}') then raise exception '2: training %', f->'training'; end if;
  if f->'body' <> 'null' then raise exception '2: body without band_data.sql %', f->'body'; end if;
  if jsonb_array_length(f->'training'->'week') <> 7 or jsonb_array_length(f->'training'->'weeks') <> 12 or jsonb_array_length(f->'focusDays') <> 30 then raise exception '2: lengths %', f; end if;
end $$;
reset role;

-- 3) A signed-in account can't call it, and an empty account still answers.
set local role authenticated;
do $$ begin
  begin perform public.wallpaper_feed(repeat('s', 64)); raise exception '3: signed-in accounts can call it';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
delete from public.tasks; delete from public.activity_logs; delete from public.workout_logs; delete from public.games; delete from public.books;
do $$ declare f jsonb := public.wallpaper_feed(repeat('s', 64)); begin
  if not (f @> '{"tasks": [], "tasksTotal": 0, "focusToday": 0, "training": {"streak": 0, "kcalToday": 0}}') then raise exception '3: empty %', f; end if;
end $$;
rollback;
select 'wallpaper feed: ok';
