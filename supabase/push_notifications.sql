-- Flow State: notifications on your phone (web push), next to the Telegram reminders.
--
-- What this adds:
--   * public.push_subscriptions  one row per phone or browser that turned notifications on (Settings ->
--                                Phone notifications). Holds the push address and keys the phone gave us.
--   * public.push_settings       one row per account: which notifications it wants and at what hour.
--   * public.push_outbox         every notification that is due, so nothing goes twice. The app's
--                                /api/push/send route takes them from here and sends them to the phones.
--   * public.push_queue_due()    runs every minute (pg_cron, through public.automation_run) and queues:
--                                  - Tasks: a morning summary of tasks due today and overdue, at the
--                                    account's morning hour; and each task's own Reminder time.
--                                  - Kickboxing: a training nudge at the training hour when nothing was
--                                    logged that day (only for accounts that use the Kickboxing app).
--                                  - UFC: the day before each event (from the morning hour) and 10 minutes
--                                    before the first fight (only for accounts with the Trending app).
--                                Then, when something is waiting, it wakes the app's sender through pg_net.
--   * public.push_claim() / public.push_report()  what the sender route calls (with the shared secret)
--                                to take the waiting notifications and to say how each went. Phones that
--                                are gone (app removed, permission taken back) are forgotten.
--
-- The sending itself needs the VAPID keys in Vercel (NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
-- VAPID_SUBJECT); see the setup statements at the bottom for the two values the database needs.
--
-- Needs supabase/schema.sql, ufc_reminders.sql and automation_runs.sql first (automation_log,
-- automation_http_calls). Run this whole file in the Supabase dashboard: SQL Editor -> New query ->
-- paste -> Run. It is safe to run again.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subscriptions (
  endpoint     text primary key check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  user_id      uuid not null references auth.users(id) on delete cascade,
  p256dh       text not null check (length(p256dh) between 20 and 200),
  auth_key     text not null check (length(auth_key) between 10 and 100),
  device       text,                                  -- e.g. 'iPhone', for the settings screen
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table if not exists public.push_settings (
  user_id       uuid primary key references auth.users(id) on delete cascade,
  timezone      text not null default 'UTC',          -- IANA name, from the phone
  tasks         boolean not null default true,         -- morning summary + task Reminder times
  morning_hour  smallint not null default 8 check (morning_hour between 0 and 23),
  kickboxing    boolean not null default true,         -- training nudge
  training_hour smallint not null default 18 check (training_hour between 0 and 23),
  ufc           boolean not null default true,         -- UFC events
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.push_outbox (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  key        text not null,                            -- what it is about, so it's queued once
  title      text not null,
  body       text not null default '',
  url        text not null default '/' check (url ~ '^/'),
  tag        text,                                     -- a newer notification with the same tag replaces it
  status     text not null default 'queued'
             check (status in ('queued', 'sending', 'sent', 'failed', 'no-device')),
  attempts   integer not null default 0,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at    timestamptz,
  error      text,
  unique (user_id, key)
);
create index if not exists push_outbox_waiting_idx on public.push_outbox (status, id)
  where status in ('queued', 'sending', 'failed');

alter table public.push_subscriptions enable row level security;
alter table public.push_settings enable row level security;
alter table public.push_outbox enable row level security;
-- Only the functions below read or write these tables.
revoke all on table public.push_subscriptions, public.push_settings, public.push_outbox from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Settings -> Phone notifications (signed-in account)
-- ---------------------------------------------------------------------------

-- This account's settings, whether this phone (p_endpoint) is on, and which apps it may use.
create or replace function public.push_my_status(p_endpoint text default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  s      public.push_settings;
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  select * into s from public.push_settings where user_id = v_user;
  return jsonb_build_object(
    'this_device', p_endpoint is not null and exists (
      select 1 from public.push_subscriptions p where p.endpoint = p_endpoint and p.user_id = v_user),
    'devices', (select count(*) from public.push_subscriptions p where p.user_id = v_user),
    'timezone', s.timezone,
    'tasks', coalesce(s.tasks, true),
    'morning_hour', coalesce(s.morning_hour, 8),
    'kickboxing', coalesce(s.kickboxing, true),
    'training_hour', coalesce(s.training_hour, 18),
    'ufc', coalesce(s.ufc, true),
    'can_tasks', public.user_has_app(v_user, 'tasks'),
    'can_kickboxing', public.user_has_app(v_user, 'kickboxing'),
    'can_ufc', public.user_has_app(v_user, 'songs')
  );
end $$;

-- Saves this phone for this account. A phone that was signed in to another account moves to this one.
create or replace function public.push_subscribe(
  p_endpoint text, p_p256dh text, p_auth text, p_device text default null, p_timezone text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_tz   text := nullif(trim(coalesce(p_timezone, '')), '');
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  if v_tz is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    v_tz := null;
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth_key, device)
  values (p_endpoint, v_user, p_p256dh, p_auth, left(p_device, 60))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key,
        device = excluded.device, created_at = now();
  insert into public.push_settings (user_id, timezone) values (v_user, coalesce(v_tz, 'UTC'))
  on conflict (user_id) do update
    set timezone = coalesce(v_tz, public.push_settings.timezone), updated_at = now();
end $$;

-- Turns notifications off on this phone (the account's settings stay for its other phones).
create or replace function public.push_unsubscribe(p_endpoint text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = v_user;
end $$;

-- Changes only what is passed (null = leave as is).
create or replace function public.push_update_my_settings(
  p_tasks boolean default null, p_morning_hour integer default null,
  p_kickboxing boolean default null, p_training_hour integer default null,
  p_ufc boolean default null, p_timezone text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
  v_tz   text := nullif(trim(coalesce(p_timezone, '')), '');
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  if v_tz is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then
    raise exception 'Unknown time zone %', v_tz;
  end if;
  insert into public.push_settings (user_id) values (v_user) on conflict do nothing;
  update public.push_settings set
    tasks         = coalesce(p_tasks, tasks),
    morning_hour  = coalesce(p_morning_hour, morning_hour),
    kickboxing    = coalesce(p_kickboxing, kickboxing),
    training_hour = coalesce(p_training_hour, training_hour),
    ufc           = coalesce(p_ufc, ufc),
    timezone      = coalesce(v_tz, timezone),
    updated_at    = now()
  where user_id = v_user;
end $$;

-- The "Send test" button: one notification to every phone of this account, straight away.
-- Returns how many phones it goes to.
create or replace function public.push_send_my_test()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user    uuid := (select auth.uid());
  v_devices integer;
begin
  if v_user is null then raise exception 'Not signed in'; end if;
  select count(*) into v_devices from public.push_subscriptions where user_id = v_user;
  if v_devices = 0 then
    raise exception 'Turn notifications on for this phone first.';
  end if;
  if exists (select 1 from public.push_outbox where user_id = v_user and key like 'test:%'
             and created_at > now() - interval '10 seconds') then
    raise exception 'A test is already on its way. Wait a few seconds.';
  end if;
  insert into public.push_outbox (user_id, key, title, body, url, tag)
  values (v_user, 'test:' || extract(epoch from clock_timestamp())::bigint, 'Flow State',
          'Notifications are working on this phone.', '/', 'test');
  perform public.push_kick();
  return v_devices;
end $$;

-- ---------------------------------------------------------------------------
-- Waking the sender (database only)
-- ---------------------------------------------------------------------------

-- Asks the app's /api/push/send route to send what is waiting. Skips when a send started in the last
-- 2 minutes is still going. Returns the pg_net request id, or null when nothing was asked.
create or replace function public.push_kick()
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_url    text;
  v_secret text;
  v_id     bigint;
begin
  if exists (select 1 from public.push_outbox where status = 'sending' and claimed_at > now() - interval '2 minutes') then
    return null;
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets
  where name = 'push_app_url' order by created_at desc limit 1;
  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name = 'push_send_secret' order by created_at desc limit 1;
  if v_url is null or v_secret is null then
    raise exception 'Phone notifications aren''t set up: the push_app_url and push_send_secret vault secrets are missing';
  end if;
  select net.http_post(
    url := rtrim(v_url, '/') || '/api/push/send',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 60000
  ) into v_id;
  -- So a failed call is logged as the sender's, not Telegram's (automation_housekeeping).
  insert into public.automation_http_calls (request_id, job) values (v_id, 'push-send') on conflict do nothing;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- What is due (every minute)
-- ---------------------------------------------------------------------------

-- Queues one notification; returns 1 when it is new, 0 when it was queued before.
create or replace function public.push_queue(
  p_user uuid, p_key text, p_title text, p_body text, p_url text, p_tag text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_n integer;
begin
  insert into public.push_outbox (user_id, key, title, body, url, tag)
  values (p_user, p_key, left(p_title, 120), left(coalesce(p_body, ''), 400), coalesce(p_url, '/'), p_tag)
  on conflict (user_id, key) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Short "Fri 19 Dec" (with the year when it isn't this year).
create or replace function public.push_day_text(p_day date, p_today date)
returns text language sql immutable set search_path = '' as $$
  select to_char(p_day, 'Dy DD Mon')
         || case when extract(year from p_day) <> extract(year from p_today) then to_char(p_day, ' YYYY') else '' end
$$;

create or replace function public.push_queue_due()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s        record;
  r        record;
  ev       record;
  v_today  date;
  v_hour   integer;
  v_since  timestamptz;
  v_due    integer;
  v_over   integer;
  v_names  text;
  v_title  text;
  v_body   text;
  v_streak integer;
  v_last   text;
  v_times  text;
  v_queued integer := 0;
begin
  for s in
    select ps.* from public.push_settings ps
    where exists (select 1 from public.push_subscriptions p where p.user_id = ps.user_id)
  loop
    begin
      v_today := (now() at time zone s.timezone)::date;
      v_hour  := extract(hour from now() at time zone s.timezone)::integer;

      if s.tasks and public.user_has_app(s.user_id, 'tasks') then
        -- 1) Morning summary: open tasks due today, and overdue ones. Only in the morning hour itself,
        --    so turning notifications on in the afternoon doesn't send a "morning" summary.
        if v_hour = s.morning_hour then
          select
            count(*) filter (where x.due = v_today),
            count(*) filter (where x.due < v_today),
            string_agg(x.title, ', ' order by x.due desc, x.title) filter (where x.n <= 3)
          into v_due, v_over, v_names
          from (
            select coalesce(nullif(t.data->>'title', ''), 'Untitled') as title,
                   (t.data->>'dueDate')::date as due,
                   row_number() over (order by (t.data->>'dueDate')::date desc, t.data->>'title') as n
            from public.tasks t
            where t.user_id = s.user_id
              and not coalesce((t.data->>'isCompleted')::boolean, false)
              and t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$'
              and (t.data->>'dueDate')::date <= v_today
          ) x;
          if v_due + v_over > 0 then
            v_title := case
              when v_due = 0 then v_over || case when v_over = 1 then ' overdue task' else ' overdue tasks' end
              when v_due = 1 then '1 task due today'
              else v_due || ' tasks due today' end;
            v_body := v_names
              || case when v_due + v_over > 3 then ' and ' || (v_due + v_over - 3) || ' more' else '' end
              || case when v_due > 0 and v_over > 0 then ' · ' || v_over || ' overdue' else '' end;
            v_queued := v_queued + public.push_queue(s.user_id, 'morning:' || v_today, v_title, v_body, '/', 'morning');
          end if;
        end if;

        -- 2) A task's own Reminder time has passed (looks back up to a day, but not to before
        --    notifications were turned on, so switching them on doesn't fire old reminders).
        v_since := greatest(now() - interval '1 day', s.created_at);
        for r in
          select t.id, coalesce(nullif(t.data->>'title', ''), 'Untitled') as title, t.data->>'reminderAt' as reminder_at,
                 case when t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$' then (t.data->>'dueDate')::date end as due
          from public.tasks t
          where t.user_id = s.user_id
            and t.data->>'reminderAt' ~ '^\d{4}-\d{2}-\d{2}T'
            and not coalesce((t.data->>'isCompleted')::boolean, false)
            and (t.data->>'reminderAt')::timestamptz <= now()
            and (t.data->>'reminderAt')::timestamptz > v_since
        loop
          v_queued := v_queued + public.push_queue(
            s.user_id, 'at:' || r.id || ':' || r.reminder_at, r.title,
            'Reminder' || coalesce(' · due ' || case
              when r.due = v_today then 'today'
              when r.due = v_today + 1 then 'tomorrow'
              when r.due < v_today then public.push_day_text(r.due, v_today) || ' (overdue)'
              else public.push_day_text(r.due, v_today) end, ''),
            '/', 'task-' || left(r.id, 40));
        end loop;
      end if;

      -- 3) Kickboxing: a nudge at the training hour when nothing was logged today. Only for accounts
      --    that have used the Kickboxing app.
      if s.kickboxing and v_hour = s.training_hour
         and public.user_has_app(s.user_id, 'kickboxing')
         and not exists (select 1 from public.workout_logs w where w.user_id = s.user_id and w.performed_on = v_today)
      then
        select case when (k.data->>'streakDays') ~ '^\d+$' then (k.data->>'streakDays')::integer end, k.data->>'lastActiveDate'
          into v_streak, v_last
        from public.kickboxing_progress k where k.user_id = s.user_id;
        if found then
          v_body := case
            when coalesce(v_streak, 0) > 1 and v_last = (v_today - 1)::text
              then 'Keep your ' || v_streak || '-day streak going. Today''s session is ready.'
            else 'Nothing logged yet today. Even a short session counts.' end;
          v_queued := v_queued + public.push_queue(s.user_id, 'train:' || v_today, 'Time to train 🥊', v_body,
                                                   '/kickboxing', 'kickboxing');
        end if;
      end if;

      -- 4) UFC: the day before each event (from the morning hour on) and 10 minutes before the first fight.
      if s.ufc and public.user_has_app(s.user_id, 'songs') then
        for ev in
          select * from public.ufc_events
          where starts_at > now() - interval '5 minutes' and starts_at < now() + interval '2 days'
          order by starts_at
        loop
          v_times := 'First fight ' || to_char(ev.starts_at at time zone s.timezone, 'Dy FMHH12:MI AM')
                     || coalesce(' · Main card ' || to_char(ev.main_card_at at time zone s.timezone, 'FMHH12:MI AM'), '');
          if (ev.starts_at at time zone s.timezone)::date = v_today + 1 and v_hour >= s.morning_hour then
            v_queued := v_queued + public.push_queue(
              s.user_id, 'ufc:' || ev.slug || ':eve', 'Tomorrow: ' || ev.name,
              coalesce(ev.headline || E'\n', '') || v_times, '/songs', 'ufc-' || ev.slug);
          end if;
          if now() >= ev.starts_at - interval '10 minutes' then
            v_queued := v_queued + public.push_queue(
              s.user_id, 'ufc:' || ev.slug || ':soon', 'Starting in 10 minutes: ' || ev.name,
              coalesce(ev.headline || E'\n', '') || v_times, '/songs', 'ufc-' || ev.slug);
          end if;
        end loop;
      end if;
    exception when others then
      -- One account's bad setting never stops the others. Shown on the admin's Automations screen.
      raise warning 'push notifications for %: %', s.user_id, sqlerrm;
      perform public.automation_log('push-reminders', 'warning', null, null,
        'Account ' || public.automation_account(s.user_id) || ': ' || sqlerrm);
    end;
  end loop;

  -- Keep the outbox small (its keys only need to outlive the reminders they stop from repeating).
  delete from public.push_outbox where created_at < now() - interval '45 days';

  -- Wake the sender when anything is waiting (new, a retry, or a send that never reported back).
  if exists (
    select 1 from public.push_outbox
    where status = 'queued'
       or (status = 'failed' and attempts < 3 and created_at > now() - interval '1 hour')
       or (status = 'sending' and claimed_at < now() - interval '5 minutes' and attempts < 3)
  ) then
    perform public.push_kick();
  end if;
  return v_queued;
end $$;

-- ---------------------------------------------------------------------------
-- The sender route (/api/push/send) calls these with the shared secret
-- ---------------------------------------------------------------------------

create or replace function public.push_check_secret(p_secret text)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name = 'push_send_secret' order by created_at desc limit 1;
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end $$;

-- Takes up to p_limit waiting notifications, with the phones each goes to, and marks them as sending.
-- Returns [{id, title, body, url, tag, devices: [{endpoint, p256dh, auth}]}].
create or replace function public.push_claim(p_secret text, p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[];
  v_out jsonb;
begin
  perform public.push_check_secret(p_secret);

  -- Nothing to send to: the account turned every phone off since it was queued.
  update public.push_outbox o set status = 'no-device', error = 'No phone has notifications on'
  where o.status in ('queued', 'failed', 'sending')
    and not exists (select 1 from public.push_subscriptions p where p.user_id = o.user_id);

  select array_agg(id) into v_ids from (
    select o.id from public.push_outbox o
    where o.status = 'queued'
       or (o.status = 'failed' and o.attempts < 3 and o.created_at > now() - interval '1 hour')
       or (o.status = 'sending' and o.claimed_at < now() - interval '5 minutes' and o.attempts < 3)
    order by o.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
    for update skip locked
  ) x;
  if v_ids is null then return '[]'::jsonb; end if;

  update public.push_outbox set status = 'sending', claimed_at = now(), attempts = attempts + 1
  where id = any (v_ids);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'title', o.title, 'body', o.body, 'url', o.url, 'tag', o.tag,
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth_key)), '[]'::jsonb)
                from public.push_subscriptions p where p.user_id = o.user_id)
  ) order by o.id), '[]'::jsonb) into v_out
  from public.push_outbox o where o.id = any (v_ids);
  return v_out;
end $$;

-- How the sends went: [{id, delivered, failed, error, ok: [endpoint], gone: [endpoint]}].
-- p_error: a problem that stopped the whole run (e.g. missing keys). Logged for the admin.
create or replace function public.push_report(p_secret text, p_results jsonb default '[]', p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r          jsonb;
  v_sent     integer := 0;
  v_devices  integer := 0;
  v_failed   integer := 0;
  v_gone     integer := 0;
  v_errors   text[];
begin
  perform public.push_check_secret(p_secret);

  for r in select * from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) loop
    if coalesce((r->>'delivered')::integer, 0) > 0 then
      update public.push_outbox set status = 'sent', sent_at = now(), error = left(r->>'error', 500)
      where id = (r->>'id')::bigint;
      v_sent := v_sent + 1;
      v_devices := v_devices + (r->>'delivered')::integer;
    else
      update public.push_outbox set status = 'failed', error = left(coalesce(r->>'error', 'Not delivered'), 500)
      where id = (r->>'id')::bigint;
      v_failed := v_failed + 1;
      if r->>'error' is not null then v_errors := array_append(v_errors, left(r->>'error', 200)); end if;
    end if;

    update public.push_subscriptions set last_sent_at = now()
    where endpoint in (select jsonb_array_elements_text(coalesce(r->'ok', '[]'::jsonb)));
    delete from public.push_subscriptions
    where endpoint in (select jsonb_array_elements_text(coalesce(r->'gone', '[]'::jsonb)));
    v_gone := v_gone + jsonb_array_length(coalesce(r->'gone', '[]'::jsonb));
  end loop;

  if p_error is not null then
    perform public.automation_log('push-send', 'error', null, null, p_error);
  elsif v_failed > 0 then
    perform public.automation_log('push-send', 'warning', v_sent,
      'Sent ' || v_sent || ', ' || v_failed || ' not delivered (tried again for up to an hour)',
      (select string_agg(distinct e, '; ') from unnest(v_errors) e));
  elsif v_sent > 0 then
    perform public.automation_log('push-send', 'ok', v_sent,
      'Sent ' || v_sent || ' notification(s) to ' || v_devices || ' phone(s)'
      || case when v_gone > 0 then '; forgot ' || v_gone || ' phone(s) that turned them off' else '' end);
  end if;
end $$;

revoke execute on function public.push_my_status(text), public.push_subscribe(text, text, text, text, text),
  public.push_unsubscribe(text), public.push_update_my_settings(boolean, integer, boolean, integer, boolean, text),
  public.push_send_my_test() from public, anon;
grant execute on function public.push_my_status(text), public.push_subscribe(text, text, text, text, text),
  public.push_unsubscribe(text), public.push_update_my_settings(boolean, integer, boolean, integer, boolean, text),
  public.push_send_my_test() to authenticated;

revoke execute on function public.push_kick(), public.push_queue(uuid, text, text, text, text, text),
  public.push_day_text(date, date), public.push_queue_due(), public.push_check_secret(text)
  from public, anon, authenticated;

-- The sender route calls these with the publishable key; the secret check guards them.
revoke execute on function public.push_claim(text, integer), public.push_report(text, jsonb, text) from public, authenticated;
grant execute on function public.push_claim(text, integer), public.push_report(text, jsonb, text) to anon;

-- Every minute, through the logger in automation_runs.sql (re-running this file just updates the job).
select cron.schedule('flowstate-push-reminders', '* * * * *', $$select public.automation_run('push-reminders')$$);

-- ---------------------------------------------------------------------------
-- One-time setup, with your own values:
--   select vault.create_secret('<long random secret>', 'push_send_secret');
--   select vault.create_secret('https://<your app>.vercel.app', 'push_app_url');
-- And in Vercel (Production): NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
-- (e.g. mailto:you@example.com), then redeploy.
-- ---------------------------------------------------------------------------
