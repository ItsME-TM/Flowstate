-- FlowState: Telegram reminders for important due dates (licence, bank card, passport renewals, ...).
--
-- How it works
--   * In the app, edit a project (Browse -> project -> pencil) and tick "Telegram reminders".
--   * Every 5 minutes pg_cron runs public.telegram_send_due_reminders(), which
--       - once a day, at send_hour in your time zone, sends one message listing the open tasks of those
--         projects that are due in exactly 30, 14, 7, 3, 1 or 0 days (days_before), or are overdue;
--       - sends a ping when a task's own "Reminder" time (reminderAt) in those projects has passed.
--   * Messages go out through your own Telegram bot. Its token is kept in Supabase Vault, never in a table.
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
create or replace function public.telegram_send_due_reminders(p_force boolean default false)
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
  for s in select * from public.telegram_settings where enabled loop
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
              p.data->>'name' as project,
              (t.data->>'dueDate')::date as due,
              (t.data->>'dueDate')::date - v_today as days_left
            from public.tasks t
            join public.projects p on p.user_id = t.user_id and p.id = t.data->>'projectId'
            where t.user_id = s.user_id
              and coalesce((p.data->>'telegramReminders')::boolean, false)
              and not coalesce((t.data->>'isCompleted')::boolean, false)
              and t.data->>'dueDate' ~ '^\d{4}-\d{2}-\d{2}$'
          ) x
          where x.days_left < 0
             or x.days_left = any(s.days_before)
             or (p_force and x.days_left <= v_max)
        ) lines;

        if v_lines is not null then
          perform public.telegram_send(
            s.chat_id,
            '📋 <b>FlowState reminders</b>' || chr(10) || chr(10) || array_to_string(v_lines, chr(10)));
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
      for r in
        select t.id, t.data->>'title' as title, t.data->>'reminderAt' as reminder_at, t.data->>'dueDate' as due
        from public.tasks t
        join public.projects p on p.user_id = t.user_id and p.id = t.data->>'projectId'
        where t.user_id = s.user_id
          and coalesce((p.data->>'telegramReminders')::boolean, false)
          and not coalesce((t.data->>'isCompleted')::boolean, false)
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
    end;
  end loop;

  -- Keep the log small.
  delete from public.telegram_sent where sent_at < now() - interval '400 days';
  return v_sent;
end $$;

revoke execute on function public.telegram_send(text, text) from public, anon, authenticated;
revoke execute on function public.telegram_send_due_reminders(boolean) from public, anon, authenticated;

-- Run every 5 minutes (re-running this file just updates the job).
select cron.schedule(
  'flowstate-telegram-reminders',
  '*/5 * * * *',
  $$select public.telegram_send_due_reminders()$$
);

-- ---------------------------------------------------------------------------
-- SETUP: run these yourself in the SQL Editor with your own values (do not commit them).
-- ---------------------------------------------------------------------------
-- 1) Bot token from @BotFather, stored encrypted in Vault:
--      select vault.create_secret('123456789:AA...your-token...', 'telegram_bot_token');
--    (To change it later: select vault.update_secret(id, 'new-token') from vault.secrets where name = 'telegram_bot_token';)
--
-- 2) Your chat id and time zone (FlowState has one account, so this picks it):
--      insert into public.telegram_settings (user_id, chat_id, timezone, send_hour)
--      select id, '123456789', 'Asia/Colombo', 8 from auth.users order by created_at limit 1
--      on conflict (user_id) do update
--        set chat_id = excluded.chat_id, timezone = excluded.timezone,
--            send_hour = excluded.send_hour, updated_at = now();
--
-- 3) Test right away (sends everything due in the next 30 days, or a "connected" message):
--      select public.telegram_send_due_reminders(true);
--    If nothing arrives, look at Telegram's answer:
--      select status_code, content from net._http_response order by created desc limit 5;
--
-- Turn it off:  update public.telegram_settings set enabled = false;
-- Remove job:   select cron.unschedule('flowstate-telegram-reminders');
