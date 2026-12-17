-- FlowState: Telegram reminders for important due dates (licence, bank card, passport renewals, ...).
--
-- How it works
--   * In the app, edit a project (Browse -> project -> pencil) and tick "Telegram reminders", or switch on
--     "Telegram reminders" for a single task in its Reminder box (task field telegramReminders).
--   * Every 5 minutes pg_cron runs public.telegram_send_due_reminders(), which
--       - once a day, at send_hour in your time zone, sends one message listing the open tasks of those
--         projects (and switched-on tasks) that are due in exactly 30, 14, 7, 3, 1 or 0 days (days_before), or are overdue;
--       - sends a ping when any task's own "Reminder" time (reminderAt) has passed.
--   * Messages go out through one shared Telegram bot. Its token is kept in Supabase Vault, never in a table.
--   * Every account links its own Telegram chat from the app (Settings -> Telegram -> Connect): the app opens
--     t.me/<bot>?start=<one-time code>, the person taps Start, and the bot saves that chat for that account.
--   * Telegram delivers bot messages instantly to the telegram-webhook Edge Function
--     (supabase/functions/telegram-webhook), which hands them to public.telegram_webhook(). If no webhook
--     is set, public.telegram_poll_updates() polls getUpdates every 10 seconds instead. Each account only ever gets
--     reminders about its own tasks.
--   * Bot commands: /reminders /today /upcoming /overdue /projects /time /stop /start /help, with buttons
--     under each listed task (done, snooze 1 day, turn reminders off/on for that task).
--
-- Run this whole file ONCE in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again. Then do the 3 setup statements at the bottom (they hold your own values).

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Where to send, per user. Only the database itself reads this (no app access).
create table if not exists public.telegram_settings (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  chat_id     text not null,
  timezone    text not null default 'UTC',          -- IANA name, e.g. 'Asia/Colombo', 'Europe/London'
  send_hour   smallint not null default 8 check (send_hour between 0 and 23),
  days_before integer[] not null default '{30,14,7,3,1,0}',
  enabled     boolean not null default true,
  updated_at  timestamptz not null default now()
);

-- What was already sent, so nothing is sent twice.
create table if not exists public.telegram_sent (
  user_id uuid not null references auth.users(id) on delete cascade,
  key     text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.telegram_settings enable row level security;
alter table public.telegram_sent enable row level security;
revoke all on table public.telegram_settings, public.telegram_sent from anon, authenticated;

create or replace function public.telegram_html_escape(t text)
returns text language sql immutable set search_path = '' as $$
  select replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;')
$$;

-- Queue one Telegram message (pg_net sends it in the background). Returns the pg_net request id;
-- the reply shows up in net._http_response with that id.
create or replace function public.telegram_send(p_chat_id text, p_text text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
  v_id bigint;
begin
  select decrypted_secret into v_token
  from vault.decrypted_secrets where name = 'telegram_bot_token'
  order by created_at desc limit 1;
  if v_token is null then
    raise exception 'Telegram bot token missing. Run: select vault.create_secret(''<token>'', ''telegram_bot_token'');';
  end if;

  select net.http_post(
    url     := 'https://api.telegram.org/bot' || v_token || '/sendMessage',
    body    := jsonb_build_object(
                 'chat_id', p_chat_id,
                 'text', p_text,
                 'parse_mode', 'HTML',
                 'disable_web_page_preview', true),
    headers := '{"Content-Type": "application/json"}'::jsonb
  ) into v_id;
  return v_id;
end $$;

-- The scheduled job. p_force = true sends the digest right now (ignores the hour and "already sent today")
-- and lists everything due within the longest lead time, which is handy for a test.
-- p_user limits the run to one account (used by the app's "Send test" button).
drop function if exists public.telegram_send_due_reminders(boolean);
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

revoke execute on function public.telegram_send(text, text) from public, anon, authenticated;
revoke execute on function public.telegram_send_due_reminders(boolean, uuid) from public, anon, authenticated;

-- Run every 5 minutes (re-running this file just updates the job).
-- supabase/automation_runs.sql changes this job to run through public.automation_run(), which logs each
-- run that sent something or failed; run that file again after this one.
select cron.schedule(
  'flowstate-telegram-reminders',
  '*/5 * * * *',
  $$select public.telegram_send_due_reminders()$$
);

-- ---------------------------------------------------------------------------
-- Linking each account to its own Telegram chat
-- ---------------------------------------------------------------------------

-- Bot username (filled in automatically from Telegram's getMe) and the long-poll position.
create table if not exists public.telegram_bot_state (
  id               smallint primary key default 1 check (id = 1),
  bot_username     text,
  next_offset      bigint not null default 0,
  poll_request_id  bigint,
  poll_started_at  timestamptz,
  getme_request_id bigint
);
insert into public.telegram_bot_state (id) values (1) on conflict do nothing;

-- One-time codes the app puts in the t.me link. Valid for 1 hour.
create table if not exists public.telegram_link_codes (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  code       text not null unique,
  timezone   text not null default 'UTC',
  created_at timestamptz not null default now()
);

alter table public.telegram_bot_state enable row level security;
alter table public.telegram_link_codes enable row level security;
revoke all on table public.telegram_bot_state, public.telegram_link_codes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Bot commands: /reminders /today /upcoming /overdue /projects /time /stop /start /help
-- and the buttons under each listed task (✅ done, 💤 snooze 1 day, 🔕 turn off / 🔔 back on).
-- ---------------------------------------------------------------------------

-- Commands version already sent to Telegram's setMyCommands (the "/" menu). Bump it in
-- telegram_poll_updates() when the list changes.
alter table public.telegram_bot_state add column if not exists commands_version integer not null default 0;
-- Set while Telegram delivers updates to the webhook (see telegram_use_webhook below).
alter table public.telegram_bot_state add column if not exists webhook_url text;

-- Any Bot API call (pg_net, in the background). Returns the pg_net request id.
create or replace function public.telegram_api(p_method text, p_body jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
begin
  select decrypted_secret into v_token
  from vault.decrypted_secrets where name = 'telegram_bot_token'
  order by created_at desc limit 1;
  if v_token is null then raise exception 'Telegram bot token missing'; end if;
  return net.http_post(
    url     := 'https://api.telegram.org/bot' || v_token || '/' || p_method,
    body    := p_body,
    headers := '{"Content-Type": "application/json"}'::jsonb);
end $$;

-- Open tasks of one account that Telegram reminds about: tasks in projects with "Telegram reminders" on,
-- tasks with their own Telegram switch on (telegram_on), and any task with a Reminder time (reminderAt).
drop function if exists public.telegram_user_tasks(uuid, date);
create or replace function public.telegram_user_tasks(p_user uuid, p_today date)
returns table (
  id text, title text, project text, due date, days_left integer,
  reminder_at timestamptz, muted boolean, snoozed_until date, recurring boolean, telegram_on boolean)
language sql stable security definer set search_path = '' as $$
  select * from (
  select
    t.id,
    coalesce(nullif(t.data->>'title', ''), 'Untitled') as title,
    coalesce(p.data->>'name', 'Inbox') as project,
    d.due,
    d.due - p_today as days_left,
    case when t.data->>'reminderAt' ~ '^\d{4}-\d{2}-\d{2}T' then (t.data->>'reminderAt')::timestamptz end as reminder_at,
    coalesce((t.data->>'telegramMuted')::boolean, false) as muted,
    case when t.data->>'telegramSnoozedUntil' ~ '^\d{4}-\d{2}-\d{2}$'
         then (t.data->>'telegramSnoozedUntil')::date end as snoozed_until,
    jsonb_typeof(t.data->'recurrence') = 'object' as recurring,
    coalesce((p.data->>'telegramReminders')::boolean, false)
      or coalesce((t.data->>'telegramReminders')::boolean, false) as telegram_on
  from public.tasks t
  left join public.projects p on p.user_id = t.user_id and p.id = t.data->>'projectId'
  cross join lateral (
    select case when t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$' then (t.data->>'dueDate')::date end as due) d
  where t.user_id = p_user
    and not coalesce((t.data->>'isCompleted')::boolean, false)
  ) x
  where x.telegram_on or x.reminder_at is not null
$$;

-- When the next reminder about a task goes out: the next daily digest that mentions it,
-- or its own reminder time, whichever is first. Null when nothing is coming.
create or replace function public.telegram_next_reminder(
  s public.telegram_settings, p_due date, p_snoozed date, p_reminder_at timestamptz)
returns timestamptz language plpgsql stable set search_path = '' as $$
declare
  v_today date := (now() at time zone s.timezone)::date;
  v_hour  integer := extract(hour from now() at time zone s.timezone)::integer;
  v_base  date;
  v_day   date;
  v_at    timestamptz;
begin
  -- Today's digest only if its hour hasn't come yet.
  v_base := case when v_hour < s.send_hour then v_today else v_today + 1 end;
  if p_snoozed is not null and p_snoozed >= v_base then
    v_day := p_snoozed;
  elsif p_due is not null then
    select min(c) into v_day
    from (select p_due - k as c from unnest(s.days_before) k
          union all select greatest(v_base, p_due + 1)) cands  -- overdue: every day
    where c >= v_base;
  end if;
  if v_day is not null then
    v_at := (v_day + make_interval(hours => s.send_hour)) at time zone s.timezone;
  end if;
  if p_reminder_at > now() and (v_at is null or p_reminder_at < v_at) then
    v_at := p_reminder_at;
  end if;
  return v_at;
end $$;

create or replace function public.telegram_due_text(p_due date, p_days integer, p_today date)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_due is null then 'no due date'
    else to_char(p_due, 'Dy DD Mon') || case when extract(year from p_due) <> extract(year from p_today)
                                             then to_char(p_due, ' YYYY') else '' end
      || ' · ' || case
        when p_days < -1 then '<b>overdue by ' || -p_days || ' days</b>'
        when p_days = -1 then '<b>overdue by 1 day</b>'
        when p_days = 0 then '<b>today</b>'
        when p_days = 1 then 'tomorrow'
        else 'in ' || p_days || ' days'
      end
  end
$$;

-- Builds a task list message. p_view: r = /reminders, t = /today, u = /upcoming, o = /overdue.
-- Returns {text, reply_markup}.
create or replace function public.telegram_render(p_user uuid, p_view text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s        public.telegram_settings;
  r        record;
  v_today  date;
  v_n      integer := 0;
  v_more   integer := 0;
  v_lines  text := '';
  v_kb     jsonb := '[]'::jsonb;
  v_proj   text;
  v_muted  boolean := false;
  v_next   timestamptz;
  v_head   text;
  v_empty  text;
  v_title  text;
  v_max    constant integer := 20;
begin
  select * into s from public.telegram_settings where user_id = p_user;
  v_today := (now() at time zone s.timezone)::date;

  v_head := case p_view
    when 'r' then '🔔 <b>Your reminders</b>'
    when 't' then '📅 <b>Due today</b>'
    when 'u' then '🗓 <b>Due in the next 7 days</b>'
    else '🔴 <b>Overdue</b>' end;
  v_empty := case p_view
    when 'r' then 'No open tasks with reminders. In FlowState, switch on "Telegram reminders" for a project or a task, or give a task a Reminder time.'
    when 't' then 'Nothing due today 🎉'
    when 'u' then 'Nothing due in the next 7 days.'
    else 'Nothing overdue 🎉' end;

  for r in
    select * from public.telegram_user_tasks(p_user, v_today) t
    where case p_view
      when 'r' then (t.telegram_on and t.due is not null) or t.reminder_at > now()
      when 't' then t.telegram_on and t.days_left = 0
      when 'u' then t.telegram_on and t.days_left between 1 and 7
      else t.telegram_on and t.days_left < 0 end
    order by
      case when p_view = 'r' then t.muted end,
      case when p_view = 'r' then lower(t.project) end,
      t.due nulls last, lower(t.title)
  loop
    v_n := v_n + 1;
    if v_n > v_max then v_more := v_more + 1; continue; end if;

    if p_view = 'r' then
      if r.muted and not v_muted then
        v_muted := true;
        v_lines := v_lines || chr(10) || '🔕 <b>Turned off</b>' || chr(10);
      elsif not r.muted and r.project is distinct from v_proj then
        v_proj := r.project;
        v_lines := v_lines || chr(10) || '📁 <b>' || public.telegram_html_escape(r.project) || '</b>' || chr(10);
      end if;
    end if;

    v_title := r.title;
    if length(v_title) > 60 then v_title := left(v_title, 58) || '…'; end if;
    v_lines := v_lines || v_n || '. ' || public.telegram_html_escape(v_title)
      || case when r.recurring then ' 🔁' else '' end
      || case when r.muted and p_view <> 'r' then ' 🔕' else '' end
      || chr(10) || '      📅 ' || public.telegram_due_text(r.due, r.days_left, v_today);
    if p_view <> 'r' then
      v_lines := v_lines || ' · <i>' || public.telegram_html_escape(r.project) || '</i>';
    end if;
    if not r.muted then
      v_next := public.telegram_next_reminder(s, case when r.telegram_on then r.due end,
                                              case when r.telegram_on then r.snoozed_until end, r.reminder_at);
      v_lines := v_lines || chr(10) || '      ⏰ next: '
        || coalesce(to_char(v_next at time zone s.timezone,
             case when extract(year from v_next at time zone s.timezone) = extract(year from v_today)
                  then 'Dy DD Mon HH24:MI' else 'Dy DD Mon YYYY HH24:MI' end), 'none');
    end if;
    v_lines := v_lines || chr(10);

    if length(r.id) <= 60 then
      v_kb := v_kb || jsonb_build_array(jsonb_build_array(
        jsonb_build_object('text', '✅ ' || v_n, 'callback_data', 'd:' || p_view || ':' || r.id),
        jsonb_build_object('text', '💤 ' || v_n, 'callback_data', 's:' || p_view || ':' || r.id),
        jsonb_build_object('text', case when r.muted then '🔔 ' else '🔕 ' end || v_n,
                           'callback_data', 'm:' || p_view || ':' || r.id)));
    end if;
  end loop;

  if v_n = 0 then
    v_lines := chr(10) || v_empty;
  else
    if v_more > 0 then
      v_lines := v_lines || chr(10) || '…and ' || v_more || ' more. Open FlowState to see them all.' || chr(10);
    end if;
    v_lines := v_lines || chr(10) || '<i>✅ done · 💤 snooze 1 day · 🔕 turn off reminders · 🔔 turn back on</i>';
  end if;
  if not s.enabled then
    v_lines := v_lines || chr(10) || chr(10) || '⏸ Reminders are paused. Send /start to turn them back on.';
  end if;

  return jsonb_build_object(
    'text', v_head || chr(10) || v_lines,
    'reply_markup', jsonb_build_object('inline_keyboard', v_kb));
end $$;

create or replace function public.telegram_render_projects(p_user uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  s       public.telegram_settings;
  v_today date;
  v_lines text;
begin
  select * into s from public.telegram_settings where user_id = p_user;
  v_today := (now() at time zone s.timezone)::date;
  select string_agg(
           '📁 <b>' || public.telegram_html_escape(x.name) || '</b>' || chr(10) || '      '
           || x.open || case when x.open = 1 then ' open task' else ' open tasks' end
           || case when x.week > 0 then ' · ' || x.week || ' due this week' else '' end
           || case when x.overdue > 0 then ' · 🔴 ' || x.overdue || ' overdue' else '' end,
           chr(10) order by lower(x.name))
    into v_lines
  from (
    select coalesce(p.data->>'name', 'Project') as name,
           count(t.id) as open,
           count(t.id) filter (where (t.data->>'dueDate')::date - v_today between 0 and 7) as week,
           count(t.id) filter (where (t.data->>'dueDate')::date < v_today) as overdue
    from public.projects p
    left join public.tasks t
      on t.user_id = p.user_id and t.data->>'projectId' = p.id
     and not coalesce((t.data->>'isCompleted')::boolean, false)
     and (t.data->>'dueDate' is null or t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$')
    where p.user_id = p_user and coalesce((p.data->>'telegramReminders')::boolean, false)
    group by p.id, p.data->>'name'
  ) x;
  return '📂 <b>Projects with Telegram reminders</b>' || chr(10) || chr(10)
    || coalesce(v_lines,
         'None yet. In FlowState, open a project, tap the pencil and switch on "Telegram reminders".');
end $$;

create or replace function public.telegram_help_text(p_linked boolean)
returns text language sql immutable set search_path = '' as $$
  select case when p_linked then
    '🤖 <b>FlowState bot</b>' || chr(10) || chr(10)
    || '/reminders: every task with Telegram reminders or a Reminder time, by project' || chr(10)
    || '/today: tasks due today' || chr(10)
    || '/upcoming: tasks due in the next 7 days' || chr(10)
    || '/overdue: overdue tasks' || chr(10)
    || '/projects: projects with Telegram reminders on' || chr(10)
    || '/time: show or change your daily reminder time (e.g. /time 7 or /time 6pm)' || chr(10)
    || '/stop: pause reminders · /start: resume them' || chr(10) || chr(10)
    || 'Under each listed task: ✅ mark done · 💤 snooze 1 day · 🔕 turn off reminders for it.'
  else
    'Hi! This chat isn''t connected yet. Open FlowState → Settings → Telegram and tap Connect.'
  end
$$;

-- Runs a tapped button. Returns the short note Telegram shows at the top of the chat.
create or replace function public.telegram_task_action(p_user uuid, p_action text, p_task text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  s       public.telegram_settings;
  t       public.tasks;
  v_today date;
  v_now   text := to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
  v_rem   timestamptz;
begin
  select * into s from public.telegram_settings where user_id = p_user;
  v_today := (now() at time zone s.timezone)::date;
  select * into t from public.tasks where user_id = p_user and id = p_task for update;
  if not found then return 'That task no longer exists.'; end if;
  if coalesce((t.data->>'isCompleted')::boolean, false) then return 'Already done ✅'; end if;

  if p_action = 'd' then
    if jsonb_typeof(t.data->'recurrence') = 'object' then
      return 'This task repeats. Mark it done in FlowState so the next one gets scheduled.';
    end if;
    update public.tasks
      set data = t.data || jsonb_build_object('isCompleted', true, 'status', 'done', 'completedAt', v_now),
          updated_at = now()
      where user_id = p_user and id = p_task;
    insert into public.activity_logs (user_id, id, data)
    select p_user, l.id, jsonb_build_object(
      'id', l.id, 'userId', 'user-default', 'taskId', p_task, 'taskTitle', coalesce(t.data->>'title', ''),
      'actionType', 'COMPLETED', 'metadata', jsonb_build_object('note', 'Marked done from Telegram'),
      'createdAt', v_now)
    from (select 'log-' || (extract(epoch from now()) * 1000)::bigint || '-'
                 || substr(md5(random()::text), 1, 5) as id) l
    on conflict do nothing;
    return '✅ Done: ' || left(coalesce(t.data->>'title', ''), 150);

  elsif p_action = 's' then
    -- No digest mention until tomorrow, and push a task reminder time that has just passed (or is
    -- coming up within a day) to this time tomorrow.
    if t.data->>'reminderAt' ~ '^\d{4}-\d{2}-\d{2}T' then v_rem := (t.data->>'reminderAt')::timestamptz; end if;
    update public.tasks
      set data = t.data
            || jsonb_build_object('telegramSnoozedUntil', to_char(v_today + 1, 'YYYY-MM-DD'))
            || case when v_rem > now() - interval '1 day' and v_rem < now() + interval '1 day'
                    then jsonb_build_object('reminderAt',
                           to_char((now() + interval '1 day') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
                    else '{}'::jsonb end,
          updated_at = now()
      where user_id = p_user and id = p_task;
    return '💤 Snoozed until tomorrow';

  elsif p_action = 'm' then
    if coalesce((t.data->>'telegramMuted')::boolean, false) then
      update public.tasks set data = t.data - 'telegramMuted', updated_at = now()
        where user_id = p_user and id = p_task;
      return '🔔 Reminders back on for this task';
    end if;
    update public.tasks set data = t.data || '{"telegramMuted": true}'::jsonb, updated_at = now()
      where user_id = p_user and id = p_task;
    return '🔕 No more reminders for this task';
  end if;
  return 'Unknown button';
end $$;

-- Handles one message sent to the bot by a chat (everything except the /start <code> link).
create or replace function public.telegram_handle_command(p_chat text, p_text text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s      public.telegram_settings;
  v_cmd  text := lower(coalesce(substring(p_text from '^/([A-Za-z_]+)'), ''));
  v_arg  text := trim(regexp_replace(p_text, '^/\S*\s*', ''));
  v_msg  jsonb;
  v_m    text[];
  v_h    integer;
begin
  select * into s from public.telegram_settings where chat_id = p_chat limit 1;

  if v_cmd = 'stop' then
    update public.telegram_settings set enabled = false, updated_at = now() where chat_id = p_chat;
    perform public.telegram_send(p_chat,
      '🔕 Reminders are paused. Send /start to turn them back on. Commands like /reminders still work.');
    return;
  end if;

  if s.user_id is null then
    perform public.telegram_send(p_chat, public.telegram_help_text(false));
    return;
  end if;

  -- Reminders are part of the Tasks app (see "App access" in schema.sql).
  if not public.user_has_app(s.user_id, 'tasks') then
    perform public.telegram_send(p_chat,
      '🔒 Your FlowState account doesn''t have the Tasks app right now, so I have no tasks to show. '
      || 'Ask the FlowState admin to switch it on.');
    return;
  end if;

  if v_cmd in ('reminders', 'today', 'upcoming', 'overdue') then
    v_msg := public.telegram_render(s.user_id,
      case v_cmd when 'reminders' then 'r' when 'today' then 't' when 'upcoming' then 'u' else 'o' end);
    perform public.telegram_api('sendMessage', jsonb_build_object(
      'chat_id', p_chat, 'text', v_msg->>'text', 'parse_mode', 'HTML',
      'disable_web_page_preview', true, 'reply_markup', v_msg->'reply_markup'));

  elsif v_cmd = 'projects' then
    perform public.telegram_send(p_chat, public.telegram_render_projects(s.user_id));

  elsif v_cmd = 'time' then
    if v_arg = '' then
      perform public.telegram_send(p_chat,
        '⏰ Your daily reminder comes at <b>' || lpad(s.send_hour::text, 2, '0') || ':00</b> ('
        || public.telegram_html_escape(s.timezone) || ').' || chr(10)
        || 'To change it, send e.g. /time 7, /time 18:00 or /time 6pm.');
      return;
    end if;
    v_m := regexp_match(lower(v_arg), '^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$');
    if v_m is not null then
      v_h := v_m[1]::integer;
      if v_m[3] is not null then
        v_h := case when v_h between 1 and 12 then v_h % 12 + case when v_m[3] = 'pm' then 12 else 0 end end;
      end if;
    end if;
    if v_h is null or v_h > 23 then
      perform public.telegram_send(p_chat, 'I didn''t get that time. Try /time 7, /time 18:00 or /time 6pm.');
      return;
    end if;
    update public.telegram_settings set send_hour = v_h, updated_at = now() where user_id = s.user_id;
    perform public.telegram_send(p_chat,
      '⏰ Daily reminder set to <b>' || lpad(v_h::text, 2, '0') || ':00</b> ('
      || public.telegram_html_escape(s.timezone) || ').'
      || case when coalesce(v_m[2], '00') <> '00' then chr(10) || 'Reminders go out on the hour, so minutes are ignored.' else '' end);

  elsif v_cmd = 'start' then
    update public.telegram_settings set enabled = true, updated_at = now() where user_id = s.user_id;
    perform public.telegram_send(p_chat,
      case when s.enabled then '👋 You''re connected and reminders are on.'
           else '🔔 Reminders are back on.' end
      || chr(10) || chr(10) || public.telegram_help_text(true));

  else
    perform public.telegram_send(p_chat, public.telegram_help_text(true));
  end if;
end $$;

-- Handles a tapped button: runs it, shows a short note and refreshes the list it was under.
create or replace function public.telegram_handle_callback(q jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s       public.telegram_settings;
  v_chat  text := q->'message'->'chat'->>'id';
  v_parts text[] := regexp_match(coalesce(q->>'data', ''), '^([dsm]):([rtuo]):(.+)$');
  v_note  text;
  v_msg   jsonb;
begin
  select * into s from public.telegram_settings where chat_id = v_chat limit 1;
  if s.user_id is null or v_parts is null then
    perform public.telegram_api('answerCallbackQuery', jsonb_build_object(
      'callback_query_id', q->>'id', 'text', 'This chat isn''t connected to FlowState.'));
    return;
  end if;
  if not public.user_has_app(s.user_id, 'tasks') then
    perform public.telegram_api('answerCallbackQuery', jsonb_build_object(
      'callback_query_id', q->>'id', 'text', 'Your FlowState account doesn''t have the Tasks app right now.'));
    return;
  end if;

  v_note := public.telegram_task_action(s.user_id, v_parts[1], v_parts[3]);
  perform public.telegram_api('answerCallbackQuery', jsonb_build_object(
    'callback_query_id', q->>'id', 'text', left(v_note, 190)));

  v_msg := public.telegram_render(s.user_id, v_parts[2]);
  perform public.telegram_api('editMessageText', jsonb_build_object(
    'chat_id', v_chat, 'message_id', (q->'message'->>'message_id')::bigint,
    'text', v_msg->>'text', 'parse_mode', 'HTML', 'disable_web_page_preview', true,
    'reply_markup', v_msg->'reply_markup'));
end $$;

revoke execute on function public.telegram_api(text, jsonb), public.telegram_user_tasks(uuid, date),
  public.telegram_render(uuid, text), public.telegram_render_projects(uuid),
  public.telegram_task_action(uuid, text, text), public.telegram_handle_command(text, text),
  public.telegram_handle_callback(jsonb)
  from public, anon, authenticated;

-- Handles one update from Telegram (a message or a tapped button). Used by both the webhook
-- (instant, supabase/functions/telegram-webhook) and the polling fallback below.
-- Returns 1 when it did something.
create or replace function public.telegram_handle_update(u jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_text  text;
  v_chat  text;
  v_code  public.telegram_link_codes;
begin
  if u ? 'callback_query' then
    if u->'callback_query'->'message'->'chat'->>'type' = 'private' then
      perform public.telegram_handle_callback(u->'callback_query');
      return 1;
    end if;
    return 0;
  end if;

  v_text := trim(coalesce(u->'message'->>'text', ''));
  v_chat := u->'message'->'chat'->>'id';
  if v_chat is null or u->'message'->'chat'->>'type' <> 'private' then return 0; end if;

  if v_text ~ '^/start\s+[A-Za-z0-9_-]{16,64}$' then
    select * into v_code from public.telegram_link_codes
    where code = regexp_replace(v_text, '^/start\s+', '') and created_at > now() - interval '1 hour';
    if found then
      -- A chat belongs to one account at a time.
      delete from public.telegram_settings where chat_id = v_chat and user_id <> v_code.user_id;
      insert into public.telegram_settings (user_id, chat_id, timezone)
      values (v_code.user_id, v_chat, v_code.timezone)
      on conflict (user_id) do update
        set chat_id = excluded.chat_id, timezone = excluded.timezone, enabled = true, updated_at = now();
      delete from public.telegram_link_codes where user_id = v_code.user_id;
      perform public.telegram_send(v_chat,
        '✅ <b>Connected to FlowState.</b>' || chr(10)
        || 'You''ll get a message each morning about tasks due soon in projects with "Telegram reminders" switched on.'
        || chr(10) || chr(10) || public.telegram_help_text(true));
    elsif exists (select 1 from public.telegram_settings where chat_id = v_chat) then
      perform public.telegram_send(v_chat,
        '✅ This chat is already connected to FlowState. Send /help to see what I can do.');
    else
      perform public.telegram_send(v_chat,
        'That link has expired. Open FlowState → Settings → Telegram and tap Connect again.');
    end if;
  else
    perform public.telegram_handle_command(v_chat, v_text);
  end if;
  return 1;
end $$;

-- Webhook entry point, called by the telegram-webhook Edge Function with the secret Telegram sent in
-- the X-Telegram-Bot-Api-Secret-Token header. Skips updates it has already seen (Telegram retries).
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

-- Polling fallback (getUpdates): reads the answer of the previous call and asks for the next batch.
-- pg_net is asynchronous, so each run handles what the run before it requested.
-- Does nothing while a webhook is set (Telegram allows only one of the two).
create or replace function public.telegram_poll_updates()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st      public.telegram_bot_state;
  v_token text;
  v_resp  record;
  u       jsonb;
  v_done  integer := 0;
begin
  select decrypted_secret into v_token
  from vault.decrypted_secrets where name = 'telegram_bot_token'
  order by created_at desc limit 1;
  if v_token is null then return 0; end if;

  select * into st from public.telegram_bot_state where id = 1 for update;

  -- Bot username, once.
  if st.bot_username is null then
    if st.getme_request_id is not null then
      select status_code, content into v_resp from net._http_response where id = st.getme_request_id;
      if found and v_resp.status_code = 200 then
        update public.telegram_bot_state
          set bot_username = (v_resp.content::jsonb)->'result'->>'username', getme_request_id = null
          where id = 1;
      elsif found then
        update public.telegram_bot_state set getme_request_id = null where id = 1;
      end if;
    else
      update public.telegram_bot_state
        set getme_request_id = net.http_get(url := 'https://api.telegram.org/bot' || v_token || '/getMe')
        where id = 1;
    end if;
  end if;

  -- Command list for Telegram's "/" menu, once per version.
  if st.commands_version < 1 then
    perform public.telegram_api('setMyCommands', jsonb_build_object('commands', jsonb_build_array(
      jsonb_build_object('command', 'reminders', 'description', 'All tasks with reminders on'),
      jsonb_build_object('command', 'today',     'description', 'Tasks due today'),
      jsonb_build_object('command', 'upcoming',  'description', 'Tasks due in the next 7 days'),
      jsonb_build_object('command', 'overdue',   'description', 'Overdue tasks'),
      jsonb_build_object('command', 'projects',  'description', 'Projects with Telegram reminders on'),
      jsonb_build_object('command', 'time',      'description', 'Show or change your daily reminder time'),
      jsonb_build_object('command', 'stop',      'description', 'Pause reminders'),
      jsonb_build_object('command', 'start',     'description', 'Resume reminders'),
      jsonb_build_object('command', 'help',      'description', 'List all commands'))));
    update public.telegram_bot_state set commands_version = 1 where id = 1;
  end if;

  if st.webhook_url is not null then return 0; end if;

  -- Handle the previous getUpdates answer.
  if st.poll_request_id is not null then
    select status_code, content into v_resp from net._http_response where id = st.poll_request_id;
    if not found then
      if st.poll_started_at > now() - interval '2 minutes' then
        return 0; -- still waiting for Telegram
      end if;
    elsif v_resp.status_code = 200 then
      for u in select * from jsonb_array_elements(coalesce((v_resp.content::jsonb)->'result', '[]'::jsonb)) loop
        st.next_offset := greatest(st.next_offset, (u->>'update_id')::bigint + 1);
        begin  -- one bad update must not block the ones after it
          v_done := v_done + public.telegram_handle_update(u);
        exception when others then
          raise warning 'telegram update % failed: %', u->>'update_id', sqlerrm;
        end;
      end loop;
    end if;
  end if;

  -- Ask for the next batch.
  update public.telegram_bot_state
    set next_offset = st.next_offset,
        poll_request_id = net.http_get(
          url := 'https://api.telegram.org/bot' || v_token || '/getUpdates?timeout=0&allowed_updates=%5B%22message%22%2C%22callback_query%22%5D&offset=' || st.next_offset),
        poll_started_at = now()
    where id = 1;

  delete from public.telegram_link_codes where created_at < now() - interval '1 day';
  return v_done;
end $$;

-- Switches the bot to the webhook (p_url = the telegram-webhook Edge Function URL), or back to
-- polling (p_url = null). Creates the webhook secret in Vault the first time.
create or replace function public.telegram_use_webhook(p_url text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
begin
  if p_url is null then
    update public.telegram_bot_state set webhook_url = null, poll_request_id = null where id = 1;
    return public.telegram_api('deleteWebhook', '{}'::jsonb);
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'telegram_webhook_secret'
  order by created_at desc limit 1;
  if v_secret is null then
    v_secret := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
    perform vault.create_secret(v_secret, 'telegram_webhook_secret');
  end if;

  update public.telegram_bot_state set webhook_url = p_url where id = 1;
  return public.telegram_api('setWebhook', jsonb_build_object(
    'url', p_url,
    'secret_token', v_secret,
    'allowed_updates', jsonb_build_array('message', 'callback_query'),
    'drop_pending_updates', false));
end $$;


revoke execute on function public.telegram_poll_updates(), public.telegram_handle_update(jsonb),
  public.telegram_use_webhook(text), public.telegram_webhook(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.telegram_webhook(text, jsonb) to service_role;

-- ---- Functions the app calls (signed-in user only, always their own row) ----

-- Status for the Telegram card in the app.
create or replace function public.telegram_my_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'bot_username', (select bot_username from public.telegram_bot_state where id = 1),
    'linked', s.user_id is not null,
    'enabled', coalesce(s.enabled, false),
    'timezone', s.timezone,
    'send_hour', s.send_hour)
  from (select 1) one
  left join public.telegram_settings s on s.user_id = auth.uid()
$$;

-- New one-time code for the t.me/<bot>?start=<code> link.
create or replace function public.telegram_create_link_code(p_timezone text default 'UTC')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code text := replace(gen_random_uuid()::text, '-', '');
  v_tz   text := coalesce(nullif(p_timezone, ''), 'UTC');
  v_old  text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then v_tz := 'UTC'; end if;
  -- Tapping Connect again within 45 minutes gives the same link, so an earlier link keeps working.
  select code into v_old from public.telegram_link_codes
  where user_id = auth.uid() and created_at > now() - interval '45 minutes';
  if v_old is not null then
    update public.telegram_link_codes set timezone = v_tz where user_id = auth.uid();
    return jsonb_build_object(
      'code', v_old,
      'bot_username', (select bot_username from public.telegram_bot_state where id = 1));
  end if;
  insert into public.telegram_link_codes (user_id, code, timezone) values (auth.uid(), v_code, v_tz)
  on conflict (user_id) do update set code = excluded.code, timezone = excluded.timezone, created_at = now();
  return jsonb_build_object(
    'code', v_code,
    'bot_username', (select bot_username from public.telegram_bot_state where id = 1));
end $$;

-- Change reminder hour / time zone / on-off.
create or replace function public.telegram_update_my_settings(
  p_send_hour integer default null, p_timezone text default null, p_enabled boolean default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_timezone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown time zone %', p_timezone;
  end if;
  update public.telegram_settings set
    send_hour  = coalesce(p_send_hour, send_hour),
    timezone   = coalesce(p_timezone, timezone),
    enabled    = coalesce(p_enabled, enabled),
    updated_at = now()
  where user_id = auth.uid();
end $$;

create or replace function public.telegram_unlink_me()
returns void language sql security definer set search_path = '' as $$
  delete from public.telegram_settings where user_id = auth.uid();
  delete from public.telegram_link_codes where user_id = auth.uid();
$$;

-- "Send test": sends this account's digest now.
create or replace function public.telegram_send_my_test()
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  return public.telegram_send_due_reminders(true, auth.uid());
end $$;

revoke execute on function public.telegram_my_status(), public.telegram_create_link_code(text),
  public.telegram_update_my_settings(integer, text, boolean), public.telegram_unlink_me(),
  public.telegram_send_my_test() from public, anon;
grant execute on function public.telegram_my_status(), public.telegram_create_link_code(text),
  public.telegram_update_my_settings(integer, text, boolean), public.telegram_unlink_me(),
  public.telegram_send_my_test() to authenticated;

-- ---- App access (see "App access" in schema.sql) ----
-- Reminders are part of the Tasks app: an account without Tasks can't have them switched on
-- (this covers the daily digest, "Send test" and /start), and losing Tasks switches them off.
-- Getting Tasks back leaves them off until the user turns them on again.
create or replace function public.telegram_settings_need_tasks()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.enabled and not public.user_has_app(new.user_id, 'tasks') then
    new.enabled := false;
  end if;
  return new;
end $$;

drop trigger if exists telegram_settings_need_tasks on public.telegram_settings;
create trigger telegram_settings_need_tasks before insert or update on public.telegram_settings
  for each row execute function public.telegram_settings_need_tasks();

create or replace function public.telegram_tasks_access_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.user_has_app(new.user_id, 'tasks') then
    update public.telegram_settings set enabled = false, updated_at = now()
    where user_id = new.user_id and enabled;
  end if;
  return new;
end $$;

drop trigger if exists telegram_tasks_access_changed on public.app_access;
create trigger telegram_tasks_access_changed after update on public.app_access
  for each row execute function public.telegram_tasks_access_changed();

revoke execute on function public.telegram_settings_need_tasks(), public.telegram_tasks_access_changed()
  from public, anon, authenticated;

-- Every 10 seconds so the bot answers quickly (pg_cron 1.5+ accepts '<n> seconds').
select cron.schedule('flowstate-telegram-poll', '10 seconds', $$select public.telegram_poll_updates()$$);

-- ---------------------------------------------------------------------------
-- SETUP (once, by the app owner): put the bot token from @BotFather in Vault.
-- ---------------------------------------------------------------------------
--      select vault.create_secret('123456789:AA...your-token...', 'telegram_bot_token');
--    (To change it later: select vault.update_secret(id, 'new-token') from vault.secrets where name = 'telegram_bot_token';)
--
-- Everyone then connects their own chat in the app (Settings -> Telegram -> Connect). Nothing else to set.
-- The bot must not have a webhook set (getUpdates and webhooks can't be used together).
--
-- Check Telegram's answers if something seems off:
--      select status_code, left(content, 300) from net._http_response order by created desc limit 5;
--
-- Remove jobs:  select cron.unschedule('flowstate-telegram-reminders'); select cron.unschedule('flowstate-telegram-poll');
