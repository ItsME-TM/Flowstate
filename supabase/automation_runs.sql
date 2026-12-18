-- Flow State > Automations: a run log of the automated jobs, for the admin.
--
-- What this adds:
--   * public.automation_runs     one row per automated run that did something, or went wrong. Only the admin
--                                reads it (row level security). Rows older than 30 days are trimmed.
--   * public.automation_run(job) what pg_cron now runs: it calls the job, and logs the run when the job sent
--                                something or failed. Quiet runs (most minutes) are not logged, so the every-
--                                minute and every-10-seconds jobs don't fill the table; pg_cron's own history
--                                (cron.job_run_details) still shows that they ran.
--   * flowstate-automation-housekeeping (every 30 minutes): copies Telegram messages that Telegram refused
--                                (pg_net keeps its answers only about 6 hours) into the log, and trims
--                                pg_cron's history to 7 days and this log to 30 days.
--   * public.ufc_log_refresh()   lets the GitHub "UFC refresh" job (three times a week) log its result (it checks the
--                                same secret as public.ufc_save_events).
--   * public.automation_test_all() the admin's "Test all" button: runs each database job once now and logs
--                                every result, even when nothing was due (marked "Test run").
--   * public.automation_overview() what the admin's Automations screen reads: each job's pg_cron history,
--                                the log, and recent pg_cron failures. Admin only.
--   * The task reminders, UFC reminders and Telegram webhook now log the per-account errors they used to
--     only print as warnings (the same functions as in telegram_reminders.sql and ufc_reminders.sql, with
--     one added line each).
--
-- Needs supabase/schema.sql (app_access, is_app_admin), supabase/telegram_reminders.sql and
-- supabase/ufc_reminders.sql first. Run this whole file in the Supabase dashboard:
-- SQL Editor -> New query -> paste -> Run. It is safe to run again.
--
-- To undo the cron changes only (the jobs then run as before, without the log):
--   select cron.schedule('flowstate-telegram-reminders', '*/5 * * * *', $$select public.telegram_send_due_reminders()$$);
--   select cron.schedule('flowstate-telegram-poll', '10 seconds', $$select public.telegram_poll_updates()$$);
--   select cron.schedule('flowstate-ufc-reminders', '* * * * *', $$select public.ufc_send_reminders()$$);
--   select cron.unschedule('flowstate-automation-housekeeping');

create table if not exists public.automation_runs (
  id          bigint generated always as identity primary key,
  job         text not null check (job ~ '^[a-z0-9-]{1,40}$'),
  status      text not null check (status in ('ok', 'warning', 'error')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  items       integer,                 -- e.g. Telegram messages sent, events saved
  note        text,
  error       text,
  repeats     integer not null default 1, -- the same problem again soon after: counted on one row
  ref         text unique              -- set when a row is copied from elsewhere, so it's copied once
);

create index if not exists automation_runs_started_idx on public.automation_runs (started_at desc);
create index if not exists automation_runs_job_idx on public.automation_runs (job, started_at desc);

alter table public.automation_runs enable row level security;
revoke all on table public.automation_runs from anon, authenticated;
grant select on table public.automation_runs to authenticated;
drop policy if exists automation_runs_admin_read on public.automation_runs;
create policy automation_runs_admin_read on public.automation_runs
  for select to authenticated using ((select public.is_app_admin()));

alter table public.automation_runs add column if not exists repeats integer not null default 1;

-- Which job made a pg_net call, for calls other than the Telegram bot's (the phone notifications in
-- supabase/push_notifications.sql). Housekeeping uses it to name the right job when a call fails.
create table if not exists public.automation_http_calls (
  request_id bigint primary key,
  job        text not null check (job ~ '^[a-z0-9-]{1,40}$'),
  created_at timestamptz not null default now()
);
alter table public.automation_http_calls enable row level security;
revoke all on table public.automation_http_calls from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Writing the log (database only)
-- ---------------------------------------------------------------------------

-- A problem that repeats within 6 hours of the same one (a job failing every minute) updates the last
-- row's time and count instead of adding a row each time.
create or replace function public.automation_log(
  p_job text, p_status text, p_items integer default null, p_note text default null,
  p_error text default null, p_started_at timestamptz default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_last public.automation_runs;
begin
  if p_status <> 'ok' then
    select * into v_last from public.automation_runs
    where job = p_job and ref is null order by started_at desc, id desc limit 1;
    if found and v_last.status = p_status and v_last.error is not distinct from left(p_error, 1000)
       and v_last.finished_at > now() - interval '6 hours' then
      update public.automation_runs set repeats = repeats + 1, finished_at = clock_timestamp() where id = v_last.id;
      return;
    end if;
  end if;
  insert into public.automation_runs (job, status, started_at, finished_at, items, note, error)
  values (p_job, p_status, coalesce(p_started_at, now()), clock_timestamp(), p_items,
          left(p_note, 500), left(p_error, 1000));
end $$;

-- Who an account is, for the log: its email when known, otherwise the start of its id.
create or replace function public.automation_account(p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select a.email from public.app_access a where a.user_id = p_user), left(p_user::text, 8));
$$;

-- Copies pg_net calls that failed (pg_net keeps answers only a few hours) into the log, and trims old
-- history. A call listed in automation_http_calls is logged under its own job (e.g. 'push-send');
-- every other call is the Telegram bot's. Returns how many failures it copied.
create or replace function public.automation_housekeeping()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_copied integer;
begin
  insert into public.automation_runs (job, status, started_at, finished_at, error, ref)
  select
    coalesce(c.job, 'telegram-send'), 'error', r.created, r.created,
    left(case
      when c.job is not null then case
        when r.timed_out then 'The app didn''t answer in time'
        when r.error_msg is not null then 'Couldn''t reach the app: ' || r.error_msg
        else 'The app answered ' || r.status_code || coalesce(': ' || case when r.content is json object
                                                                        then (r.content::jsonb)->>'error' end, '')
      end
      when r.timed_out then 'Telegram didn''t answer in time'
      when r.error_msg is not null then 'Couldn''t reach Telegram: ' || r.error_msg
      else 'Telegram answered ' || r.status_code || coalesce(': ' || case when r.content is json object
                                                                       then (r.content::jsonb)->>'description' end, '')
    end, 1000),
    'net:' || r.id
  from net._http_response r
  left join public.automation_http_calls c on c.request_id = r.id
  where r.created > now() - interval '1 day'
    and (coalesce(r.timed_out, false) or r.error_msg is not null or r.status_code is null or r.status_code >= 400)
  on conflict (ref) do nothing;
  get diagnostics v_copied = row_count;

  delete from public.automation_runs where started_at < now() - interval '30 days';
  delete from public.automation_http_calls where created_at < now() - interval '2 days';
  delete from cron.job_run_details where start_time < now() - interval '7 days';
  return v_copied;
end $$;

-- What pg_cron runs. Calls the job; logs it when it did something (returned more than 0) or failed.
-- A failure is logged and not raised again, so the log row is kept.
-- p_test (the admin's "Test all" button): logs the run even when nothing was due, marked as a test.
-- Returns what the job returned, -1 when it failed, -2 when the same job was already running.
drop function if exists public.automation_run(text);
create or replace function public.automation_run(p_job text, p_test boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := clock_timestamp();
  v_done  integer;
begin
  -- One run of a job at a time, so a test and the timer never send the same reminder twice.
  if not pg_try_advisory_xact_lock(hashtext('flowstate-automation:' || coalesce(p_job, ''))) then
    return -2;
  end if;

  begin
    -- One statement per job: each is only looked up when it runs, so this works on a database
    -- without supabase/push_notifications.sql.
    if p_job = 'telegram-reminders' then v_done := public.telegram_send_due_reminders();
    elsif p_job = 'telegram-poll' then v_done := public.telegram_poll_updates();
    elsif p_job = 'ufc-reminders' then v_done := public.ufc_send_reminders();
    elsif p_job = 'housekeeping' then v_done := public.automation_housekeeping();
    elsif p_job = 'push-reminders' then v_done := public.push_queue_due();
    end if;
    if v_done is null then
      raise exception 'Unknown job %', p_job;
    end if;
  exception when others then
    perform public.automation_log(left(coalesce(p_job, 'unknown'), 40), 'error', null,
      case when p_test then 'Test run' end, sqlerrm, v_start);
    return -1;
  end;

  if v_done > 0 or p_test then
    perform public.automation_log(p_job, 'ok', v_done,
      case when p_test then 'Test run: ' else '' end ||
      case
        when v_done = 0 then 'worked, nothing was due'
        when p_job = 'telegram-poll' then 'Handled ' || v_done || ' bot message(s)'
        when p_job = 'housekeeping' then 'Copied ' || v_done || ' failed call(s)'
        when p_job = 'push-reminders' then 'Queued ' || v_done || ' phone notification(s)'
        else 'Sent ' || v_done || ' Telegram message(s)'
      end, null, v_start);
  end if;
  return v_done;
end $$;

-- The admin's "Test all" button: runs each database job once now and logs every result.
-- Safe to press: the reminders only send what is due and never send the same one twice.
create or replace function public.automation_test_all()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_job    text;
  v_done   integer;
  v_error  text;
  v_out    jsonb := '[]'::jsonb;
begin
  if not public.is_app_admin() then
    raise exception 'Only the admin can run this' using errcode = '42501';
  end if;
  foreach v_job in array array['telegram-reminders', 'ufc-reminders', 'push-reminders', 'telegram-poll', 'housekeeping'] loop
    -- Phone notifications are in their own file; skip them on a database that doesn't have it.
    if v_job = 'push-reminders' and to_regprocedure('public.push_queue_due()') is null then
      continue;
    end if;
    v_done := public.automation_run(v_job, true);
    v_error := null;
    if v_done = -1 then
      select r.error into v_error from public.automation_runs r
      where r.job = v_job and r.status = 'error' order by coalesce(r.finished_at, r.started_at) desc, r.id desc limit 1;
    end if;
    v_out := v_out || jsonb_build_object(
      'job', v_job,
      'status', case when v_done = -1 then 'error' when v_done = -2 then 'busy' else 'ok' end,
      'items', case when v_done >= 0 then v_done end,
      'error', v_error);
  end loop;
  return v_out;
end $$;

revoke execute on function public.automation_log(text, text, integer, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.automation_account(uuid) from public, anon, authenticated;
revoke execute on function public.automation_housekeeping() from public, anon, authenticated;
revoke execute on function public.automation_run(text, boolean) from public, anon, authenticated;
revoke execute on function public.automation_test_all() from public, anon;
grant execute on function public.automation_test_all() to authenticated;

-- ---------------------------------------------------------------------------
-- The GitHub "UFC refresh" job logs its result through the refresh route
-- ---------------------------------------------------------------------------

create or replace function public.ufc_log_refresh(p_secret text, p_ok boolean, p_saved integer default null,
                                                  p_note text default null, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'ufc_refresh_secret'
  order by created_at desc limit 1;
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform public.automation_log('ufc-refresh', case when p_ok then 'ok' else 'error' end,
                                p_saved, p_note, case when p_ok then null else coalesce(p_error, 'Failed') end);
end $$;

revoke execute on function public.ufc_log_refresh(text, boolean, integer, text, text) from public, authenticated;
-- The refresh route calls this with the publishable key; the secret check above guards it.
grant execute on function public.ufc_log_refresh(text, boolean, integer, text, text) to anon;

-- ---------------------------------------------------------------------------
-- The admin's Automations screen
-- ---------------------------------------------------------------------------

create or replace function public.automation_overview(p_limit integer default 150)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 150), 1), 500);
begin
  if not public.is_app_admin() then
    raise exception 'Only the admin can see this' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'now', now(),
    -- Each Flow State pg_cron job and its history over the last day.
    'cron', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', j.jobname,
        'schedule', j.schedule,
        'active', j.active,
        'job', substring(j.command from 'automation_run\(''([a-z0-9-]+)''\)'),
        'lastRunAt', h.last_run_at,
        'lastStatus', h.last_status,
        'runs24h', h.runs_24h,
        'failed24h', h.failed_24h,
        'lastFailureAt', h.last_failure_at,
        'lastFailure', h.last_failure
      ) order by j.jobname)
      from cron.job j
      left join lateral (
        select
          (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) as last_run_at,
          (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) as last_status,
          (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '1 day') as runs_24h,
          (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '1 day'
             and d.status = 'failed') as failed_24h,
          f.start_time as last_failure_at,
          left(f.return_message, 500) as last_failure
        from (select null) x
        left join lateral (
          select d.start_time, d.return_message from cron.job_run_details d
          where d.jobid = j.jobid and d.status = 'failed' order by d.start_time desc limit 1
        ) f on true
      ) h on true
      where j.jobname like 'flowstate-%'
    ), '[]'::jsonb),
    -- Per job in the log: the last good run, the last problem and how many problems in the last day.
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'job', s.job,
        'lastOkAt', s.last_ok_at,
        'lastProblemAt', s.last_problem_at,
        'lastProblem', s.last_problem,
        'lastProblemStatus', s.last_problem_status,
        'problems24h', s.problems_24h,
        'items24h', s.items_24h
      ) order by s.job)
      from (
        select
          r.job,
          max(r.started_at) filter (where r.status = 'ok') as last_ok_at,
          -- A repeated problem keeps its first time in started_at and its latest in finished_at.
          max(coalesce(r.finished_at, r.started_at)) filter (where r.status <> 'ok') as last_problem_at,
          (select coalesce(p.error, p.note) from public.automation_runs p
            where p.job = r.job and p.status <> 'ok' order by coalesce(p.finished_at, p.started_at) desc limit 1) as last_problem,
          (select p.status from public.automation_runs p
            where p.job = r.job and p.status <> 'ok' order by coalesce(p.finished_at, p.started_at) desc limit 1) as last_problem_status,
          coalesce(sum(r.repeats) filter (where r.status <> 'ok'
                   and coalesce(r.finished_at, r.started_at) > now() - interval '1 day'), 0) as problems_24h,
          coalesce(sum(r.items) filter (where r.status = 'ok' and r.started_at > now() - interval '1 day'), 0) as items_24h
        from public.automation_runs r
        group by r.job
      ) s
    ), '[]'::jsonb),
    -- The newest rows of the log.
    'runs', coalesce((
      select jsonb_agg(to_jsonb(x) - 'ref' order by coalesce(x.finished_at, x.started_at) desc, x.id desc)
      from (select * from public.automation_runs
            order by coalesce(finished_at, started_at) desc, id desc limit v_limit) x
    ), '[]'::jsonb)
  );
end $$;

revoke execute on function public.automation_overview(integer) from public, anon;
grant execute on function public.automation_overview(integer) to authenticated;

-- ---------------------------------------------------------------------------
-- The jobs: same as in telegram_reminders.sql and ufc_reminders.sql, plus one line that logs the
-- per-account (or per-message) errors they skip past. Keep these three in step with those files.
-- ---------------------------------------------------------------------------

create or replace function public.telegram_send_due_reminders(p_force boolean default false, p_user uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s       record;
  r       record;
  v_today date;
  v_hour  integer;
  v_max   integer;
  v_key   text;
  v_lines text[];
  v_sent  integer := 0;
begin
  for s in select * from public.telegram_settings where enabled and (p_user is null or user_id = p_user) loop
    begin
      v_today := (now() at time zone s.timezone)::date;
      v_hour  := extract(hour from now() at time zone s.timezone)::integer;
      select coalesce(max(d), 0) into v_max from unnest(s.days_before) d;

      -- 1) Daily digest of due dates.
      v_key := 'digest:' || v_today;
      if p_force or (v_hour >= s.send_hour and not exists (
           select 1 from public.telegram_sent ts where ts.user_id = s.user_id and ts.key = v_key)) then

        select array_agg(line order by days_left, title) into v_lines
        from (
          select
            x.title,
            x.days_left,
            case
              when x.days_left < 0 then '🔴 <b>' || public.telegram_html_escape(x.title) || '</b> — overdue by '
                   || -x.days_left || case when x.days_left = -1 then ' day' else ' days' end
              when x.days_left = 0 then '⏰ <b>' || public.telegram_html_escape(x.title) || '</b> — due TODAY'
              when x.days_left = 1 then '🟠 <b>' || public.telegram_html_escape(x.title) || '</b> — due tomorrow'
              else '🟡 <b>' || public.telegram_html_escape(x.title) || '</b> — due in ' || x.days_left || ' days'
            end
            || ' (' || to_char(x.due, 'Dy DD Mon YYYY') || ')'
            || ' · <i>' || public.telegram_html_escape(x.project) || '</i>' as line
          from (
            select
              t.data->>'title' as title,
              coalesce(p.data->>'name', 'Inbox') as project,
              (t.data->>'dueDate')::date as due,
              (t.data->>'dueDate')::date - v_today as days_left,
              case when t.data->>'telegramSnoozedUntil' ~ '^\d{4}-\d{2}-\d{2}$'
                   then (t.data->>'telegramSnoozedUntil')::date end as snoozed_until
            from public.tasks t
            left join public.projects p on p.user_id = t.user_id and p.id = t.data->>'projectId'
            where t.user_id = s.user_id
              -- the project has Telegram reminders on, or this one task does
              and (coalesce((p.data->>'telegramReminders')::boolean, false)
                   or coalesce((t.data->>'telegramReminders')::boolean, false))
              and not coalesce((t.data->>'isCompleted')::boolean, false)
              and not coalesce((t.data->>'telegramMuted')::boolean, false)
              and t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$'
          ) x
          where (x.snoozed_until is null or x.snoozed_until <= v_today)
            and (x.days_left < 0
             or x.days_left = any(s.days_before)
             or x.snoozed_until = v_today            -- snoozed yesterday: remind today
             or (p_force and x.days_left <= v_max))
        ) lines;

        if v_lines is not null then
          perform public.telegram_send(
            s.chat_id,
            '📋 <b>FlowState reminders</b>' || chr(10) || chr(10) || array_to_string(v_lines, chr(10))
            || chr(10) || chr(10) || 'Send /reminders to mark tasks done, snooze them or turn them off.');
          v_sent := v_sent + 1;
        elsif p_force then
          perform public.telegram_send(s.chat_id,
            '✅ FlowState is connected. Nothing in your Telegram projects is due in the next ' || v_max || ' days.');
          v_sent := v_sent + 1;
        end if;

        if not p_force then
          insert into public.telegram_sent (user_id, key) values (s.user_id, v_key) on conflict do nothing;
        end if;
      end if;

      -- 2) A task's own reminder time has passed (looks back one day so a missed run still catches it).
      --    Any task with a Reminder time, in any project: setting one means "nudge me".
      for r in
        select t.id, t.data->>'title' as title, t.data->>'reminderAt' as reminder_at, t.data->>'dueDate' as due
        from public.tasks t
        where t.user_id = s.user_id
          and t.data->>'reminderAt' ~ '^\d{4}-\d{2}-\d{2}T'
          and not coalesce((t.data->>'isCompleted')::boolean, false)
          and not coalesce((t.data->>'telegramMuted')::boolean, false)
          and t.data->>'reminderAt' is not null
          and (t.data->>'reminderAt')::timestamptz <= now()
          and (t.data->>'reminderAt')::timestamptz > now() - interval '1 day'
          and not exists (
            select 1 from public.telegram_sent ts
            where ts.user_id = s.user_id and ts.key = 'at:' || t.id || ':' || (t.data->>'reminderAt'))
      loop
        perform public.telegram_send(
          s.chat_id,
          '🔔 <b>Reminder:</b> ' || public.telegram_html_escape(r.title)
          || coalesce(' (due ' || to_char(r.due::date, 'Dy DD Mon YYYY') || ')', ''));
        insert into public.telegram_sent (user_id, key)
        values (s.user_id, 'at:' || r.id || ':' || r.reminder_at) on conflict do nothing;
        v_sent := v_sent + 1;
      end loop;
    exception when others then
      -- One bad row (e.g. a mistyped time zone) must not stop the others.
      -- A manual test run (p_force) shows the error instead.
      if p_force then raise; end if;
      raise warning 'telegram reminders failed for user %: %', s.user_id, sqlerrm;
      -- Shown on the admin's Automations screen (supabase/automation_runs.sql).
      perform public.automation_log('telegram-reminders', 'warning', null, null,
        'Account ' || public.automation_account(s.user_id) || ': ' || sqlerrm);
    end;
  end loop;

  -- Keep the log small.
  delete from public.telegram_sent where sent_at < now() - interval '400 days';
  return v_sent;
end $$;

create or replace function public.telegram_webhook(p_secret text, p_update jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
  v_id     bigint := (p_update->>'update_id')::bigint;
  v_seen   bigint;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'telegram_webhook_secret'
  order by created_at desc limit 1;
  if v_secret is null or p_secret is distinct from v_secret then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select next_offset into v_seen from public.telegram_bot_state where id = 1 for update;
  if v_id is not null and v_id < v_seen then return 0; end if;
  update public.telegram_bot_state set next_offset = greatest(next_offset, coalesce(v_id + 1, 0)) where id = 1;

  return public.telegram_handle_update(p_update);
exception
  when insufficient_privilege then raise;
  when others then
    -- Answer Telegram with success anyway, so it doesn't retry a message that can never work.
    raise warning 'telegram webhook update % failed: %', v_id, sqlerrm;
    -- Shown on the admin's Automations screen (supabase/automation_runs.sql).
    perform public.automation_log('telegram-webhook', 'error', null, null,
      'Bot message ' || coalesce(v_id::text, '?') || ' failed: ' || sqlerrm);
    return 0;
end $$;

create or replace function public.ufc_send_reminders()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s        record;
  ev       record;
  v_today  date;
  v_hour   integer;
  v_key    text;
  v_title  text;
  v_times  text;
  v_fights text;
  v_text   text;
  v_sent   integer := 0;
begin
  -- Most minutes nothing is due: stop after one small look at the events table.
  if not exists (
    select 1 from public.ufc_events
    where starts_at > now() - interval '5 minutes' and starts_at < now() + interval '2 days'
  ) or not exists (select 1 from public.ufc_reminder_users) then
    return 0;
  end if;

  for s in
    select t.* from public.telegram_settings t
    join public.ufc_reminder_users u on u.user_id = t.user_id
    where t.enabled
  loop
    begin
      v_today := (now() at time zone s.timezone)::date;
      v_hour  := extract(hour from now() at time zone s.timezone)::integer;

      for ev in
        select * from public.ufc_events
        where starts_at > now() - interval '5 minutes' and starts_at < now() + interval '2 days'
        order by starts_at
      loop
        v_title := '<b>' || public.telegram_html_escape(ev.name)
                   || coalesce(': ' || public.telegram_html_escape(ev.headline), '') || '</b>';
        v_times := 'First fight ' || to_char(ev.starts_at at time zone s.timezone, 'Dy DD Mon, HH12:MI AM')
                   || coalesce(' · Main card ' || to_char(ev.main_card_at at time zone s.timezone, 'HH12:MI AM'), '');

        -- 1) The day before, at the account's usual reminder hour.
        v_key := 'ufc:' || ev.slug || ':eve';
        if (ev.starts_at at time zone s.timezone)::date = v_today + 1
           and v_hour >= s.send_hour
           and not exists (select 1 from public.telegram_sent ts where ts.user_id = s.user_id and ts.key = v_key) then
          select string_agg('• ' || public.telegram_html_escape(f->>'red') || ' vs ' || public.telegram_html_escape(f->>'blue')
                            || coalesce(' <i>(' || public.telegram_html_escape(f->>'weight') || ')</i>', ''), E'\n' order by n)
            into v_fights
          from jsonb_array_elements(ev.fights) with ordinality as x(f, n)
          -- The main card when UFC has split the card, otherwise the top five fights.
          where case when ev.fights @> '[{"card": "Main Card"}]' then f->>'card' = 'Main Card' else n <= 5 end;
          v_text := '🥊 Tomorrow: ' || v_title || E'\n' || v_times
                    || coalesce(E'\n' || public.telegram_html_escape(ev.venue), '')
                    || coalesce(E'\n\n<b>Fights</b>\n' || v_fights, '');
          perform public.telegram_send(s.chat_id, v_text);
          insert into public.telegram_sent (user_id, key) values (s.user_id, v_key) on conflict do nothing;
          v_sent := v_sent + 1;
        end if;

        -- 2) 10 minutes before the first fight.
        v_key := 'ufc:' || ev.slug || ':soon';
        if now() >= ev.starts_at - interval '10 minutes'
           and not exists (select 1 from public.telegram_sent ts where ts.user_id = s.user_id and ts.key = v_key) then
          v_text := '🔔 Starting in 10 minutes: ' || v_title || E'\n' || v_times;
          perform public.telegram_send(s.chat_id, v_text);
          insert into public.telegram_sent (user_id, key) values (s.user_id, v_key) on conflict do nothing;
          v_sent := v_sent + 1;
        end if;
      end loop;
    exception when others then
      -- One account's bad setting (e.g. an unknown time zone) never stops the others.
      raise warning 'ufc reminders for %: %', s.user_id, sqlerrm;
      -- Shown on the admin's Automations screen (supabase/automation_runs.sql).
      perform public.automation_log('ufc-reminders', 'warning', null, null,
        'Account ' || public.automation_account(s.user_id) || ': ' || sqlerrm);
    end;
  end loop;
  return v_sent;
end $$;

-- ---------------------------------------------------------------------------
-- pg_cron: run the jobs through the logger, and the housekeeping every 30 minutes
-- (re-running this file just updates the jobs)
-- ---------------------------------------------------------------------------

select cron.schedule('flowstate-telegram-reminders', '*/5 * * * *', $$select public.automation_run('telegram-reminders')$$);
select cron.schedule('flowstate-telegram-poll', '10 seconds', $$select public.automation_run('telegram-poll')$$);
select cron.schedule('flowstate-ufc-reminders', '* * * * *', $$select public.automation_run('ufc-reminders')$$);
select cron.schedule('flowstate-automation-housekeeping', '*/30 * * * *', $$select public.automation_run('housekeeping')$$);
