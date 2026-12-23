-- Tests for supabase/free_games.sql on plain Postgres (see scripts/test-sql.sh).
-- Each block raises an exception when a check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

delete from vault.decrypted_secrets;
select vault.create_secret('refresh-secret', 'ufc_refresh_secret');
select vault.create_secret('bot-token', 'telegram_bot_token');

-- Two accounts with Telegram linked: one with Game Tracker and alerts on, one without Game Tracker.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'gamer@example.com'),
  ('00000000-0000-0000-0000-0000000000f2', 'notgames@example.com');
insert into public.app_access (user_id, role, apps) values
  ('00000000-0000-0000-0000-0000000000f1', 'user', array['tasks', 'games']),
  ('00000000-0000-0000-0000-0000000000f2', 'user', array['tasks'])
on conflict (user_id) do update set role = excluded.role, apps = excluded.apps;
insert into public.telegram_settings (user_id, chat_id, timezone) values
  ('00000000-0000-0000-0000-0000000000f1', '111', 'Asia/Colombo'),
  ('00000000-0000-0000-0000-0000000000f2', '222', 'UTC')
on conflict (user_id) do update set chat_id = excluded.chat_id, enabled = true;

create or replace function pg_temp.offer(p_store text, p_title text, p_start text, p_days_left int)
returns jsonb language sql as $$
  select jsonb_build_object(
    'key', p_store || ':' || lower(regexp_replace(p_title, '[^a-zA-Z0-9]+', '-', 'g')) || ':' || p_start,
    'store', p_store, 'title', p_title, 'url', 'https://store.example/' || lower(p_title),
    'startsAt', p_start || 'T16:00:00Z',
    'endsAt', to_char((now() + make_interval(days => p_days_left)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
$$;

create or replace function pg_temp.sent_to(p_chat text) returns integer language sql as $$
  select count(*)::int from net.sent where body->>'chat_id' = p_chat
$$;

-- 1) A wrong secret saves nothing.
do $$ begin
  begin
    perform public.free_games_save('wrong', jsonb_build_array(pg_temp.offer('epic', 'Hades', '2026-12-18', 3)));
    raise exception '1: wrong secret was accepted';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.free_game_offers) then raise exception '1: rows saved'; end if;
end $$;

-- 2) The switch: needs Game Tracker; turning it on for the first account.
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', true);
  begin
    perform public.free_games_set_my_alerts(true);
    raise exception '2: account without Game Tracker turned alerts on';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  perform public.free_games_set_my_alerts(true);
  if not (public.free_games_my_alerts()->>'on')::boolean then raise exception '2: switch not on'; end if;
  if not (public.free_games_my_alerts()->>'linked')::boolean then raise exception '2: not linked'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
-- Even if the second account were on the list, it has no Game Tracker, so it gets nothing.
insert into public.free_game_alert_users (user_id) values ('00000000-0000-0000-0000-0000000000f2');

-- 3) A first run saves the games and sends ONE message listing both.
do $$ declare r jsonb; begin
  r := public.free_games_save('refresh-secret', jsonb_build_array(
         pg_temp.offer('epic', 'Hades', '2026-12-18', 3), pg_temp.offer('steam', 'Celeste', '2026-12-20', 5)));
  if (r->>'saved')::int <> 2 or (r->>'new')::int <> 2 or (r->>'sent')::int <> 1 then raise exception '3: got %', r; end if;
  if pg_temp.sent_to('111') <> 1 then raise exception '3: expected one message to the gamer'; end if;
  if pg_temp.sent_to('222') <> 0 then raise exception '3: account without Game Tracker got a message'; end if;
  if (select body->>'text' from net.sent where body->>'chat_id' = '111') not like '%2 games just went free%' then
    raise exception '3: message text: %', (select body->>'text' from net.sent where body->>'chat_id' = '111');
  end if;
  if (select body->>'text' from net.sent where body->>'chat_id' = '111') not like '%Free until%' then
    raise exception '3: no end time in the message';
  end if;
end $$;

-- 4) The next runs while the games stay free send nothing (no daily nagging).
do $$ declare r jsonb; begin
  r := public.free_games_save('refresh-secret', jsonb_build_array(
         pg_temp.offer('epic', 'Hades', '2026-12-18', 3), pg_temp.offer('steam', 'Celeste', '2026-12-20', 5)));
  r := public.free_games_save('refresh-secret', jsonb_build_array(
         pg_temp.offer('epic', 'Hades', '2026-12-18', 2), pg_temp.offer('steam', 'Celeste', '2026-12-20', 4)));
  if (r->>'new')::int <> 0 or (r->>'sent')::int <> 0 then raise exception '4: got %', r; end if;
  if pg_temp.sent_to('111') <> 1 then raise exception '4: sent again'; end if;
end $$;

-- 5) The same game with another start time in the same free period (the other source) isn't sent again;
--    a game new in this run is sent alone.
do $$ declare r jsonb; begin
  r := public.free_games_save('refresh-secret', jsonb_build_array(
         pg_temp.offer('epic', 'Hades', '2026-12-19', 2), pg_temp.offer('gog', 'Shadow', '2026-12-23', 1)));
  if (r->>'new')::int <> 1 or (r->>'sent')::int <> 1 then raise exception '5: got %', r; end if;
  if pg_temp.sent_to('111') <> 2 then raise exception '5: expected a second message'; end if;
  if (select body->>'text' from net.sent where body->>'chat_id' = '111' order by id desc limit 1) like '%Hades%' then
    raise exception '5: Hades sent twice in one free period';
  end if;
  if (select body->>'text' from net.sent where body->>'chat_id' = '111' order by id desc limit 1) not like '%A game just went free%' then
    raise exception '5: single-game wording';
  end if;
end $$;

-- 6) The same game given away again weeks later is sent again.
update public.free_game_offers set last_seen_at = now() - interval '20 days', first_seen_at = now() - interval '25 days'
where store = 'epic';
do $$ declare r jsonb; begin
  r := public.free_games_save('refresh-secret', jsonb_build_array(pg_temp.offer('epic', 'Hades', '2027-02-05', 7)));
  if (r->>'new')::int <> 1 or (r->>'sent')::int <> 1 then raise exception '6: got %', r; end if;
  if pg_temp.sent_to('111') <> 3 then raise exception '6: new giveaway not sent'; end if;
end $$;

-- 7) Turning alerts off stops them; bad rows are skipped; old offers are cleared after 30 days.
update public.free_game_offers set last_seen_at = now() - interval '40 days';
do $$ declare r jsonb; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);
  perform public.free_games_set_my_alerts(false);
  perform set_config('request.jwt.claim.sub', '', true);
  r := public.free_games_save('refresh-secret', jsonb_build_array(
         pg_temp.offer('steam', 'Brand New', '2027-02-06', 3),
         jsonb_build_object('key', 'steam:bad:open', 'store', 'steam', 'title', 'Bad', 'url', 'javascript:alert(1)')));
  if (r->>'saved')::int <> 1 or (r->>'sent')::int <> 0 then raise exception '7: got %', r; end if;
  if pg_temp.sent_to('111') <> 3 then raise exception '7: sent after alerts were turned off'; end if;
  if (select count(*) from public.free_game_offers) <> 1 then raise exception '7: old offers not cleared'; end if;
end $$;

select 'free games: all checks passed';

-- Leave the shared tables as the later tests expect them.
delete from public.free_game_alert_users;
delete from public.free_game_offers;
delete from public.telegram_sent where key like 'freegame:%';
delete from public.telegram_settings where user_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
delete from public.app_access where user_id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000f2');
delete from net.sent;
delete from vault.decrypted_secrets;
