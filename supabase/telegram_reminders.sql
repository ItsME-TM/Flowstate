-- FlowState: Telegram reminders for important due dates (licence, bank card, passport renewals, ...).
--
-- How it works
--   * In the app, edit a project (Browse -> project -> pencil) and tick "Telegram reminders".
--   * Every 5 minutes pg_cron runs public.telegram_send_due_reminders(), which
--       - once a day, at send_hour in your time zone, sends one message listing the open tasks of those
--         projects that are due in exactly 30, 14, 7, 3, 1 or 0 days (days_before), or are overdue;
--       - sends a ping when a task's own "Reminder" time (reminderAt) in those projects has passed.
--   * Messages go out through one shared Telegram bot. Its token is kept in Supabase Vault, never in a table.
--   * Every account links its own Telegram chat from the app (Browse -> Telegram -> Connect): the app opens
--     t.me/<bot>?start=<one-time code>, the person taps Start, and public.telegram_poll_updates() (every
--     minute) reads the bot's messages and saves that chat for that account. Each account only ever gets
--     reminders about its own tasks. /stop in the bot turns them off.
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
revoke execute on function public.telegram_send_due_reminders(boolean, uuid) from public, anon, authenticated;

-- Run every 5 minutes (re-running this file just updates the job).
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

-- Reads the bot's new messages (answer of the previous call) and asks Telegram for the next batch.
-- pg_net is asynchronous, so each run handles what the run before it requested.
create or replace function public.telegram_poll_updates()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  st      public.telegram_bot_state;
  v_token text;
  v_resp  record;
  u       jsonb;
  v_text  text;
  v_chat  text;
  v_code  public.telegram_link_codes;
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
        v_text := trim(coalesce(u->'message'->>'text', ''));
        v_chat := u->'message'->'chat'->>'id';
        continue when v_chat is null or u->'message'->'chat'->>'type' <> 'private';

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
              || chr(10) || 'Send /stop to turn reminders off.');
          else
            perform public.telegram_send(v_chat,
              'That link has expired. Open FlowState → Browse → Telegram and tap Connect again.');
          end if;
        elsif v_text ~* '^/stop' then
          update public.telegram_settings set enabled = false, updated_at = now() where chat_id = v_chat;
          perform public.telegram_send(v_chat, '🔕 Reminders are off. Turn them back on from FlowState → Browse → Telegram.');
        else
          perform public.telegram_send(v_chat,
            'Hi! To get reminders, open FlowState → Browse → Telegram and tap Connect.');
        end if;
        v_done := v_done + 1;
      end loop;
    end if;
  end if;

  -- Ask for the next batch.
  update public.telegram_bot_state
    set next_offset = st.next_offset,
        poll_request_id = net.http_get(
          url := 'https://api.telegram.org/bot' || v_token || '/getUpdates?timeout=0&allowed_updates=%5B%22message%22%5D&offset=' || st.next_offset),
        poll_started_at = now()
    where id = 1;

  delete from public.telegram_link_codes where created_at < now() - interval '1 day';
  return v_done;
end $$;

revoke execute on function public.telegram_poll_updates() from public, anon, authenticated;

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
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = v_tz) then v_tz := 'UTC'; end if;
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

select cron.schedule('flowstate-telegram-poll', '* * * * *', $$select public.telegram_poll_updates()$$);

-- ---------------------------------------------------------------------------
-- SETUP (once, by the app owner): put the bot token from @BotFather in Vault.
-- ---------------------------------------------------------------------------
--      select vault.create_secret('123456789:AA...your-token...', 'telegram_bot_token');
--    (To change it later: select vault.update_secret(id, 'new-token') from vault.secrets where name = 'telegram_bot_token';)
--
-- Everyone then connects their own chat in the app (Browse -> Telegram -> Connect). Nothing else to set.
-- The bot must not have a webhook set (getUpdates and webhooks can't be used together).
--
-- Check Telegram's answers if something seems off:
--      select status_code, left(content, 300) from net._http_response order by created desc limit 5;
--
-- Remove jobs:  select cron.unschedule('flowstate-telegram-reminders'); select cron.unschedule('flowstate-telegram-poll');
