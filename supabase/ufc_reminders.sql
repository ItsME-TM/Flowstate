-- Flow State > Trending > UFC: Telegram reminders for upcoming UFC events.
--
-- What this adds:
--   * public.ufc_events          the upcoming events and their fight cards. A GitHub Actions job calls
--                                /api/trending/ufc/refresh three times a week, which reads UFC's own event
--                                pages and saves them here through public.ufc_save_events().
--   * public.ufc_reminder_users  the accounts that turned on "Telegram reminders" on the UFC tab.
--   * public.ufc_send_reminders() runs every minute (pg_cron) and sends, through the same Telegram
--                                bot as the task reminders (public.telegram_send):
--                                  - the day before each event, at the account's usual reminder hour
--                                  - 10 minutes before the first fight of the night
--                                Each message goes once (public.telegram_sent).
--
-- Needs supabase/telegram_reminders.sql first (telegram_settings, telegram_sent, telegram_send).
-- Run this whole file in the Supabase dashboard: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again. Then run the one setup statement at the bottom with your own secret.

create table if not exists public.ufc_events (
  slug         text primary key check (slug ~ '^[a-z0-9-]+$'),
  name         text not null,
  headline     text,
  starts_at    timestamptz not null,          -- first fight of the night
  main_card_at timestamptz,
  venue        text,
  url          text,
  cards        jsonb not null default '[]',   -- [{name, at, on}]
  fights       jsonb not null default '[]',   -- [{card, weight, red, blue, redRank, blueRank}]
  updated_at   timestamptz not null default now()
);

create table if not exists public.ufc_reminder_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.ufc_events enable row level security;
alter table public.ufc_reminder_users enable row level security;
-- Only the functions below read or write these tables.
revoke all on table public.ufc_events, public.ufc_reminder_users from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The switch on the UFC tab
-- ---------------------------------------------------------------------------

create or replace function public.ufc_my_reminders()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  return jsonb_build_object(
    'on', exists (select 1 from public.ufc_reminder_users u where u.user_id = v_user),
    'linked', exists (select 1 from public.telegram_settings s where s.user_id = v_user and s.enabled)
  );
end $$;

create or replace function public.ufc_set_my_reminders(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if p_on then
    insert into public.ufc_reminder_users (user_id) values (v_user) on conflict do nothing;
  else
    delete from public.ufc_reminder_users where user_id = v_user;
  end if;
end $$;

revoke execute on function public.ufc_my_reminders() from public, anon;
revoke execute on function public.ufc_set_my_reminders(boolean) from public, anon;
grant execute on function public.ufc_my_reminders() to authenticated;
grant execute on function public.ufc_set_my_reminders(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Saving the events (called by the refresh, three times a week)
-- ---------------------------------------------------------------------------

-- p_secret must match the vault secret 'ufc_refresh_secret'; the refresh route passes on the
-- secret that GitHub sends it, so only that job can save events.
-- Every run overwrites the saved events with what UFC lists now, even when nothing changed
-- (updated_at shows the last refresh), and drops upcoming events that UFC no longer lists
-- (cancelled or renamed), so the table only ever holds the latest list.
create or replace function public.ufc_save_events(p_secret text, p_events jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
  e        jsonb;
  v_count  integer := 0;
  v_slugs  text[] := '{}';
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'ufc_refresh_secret'
  order by created_at desc limit 1;
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) > 40 then
    raise exception 'Expected a list of at most 40 events';
  end if;

  for e in select * from jsonb_array_elements(p_events) loop
    continue when coalesce(e->>'slug', '') !~ '^[a-z0-9-]+$' or e->>'startsAt' is null;
    insert into public.ufc_events as u (slug, name, headline, starts_at, main_card_at, venue, url, cards, fights, updated_at)
    values (
      e->>'slug',
      left(coalesce(e->>'name', e->>'slug'), 120),
      left(e->>'headline', 200),
      (e->>'startsAt')::timestamptz,
      (e->>'mainCardAt')::timestamptz,
      left(e->>'venue', 200),
      left(e->>'url', 300),
      coalesce(e->'cards', '[]'),
      coalesce(e->'fights', '[]'),
      now()
    )
    on conflict (slug) do update set
      name = excluded.name,
      headline = excluded.headline,
      starts_at = excluded.starts_at,
      main_card_at = excluded.main_card_at,
      venue = excluded.venue,
      url = excluded.url,
      -- Keep the last known fight card if UFC's page didn't load this time.
      cards = case when jsonb_array_length(excluded.cards) > 0 then excluded.cards else u.cards end,
      fights = case when jsonb_array_length(excluded.fights) > 0 then excluded.fights else u.fights end,
      updated_at = now();
    v_count := v_count + 1;
    v_slugs := v_slugs || (e->>'slug');
  end loop;

  -- Upcoming events missing from this run's list were cancelled or renamed: remove them.
  -- Skipped when fewer than 3 events came through (UFC lists about 8), so a page that only
  -- half loaded can't empty the table.
  if v_count >= 3 then
    delete from public.ufc_events where starts_at > now() and not (slug = any (v_slugs));
  end if;
  delete from public.ufc_events where starts_at < now() - interval '3 days';
  return v_count;
end $$;

revoke execute on function public.ufc_save_events(text, jsonb) from public, authenticated;
-- The refresh route calls this with the publishable key; the secret check above guards it.
grant execute on function public.ufc_save_events(text, jsonb) to anon;

-- ---------------------------------------------------------------------------
-- Sending the reminders (every minute)
-- ---------------------------------------------------------------------------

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

revoke execute on function public.ufc_send_reminders() from public, anon, authenticated;

-- Run every minute so the "10 minutes before" message is on time (re-running just updates the job).
-- supabase/automation_runs.sql changes this job to run through public.automation_run(), which logs each
-- run that sent something or failed; run that file again after this one.
select cron.schedule(
  'flowstate-ufc-reminders',
  '* * * * *',
  $$select public.ufc_send_reminders()$$
);

-- ---------------------------------------------------------------------------
-- One-time setup (use your own long random value, and save the same value in GitHub as the
-- repository secret UFC_REFRESH_SECRET):
--   select vault.create_secret('<long random secret>', 'ufc_refresh_secret');
-- ---------------------------------------------------------------------------
