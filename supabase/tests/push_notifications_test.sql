-- Tests for supabase/push_notifications.sql on plain Postgres (see scripts/test-sql.sh).
-- Runs after automation_runs_test.sql on the same database. Each block raises an exception when a
-- check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- Accounts: 'b' (Tasks only, from the earlier test) gets Kickboxing and Trending too; 'd' has no phone.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d', 'nophone@example.com');
update public.app_access set apps = array['tasks', 'kickboxing', 'songs'] where email = 'user@example.com';
delete from public.tasks;
delete from public.automation_runs;
delete from net.sent;

-- 1) A phone turns notifications on (as the signed-in account).
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ declare st jsonb; begin
  perform public.push_subscribe('https://push.example.com/abc', repeat('p', 87), repeat('a', 22), 'iPhone', 'UTC');
  st := public.push_my_status('https://push.example.com/abc');
  if not (st @> '{"this_device": true, "devices": 1, "tasks": true, "morning_hour": 8, "can_kickboxing": true, "can_ufc": true}') then
    raise exception '1: wrong status %', st;
  end if;
  if (public.push_my_status('https://push.example.com/other')->>'this_device')::boolean then
    raise exception '1: another phone shows as on';
  end if;
  -- Nobody reads the tables directly.
  begin
    perform 1 from public.push_subscriptions;
    raise exception '1: user can read subscriptions';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.push_update_my_settings(p_timezone => 'Not/AZone');
    raise exception '1: bad time zone accepted';
  exception when raise_exception then
    if sqlerrm not like 'Unknown time zone%' then raise; end if;
  end;
end $$;
-- Signed out: nothing works.
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  begin
    perform public.push_my_status(null);
    raise exception '1b: signed-out status worked';
  exception when raise_exception then
    if sqlerrm <> 'Not signed in' then raise; end if;
  end;
end $$;
reset role;
-- Backdate the switch-on, so the reminder-time test below has room before "now".
update public.push_settings set created_at = now() - interval '3 hours';

-- 2) Before setup (no vault secrets), a due notification is queued and the run fails loudly.
update public.push_settings set morning_hour = extract(hour from now() at time zone 'UTC')::int,
                                training_hour = (extract(hour from now() at time zone 'UTC')::int + 12) % 24;
insert into public.tasks (id, user_id, data) values
  ('t1', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Pay rent', 'dueDate', to_char(now() at time zone 'UTC', 'YYYY-MM-DD'))),
  ('t2', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Call bank', 'dueDate', to_char((now() at time zone 'UTC') - interval '2 days', 'YYYY-MM-DD'))),
  ('t3', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Done already', 'isCompleted', true, 'dueDate', to_char(now() at time zone 'UTC', 'YYYY-MM-DD')));
do $$ declare r public.automation_runs; begin
  if public.automation_run('push-reminders') <> -1 then raise exception '2: expected -1'; end if;
  select * into r from public.automation_runs where job = 'push-reminders';
  if r.status <> 'error' or r.error not like '%push_app_url%' then raise exception '2: wrong row %', row_to_json(r); end if;
  -- The failed run rolled back, so nothing is half-queued.
  if exists (select 1 from public.push_outbox) then raise exception '2: queued despite the failure'; end if;
end $$;

select vault.create_secret('push-secret', 'push_send_secret');
select vault.create_secret('https://flow.example.com/', 'push_app_url');

-- 3) Morning summary: one notification, once, and the sender is woken.
do $$ declare o public.push_outbox; c record; begin
  if public.automation_run('push-reminders') <> 1 then raise exception '3: expected 1 queued'; end if;
  select * into o from public.push_outbox;
  if o.title <> '1 task due today' or o.body <> 'Pay rent, Call bank · 1 overdue' or o.url <> '/' or o.status <> 'queued' then
    raise exception '3: wrong notification %', row_to_json(o);
  end if;
  select * into c from net.sent order by id desc limit 1;
  if c.url <> 'https://flow.example.com/api/push/send' then raise exception '3: sender not woken %', row_to_json(c); end if;
  if not exists (select 1 from public.automation_http_calls where request_id = c.id and job = 'push-send') then
    raise exception '3: call not recorded for housekeeping';
  end if;
  if not exists (select 1 from public.automation_runs where job = 'push-reminders' and status = 'ok' and items = 1
                 and note = 'Queued 1 phone notification(s)') then
    raise exception '3: run not logged';
  end if;
  if public.automation_run('push-reminders') <> 0 then raise exception '3: queued twice'; end if;
end $$;

-- 4) A task's Reminder time: sent once it has passed, but not one from before notifications were on.
insert into public.tasks (id, user_id, data) values
  ('t4', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Stretch',
     'reminderAt', to_char(now() - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:SSOF'))),
  ('t5', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Old one',
     'reminderAt', to_char(now() - interval '5 hours', 'YYYY-MM-DD"T"HH24:MI:SSOF'))),
  ('t6', '00000000-0000-0000-0000-00000000000b', jsonb_build_object('title', 'Later',
     'reminderAt', to_char(now() + interval '1 hour', 'YYYY-MM-DD"T"HH24:MI:SSOF')));
do $$ begin
  if public.automation_run('push-reminders') <> 1 then raise exception '4: expected 1 queued'; end if;
  if not exists (select 1 from public.push_outbox where title = 'Stretch' and body = 'Reminder' and tag = 'task-t4') then
    raise exception '4: reminder missing';
  end if;
  if exists (select 1 from public.push_outbox where title in ('Old one', 'Later')) then raise exception '4: wrong reminder sent'; end if;
end $$;

-- 5) Kickboxing: a nudge at the training hour when nothing is logged today, with the streak.
update public.push_settings set morning_hour = (morning_hour + 12) % 24,
                                training_hour = extract(hour from now() at time zone 'UTC')::int;
insert into public.kickboxing_progress (user_id, data) values ('00000000-0000-0000-0000-00000000000b',
  jsonb_build_object('streakDays', 4, 'lastActiveDate', to_char((now() at time zone 'UTC') - interval '1 day', 'YYYY-MM-DD')));
do $$ begin
  if public.automation_run('push-reminders') <> 1 then raise exception '5: expected 1 queued'; end if;
  if not exists (select 1 from public.push_outbox where title = 'Time to train 🥊' and url = '/kickboxing'
                 and body = 'Keep your 4-day streak going. Today''s session is ready.') then
    raise exception '5: nudge missing %', (select jsonb_agg(to_jsonb(o)) from public.push_outbox o);
  end if;
end $$;
-- Trained today: no nudge (a new day's key, to show the check itself stops it).
delete from public.push_outbox where key like 'train:%';
insert into public.workout_logs (user_id, id, performed_on, kind) values
  ('00000000-0000-0000-0000-00000000000b', 'w1', (now() at time zone 'UTC')::date, 'timer');
do $$ begin
  if public.automation_run('push-reminders') <> 0 then raise exception '5b: nudged after training'; end if;
end $$;

-- 6) UFC: 10 minutes before the first fight; not for accounts without the Trending app.
insert into public.ufc_events (slug, name, headline, starts_at) values
  ('ufc-999', 'UFC 999', 'Jones vs Doe', now() + interval '8 minutes');
do $$ begin
  if public.automation_run('push-reminders') <> 1 then raise exception '6: expected 1 queued'; end if;
  if not exists (select 1 from public.push_outbox where key = 'ufc:ufc-999:soon' and title = 'Starting in 10 minutes: UFC 999'
                 and body like 'Jones vs Doe' || E'\n' || 'First fight %' and url = '/songs') then
    raise exception '6: UFC notification missing';
  end if;
  update public.app_access set apps = array['tasks', 'kickboxing'] where email = 'user@example.com';
  update public.ufc_events set slug = 'ufc-1000' where slug = 'ufc-999';
  if public.automation_run('push-reminders') <> 0 then raise exception '6: sent without the Trending app'; end if;
  update public.app_access set apps = array['tasks', 'kickboxing', 'songs'] where email = 'user@example.com';
end $$;

-- 7) The sender: only with the secret; takes the waiting ones with their phones; reports back.
do $$ declare batch jsonb; again jsonb; n int; begin
  begin
    perform public.push_claim('wrong');
    raise exception '7: wrong secret accepted';
  exception when insufficient_privilege then null;
  end;
  batch := public.push_claim('push-secret');
  -- The morning summary, the Stretch reminder and the UFC one (the training nudge was removed above).
  if jsonb_array_length(batch) <> 3 then raise exception '7: expected 3, got %', batch; end if;
  if not (batch->0 @> '{"title": "1 task due today", "devices": [{"endpoint": "https://push.example.com/abc"}]}') then
    raise exception '7: wrong item %', batch->0;
  end if;
  -- Taken ones aren't handed out twice while they're being sent.
  again := public.push_claim('push-secret');
  if jsonb_array_length(again) <> 0 then raise exception '7: claimed twice'; end if;
  -- Two delivered and one failed (tried again below, when the phone turns out to be gone).
  perform public.push_report('push-secret', jsonb_build_array(
    jsonb_build_object('id', (batch->0->>'id')::bigint, 'delivered', 1, 'ok', jsonb_build_array('https://push.example.com/abc')),
    jsonb_build_object('id', (batch->1->>'id')::bigint, 'delivered', 0, 'error', 'Push service answered 500'),
    jsonb_build_object('id', (batch->2->>'id')::bigint, 'delivered', 1)));
  select count(*) into n from public.push_outbox where status = 'sent';
  if n <> 2 then raise exception '7: expected 2 sent, got %', n; end if;
  if not exists (select 1 from public.push_subscriptions where last_sent_at is not null) then raise exception '7: last_sent_at not set'; end if;
  if not exists (select 1 from public.automation_runs where job = 'push-send' and status = 'warning' and items = 2
                 and error = 'Push service answered 500') then
    raise exception '7: failure not logged %', (select jsonb_agg(to_jsonb(r)) from public.automation_runs r where job = 'push-send');
  end if;
  -- The failed one is tried again.
  again := public.push_claim('push-secret');
  if jsonb_array_length(again) <> 1 or (again->0->>'id') <> (batch->1->>'id') then raise exception '7: no retry %', again; end if;
  perform public.push_report('push-secret', jsonb_build_array(
    jsonb_build_object('id', (again->0->>'id')::bigint, 'delivered', 0, 'gone', jsonb_build_array('https://push.example.com/abc'))));
  if exists (select 1 from public.push_subscriptions) then raise exception '7: gone phone kept'; end if;
end $$;

-- 8) With no phone left, waiting notifications are set aside instead of retried, and nothing is queued.
do $$ begin
  if jsonb_array_length(public.push_claim('push-secret')) <> 0 then raise exception '8: claimed with no phone'; end if;
  if not exists (select 1 from public.push_outbox where status = 'no-device') then raise exception '8: not set aside'; end if;
  insert into public.push_settings (user_id, morning_hour) values
    ('00000000-0000-0000-0000-00000000000d', extract(hour from now() at time zone 'UTC')::int);
  insert into public.tasks (id, user_id, data) values ('t9', '00000000-0000-0000-0000-00000000000d',
    jsonb_build_object('title', 'X', 'dueDate', to_char(now() at time zone 'UTC', 'YYYY-MM-DD')));
  if public.automation_run('push-reminders') <> 0 then raise exception '8: queued for an account with no phone'; end if;
end $$;

-- 9) "Send test": one notification now, to the account's phones; not twice in a row.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  begin
    perform public.push_send_my_test();
    raise exception '9: test with no phone worked';
  exception when raise_exception then
    if sqlerrm not like 'Turn notifications on%' then raise; end if;
  end;
  perform public.push_subscribe('https://push.example.com/xyz', repeat('p', 87), repeat('a', 22), 'iPhone', 'Asia/Colombo');
  if public.push_send_my_test() <> 1 then raise exception '9: expected 1 phone'; end if;
  begin
    perform public.push_send_my_test();
    raise exception '9: second test straight away worked';
  exception when raise_exception then
    if sqlerrm not like 'A test is already%' then raise; end if;
  end;
  if (public.push_my_status('https://push.example.com/xyz')->>'timezone') <> 'Asia/Colombo' then raise exception '9: time zone not saved'; end if;
  -- Turning it off on this phone.
  perform public.push_unsubscribe('https://push.example.com/xyz');
  if (public.push_my_status('https://push.example.com/xyz')->>'devices')::int <> 0 then raise exception '9: still on'; end if;
end $$;
-- Another account can't turn off someone else's phone.
reset role;
insert into public.push_subscriptions (endpoint, user_id, p256dh, auth_key)
  values ('https://push.example.com/b2', '00000000-0000-0000-0000-00000000000b', repeat('p', 87), repeat('a', 22));
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
select public.push_unsubscribe('https://push.example.com/b2');
reset role;
do $$ begin
  if not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.example.com/b2') then
    raise exception '9: another account removed the phone';
  end if;
end $$;

-- 10) A refused call to the sender is logged under the sender, not Telegram.
do $$ declare v_id bigint; begin
  select max(request_id) into v_id from public.automation_http_calls;
  insert into net._http_response (id, status_code, content, timed_out, created)
  values (v_id, 500, '{"error":"Push keys missing"}', false, now());
  perform public.automation_run('housekeeping');
  if not exists (select 1 from public.automation_runs where job = 'push-send' and error = 'The app answered 500: Push keys missing') then
    raise exception '10: not logged as push-send %', (select jsonb_agg(to_jsonb(r)) from public.automation_runs r);
  end if;
end $$;

-- 11) The admin's "Test all" runs the notifications job too, and the Automations screen sees its timer.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare res jsonb; o jsonb; begin
  res := public.automation_test_all();
  if not (res @> '[{"job": "push-reminders", "status": "ok"}]') then raise exception '11: not in Test all %', res; end if;
  o := public.automation_overview();
  if not (o->'cron' @> '[{"name": "flowstate-push-reminders", "job": "push-reminders"}]') then raise exception '11: timer missing'; end if;
end $$;
reset role;

select 'push_notifications tests passed';
