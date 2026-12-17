-- Tests for supabase/automation_runs.sql on plain Postgres (see scripts/test-sql.sh).
-- Each block raises an exception when a check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- Two accounts: an admin and a normal user with Telegram linked.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'user@example.com'),
  ('00000000-0000-0000-0000-00000000000c', 'broken@example.com');
update public.app_access set role = 'admin' where email = 'admin@example.com';
select vault.create_secret('bot-token', 'telegram_bot_token');
select vault.create_secret('ufc-secret', 'ufc_refresh_secret');
select vault.create_secret('hook-secret', 'telegram_webhook_secret');
insert into public.telegram_settings (user_id, chat_id, timezone, send_hour) values
  ('00000000-0000-0000-0000-00000000000b', '111', 'UTC', 0);

-- 1) A quiet run logs nothing.
do $$ begin
  if public.automation_run('telegram-reminders') <> 0 then raise exception '1: expected 0 sent'; end if;
  if exists (select 1 from public.automation_runs) then raise exception '1: quiet run was logged'; end if;
end $$;

-- 2) A run that sends something is logged with its count.
insert into public.projects (id, user_id, data) values ('p1', '00000000-0000-0000-0000-00000000000b', '{"name":"Home","telegramReminders":true}');
insert into public.tasks (id, user_id, data) values ('t1', '00000000-0000-0000-0000-00000000000b',
  jsonb_build_object('title', 'Renew licence', 'projectId', 'p1', 'dueDate', to_char(now() at time zone 'UTC', 'YYYY-MM-DD')));
do $$ declare r public.automation_runs; begin
  delete from public.telegram_sent;
  if public.automation_run('telegram-reminders') <> 1 then raise exception '2: expected 1 sent'; end if;
  select * into r from public.automation_runs;
  if r.job <> 'telegram-reminders' or r.status <> 'ok' or r.items <> 1 or r.note not like 'Sent 1 %' then
    raise exception '2: wrong row %', row_to_json(r);
  end if;
end $$;

-- 3) One account's bad setting is logged as a warning with the account's email, and the same problem
--    again soon after counts on the same row instead of adding rows.
insert into public.telegram_settings (user_id, chat_id, timezone, send_hour) values
  ('00000000-0000-0000-0000-00000000000c', '222', 'Not/AZone', 0);
do $$ declare r public.automation_runs; n int; begin
  perform public.automation_run('telegram-reminders');
  perform public.automation_run('telegram-reminders');
  perform public.automation_run('telegram-reminders');
  select count(*) into n from public.automation_runs where status = 'warning';
  if n <> 1 then raise exception '3: expected 1 warning row, got %', n; end if;
  select * into r from public.automation_runs where status = 'warning';
  if r.error not like 'Account broken@example.com: %' or r.repeats <> 3 then raise exception '3: wrong row %', row_to_json(r); end if;
end $$;
delete from public.telegram_settings where user_id = '00000000-0000-0000-0000-00000000000c';

-- 4) A job that fails is logged as an error, and the failure doesn't escape (so the row is kept).
do $$ declare r public.automation_runs; begin
  if public.automation_run('no-such-job') <> -1 then raise exception '4: expected -1'; end if;
  select * into r from public.automation_runs where job = 'no-such-job';
  if r.status <> 'error' or r.error <> 'Unknown job no-such-job' then raise exception '4: wrong row %', row_to_json(r); end if;
end $$;
-- A whole job failing (here: the UFC tables are gone for a moment) rolls back its own work only.
do $$ declare r public.automation_runs; begin
  alter table public.ufc_events rename to ufc_events_away;
  if public.automation_run('ufc-reminders') <> -1 then raise exception '4b: expected -1'; end if;
  alter table public.ufc_events_away rename to ufc_events;
  select * into r from public.automation_runs where job = 'ufc-reminders';
  if r.status <> 'error' or r.error not like '%ufc_events%' then raise exception '4b: wrong row %', row_to_json(r); end if;
end $$;

-- 5) The every-10-seconds bot check logs nothing while the webhook is on.
update public.telegram_bot_state set webhook_url = 'https://example.com/hook', bot_username = 'bot', commands_version = 1;
do $$ declare n int; begin
  select count(*) into n from public.automation_runs;
  if public.automation_run('telegram-poll') <> 0 then raise exception '5: expected 0'; end if;
  if (select count(*) from public.automation_runs) <> n then raise exception '5: poll was logged'; end if;
end $$;

-- 6) Housekeeping copies refused Telegram calls once, and trims old history.
insert into net._http_response (id, status_code, content, timed_out, error_msg, created) values
  (1, 200, '{"ok":true}', false, null, now()),
  (2, 403, '{"ok":false,"error_code":403,"description":"Forbidden: bot was blocked by the user"}', false, null, now()),
  (3, null, null, true, null, now()),
  (4, 500, 'oops', false, null, now() - interval '2 days');
insert into cron.job_run_details (jobid, status, return_message, start_time, end_time) values
  (1, 'succeeded', '1 row', now() - interval '8 days', now() - interval '8 days'),
  (1, 'succeeded', '1 row', now() - interval '1 hour', now() - interval '1 hour');
insert into public.automation_runs (job, status, started_at) values ('old-job', 'ok', now() - interval '31 days');
do $$ declare n int; begin
  if public.automation_run('housekeeping') <> 2 then raise exception '6: expected 2 copied'; end if;
  if public.automation_run('housekeeping') <> 0 then raise exception '6: copied twice'; end if;
  if not exists (select 1 from public.automation_runs where job = 'telegram-send' and error = 'Telegram answered 403: Forbidden: bot was blocked by the user') then
    raise exception '6: 403 not copied';
  end if;
  if not exists (select 1 from public.automation_runs where job = 'telegram-send' and error = 'Telegram didn''t answer in time') then
    raise exception '6: time-out not copied';
  end if;
  select count(*) into n from cron.job_run_details;
  if n <> 1 then raise exception '6: cron history not trimmed (% rows)', n; end if;
  if exists (select 1 from public.automation_runs where job = 'old-job') then raise exception '6: old log row kept'; end if;
  if not exists (select 1 from public.automation_runs where job = 'housekeeping' and items = 2) then raise exception '6: housekeeping run not logged'; end if;
end $$;

-- 7) The GitHub UFC refresh logs only with the right secret.
do $$ begin
  begin
    perform public.ufc_log_refresh('wrong', true, 3, 'x');
    raise exception '7: wrong secret was accepted';
  exception when insufficient_privilege then null;
  end;
  perform public.ufc_log_refresh('ufc-secret', true, 8, 'Saved 8 events');
  perform public.ufc_log_refresh('ufc-secret', false, null, null, 'Couldn''t read UFC''s events page');
  if (select count(*) from public.automation_runs where job = 'ufc-refresh') <> 2 then raise exception '7: expected 2 rows'; end if;
end $$;

-- 8) A Telegram webhook message that fails is logged, and the webhook still answers 0.
create or replace function public.telegram_handle_update(u jsonb) returns integer language plpgsql as $$
begin raise exception 'boom'; end $$;
do $$ begin
  if public.telegram_webhook('hook-secret', '{"update_id": 999999999999}') <> 0 then raise exception '8: expected 0'; end if;
  if not exists (select 1 from public.automation_runs where job = 'telegram-webhook' and error = 'Bot message 999999999999 failed: boom') then
    raise exception '8: not logged';
  end if;
end $$;

-- 9) Only the admin can read the log; others and signed-out visitors can't, or run the jobs.
grant usage on schema public to anon, authenticated;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  if exists (select 1 from public.automation_runs) then raise exception '9: user can read the log'; end if;
  begin
    perform public.automation_overview();
    raise exception '9: user can read the overview';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.automation_run('housekeeping');
    raise exception '9: user can run a job';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.automation_runs (job, status) values ('x', 'ok');
    raise exception '9: user can write the log';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare o jsonb; begin
  if (select count(*) from public.automation_runs) = 0 then raise exception '9: admin cannot read the log'; end if;
  o := public.automation_overview();
  if jsonb_array_length(o->'cron') <> 4 then raise exception '9: expected 4 cron jobs, got %', o->'cron'; end if;
  if not (o->'cron' @> '[{"name":"flowstate-ufc-reminders","job":"ufc-reminders","schedule":"* * * * *"}]') then
    raise exception '9: cron job not mapped %', o->'cron';
  end if;
  if not (o->'jobs' @> '[{"job":"ufc-refresh","problems24h":1,"lastProblemStatus":"error"}]') then raise exception '9: job summary wrong %', o->'jobs'; end if;
  -- A repeated problem counts every time it happened.
  if not (o->'jobs' @> '[{"job":"telegram-reminders","problems24h":3,"lastProblemStatus":"warning","items24h":1}]') then
    raise exception '9: repeats not counted %', o->'jobs';
  end if;
  if (o->'runs'->0) ? 'ref' then raise exception '9: ref leaked'; end if;
  if jsonb_array_length(public.automation_overview(2)->'runs') <> 2 then raise exception '9: limit ignored'; end if;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform public.automation_log('x', 'ok');
    raise exception '9: anon can write the log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.automation_overview();
    raise exception '9: anon can read the overview';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 10) Running the file again keeps the log and the jobs.
\ir ../automation_runs.sql
do $$ begin
  if (select count(*) from cron.job where jobname like 'flowstate-%') <> 4 then raise exception '10: jobs changed'; end if;
  if (select count(*) from public.automation_runs) = 0 then raise exception '10: log lost'; end if;
end $$;

-- 11) "Test all": only the admin can press it; it runs each database job and logs every result.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  begin
    perform public.automation_test_all();
    raise exception '11: user can run the test';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare o jsonb; v_before integer; begin
  select count(*) into v_before from public.automation_runs where note like 'Test run%';
  o := public.automation_test_all();
  if jsonb_array_length(o) <> 4 then raise exception '11: expected 4 results, got %', o; end if;
  if exists (select 1 from jsonb_array_elements(o) e where e->>'status' <> 'ok') then
    raise exception '11: a job failed in the test %', o;
  end if;
  if (select count(*) from public.automation_runs where note like 'Test run%') - v_before <> 4 then
    raise exception '11: expected 4 test rows';
  end if;
  if not exists (select 1 from public.automation_runs where job = 'telegram-poll' and note = 'Test run: worked, nothing was due') then
    raise exception '11: quiet test run not described';
  end if;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform public.automation_test_all();
    raise exception '11: anon can run the test';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
-- A normal timer run still logs nothing when nothing was due.
do $$ declare v integer; begin
  select count(*) into v from public.automation_runs;
  perform public.automation_run('telegram-poll');
  if (select count(*) from public.automation_runs) <> v then raise exception '11: quiet timer run logged'; end if;
end $$;

select 'automation_runs tests passed' as result;
