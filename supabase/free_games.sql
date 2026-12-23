-- Flow State > Game Tracker > Free now: Telegram alerts when a PC game goes free to keep
-- (Epic Games Store, Steam, GOG, Ubisoft, itch.io and others).
--
-- What this adds:
--   * public.free_game_offers       the games that are free now. A GitHub Actions job calls
--                                   /api/games/free/refresh twice a day (10:00 and 22:00 Sri Lanka time),
--                                   which reads Epic's free games feed and GamerPower's giveaways and
--                                   saves them here through public.free_games_save().
--   * public.free_game_alert_users  the accounts that turned on "Telegram alerts" on the Free now tab.
--   * public.free_games_save()      saves the list and sends each account ONE message with the games that
--                                   are new to it, through the same bot as the task reminders. A game is
--                                   sent once for each free period: it isn't sent again on later runs while
--                                   it stays free, and it is sent again only when the same game is given away
--                                   again later (after it was gone from the list for more than 3 days).
--
-- Needs supabase/schema.sql (user_has_app), supabase/telegram_reminders.sql (telegram_settings,
-- telegram_sent, telegram_send) and the vault secret 'ufc_refresh_secret' from supabase/ufc_reminders.sql
-- (the GitHub job sends the same repository secret, UFC_REFRESH_SECRET). Logs to the admin's Automations
-- screen when supabase/automation_runs.sql is there.
-- Run this whole file in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. It is safe to run again.

create table if not exists public.free_game_offers (
  key           text primary key check (length(key) between 3 and 200),
  store         text not null check (store ~ '^[a-z]{2,12}$'),
  slug          text not null,
  title         text not null,
  url           text not null check (url ~ '^https://'),
  image         text check (image is null or image ~ '^https://'),
  starts_at     timestamptz,
  ends_at       timestamptz,
  worth         text,
  -- The key of the first row of this free period (the same game seen again with another start
  -- time, e.g. from the other source, belongs to the same period and isn't sent again).
  alert_key     text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now()
);

create index if not exists free_game_offers_store_slug_idx on public.free_game_offers (store, slug, last_seen_at desc);

create table if not exists public.free_game_alert_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.free_game_offers enable row level security;
alter table public.free_game_alert_users enable row level security;
-- Only the functions below read or write these tables.
revoke all on table public.free_game_offers, public.free_game_alert_users from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The switch on the Free now tab
-- ---------------------------------------------------------------------------

create or replace function public.free_games_my_alerts()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  return jsonb_build_object(
    'on', exists (select 1 from public.free_game_alert_users u where u.user_id = v_user),
    'linked', exists (select 1 from public.telegram_settings s where s.user_id = v_user and s.enabled),
    'lastCheck', (select max(last_seen_at) from public.free_game_offers)
  );
end $$;

create or replace function public.free_games_set_my_alerts(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not public.user_has_app(v_user, 'games') then
    raise exception 'Game Tracker is not switched on for this account' using errcode = '42501';
  end if;
  if p_on then
    insert into public.free_game_alert_users (user_id) values (v_user) on conflict do nothing;
  else
    delete from public.free_game_alert_users where user_id = v_user;
  end if;
end $$;

revoke execute on function public.free_games_my_alerts() from public, anon;
revoke execute on function public.free_games_set_my_alerts(boolean) from public, anon;
grant execute on function public.free_games_my_alerts() to authenticated;
grant execute on function public.free_games_set_my_alerts(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The twice-daily check: save the list, then send what's new
-- ---------------------------------------------------------------------------

-- The Telegram text for one game: name (linked), store, and until when it's free in the account's time zone.
create or replace function public.free_games_line(o public.free_game_offers, p_timezone text)
returns text language sql stable set search_path = '' as $$
  select '• <a href="' || replace(public.telegram_html_escape(o.url), '"', '&quot;') || '">'
         || public.telegram_html_escape(o.title) || '</a> on '
         || case o.store when 'epic' then 'Epic Games' when 'steam' then 'Steam' when 'gog' then 'GOG'
                         when 'ubisoft' then 'Ubisoft' when 'itch' then 'itch.io' when 'indiegala' then 'IndieGala' when 'ea' then 'EA app'
                         when 'battlenet' then 'Battle.net' else 'PC' end
         || coalesce(' <s>' || public.telegram_html_escape(o.worth) || '</s>', '')
         || coalesce(E'\n   Free until ' || to_char(o.ends_at at time zone p_timezone, 'Dy DD Mon, HH12:MI AM'), '')
$$;

-- p_secret must match the vault secret 'ufc_refresh_secret' (or 'free_games_secret', if you'd rather
-- give this job its own). p_offers is the list from lib/freeGames.ts offersToSave():
-- [{key, store, title, url, image, startsAt, endsAt, worth}]. Returns {saved, new, sent}.
create or replace function public.free_games_save(p_secret text, p_offers jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
  v_run    timestamptz := now();
  o        jsonb;
  v_key    text;
  v_store  text;
  v_slug   text;
  v_alert  text;
  v_saved  integer := 0;
  v_new    integer := 0;
  v_sent   integer := 0;
  s        record;
  v_lines  text[];
  v_keys   text[];
  v_total  integer;
  v_text   text;
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name in ('free_games_secret', 'ufc_refresh_secret')
  order by (name = 'free_games_secret') desc, created_at desc limit 1;
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_offers) <> 'array' or jsonb_array_length(p_offers) > 100 then
    raise exception 'Expected a list of at most 100 games';
  end if;

  for o in select * from jsonb_array_elements(p_offers) loop
    v_key   := left(o->>'key', 200);
    v_store := o->>'store';
    continue when v_key is null or length(v_key) < 3 or coalesce(v_store, '') !~ '^[a-z]{2,12}$'
               or coalesce(o->>'title', '') = '' or coalesce(o->>'url', '') !~ '^https://';
    -- The key is "store:slug:start-day" (lib/freeGames.ts offerKey).
    v_slug := split_part(v_key, ':', 2);

    if exists (select 1 from public.free_game_offers f where f.key = v_key) then
      update public.free_game_offers set
        title = left(o->>'title', 150), url = left(o->>'url', 500),
        image = case when o->>'image' ~ '^https://' then left(o->>'image', 500) end,
        starts_at = (o->>'startsAt')::timestamptz, ends_at = (o->>'endsAt')::timestamptz,
        worth = left(o->>'worth', 20), last_seen_at = v_run
      where key = v_key;
    else
      -- Same game in the same store seen in the last 3 days: the same free period.
      select f.alert_key into v_alert from public.free_game_offers f
      where f.store = v_store and f.slug = v_slug and f.last_seen_at > v_run - interval '3 days'
      order by f.last_seen_at desc limit 1;
      if v_alert is null then
        v_alert := v_key;
        v_new := v_new + 1;
      end if;
      insert into public.free_game_offers (key, store, slug, title, url, image, starts_at, ends_at, worth, alert_key,
                                           first_seen_at, last_seen_at)
      values (v_key, v_store, v_slug, left(o->>'title', 150), left(o->>'url', 500),
              case when o->>'image' ~ '^https://' then left(o->>'image', 500) end,
              (o->>'startsAt')::timestamptz, (o->>'endsAt')::timestamptz, left(o->>'worth', 20), v_alert,
              v_run, v_run);
      v_alert := null;
    end if;
    v_saved := v_saved + 1;
  end loop;

  -- Old offers are kept 30 days, long enough to know a game was already sent in this free period.
  delete from public.free_game_offers where last_seen_at < v_run - interval '30 days';

  -- One message per account with the games it hasn't been sent in this free period.
  for s in
    select t.* from public.telegram_settings t
    join public.free_game_alert_users u on u.user_id = t.user_id
    where t.enabled and public.user_has_app(t.user_id, 'games')
  loop
    begin
      select array_agg(public.free_games_line(f, s.timezone) order by f.ends_at nulls last, f.title),
             array_agg(distinct 'freegame:' || f.alert_key), count(*)
        into v_lines, v_keys, v_total
      from public.free_game_offers f
      where f.last_seen_at = v_run
        and (f.ends_at is null or f.ends_at > v_run)
        and not exists (select 1 from public.telegram_sent ts
                        where ts.user_id = s.user_id and ts.key = 'freegame:' || f.alert_key)
        -- Two rows of one period seen in the same run (both sources): list it once.
        and f.key = (select min(f2.key) from public.free_game_offers f2
                     where f2.alert_key = f.alert_key and f2.last_seen_at = v_run);
      continue when coalesce(v_total, 0) = 0;

      v_text := '🎮 <b>' || case when v_total = 1 then 'A game just went free' else v_total || ' games just went free' end
                || '</b>' || E'\n\n' || array_to_string(v_lines[1:12], E'\n')
                || case when v_total > 12 then E'\n\n…and ' || (v_total - 12) || ' more on Game Tracker › Free now.' else '' end
                || E'\n\nClaim it in the store before it ends and it''s yours to keep.';
      perform public.telegram_send(s.chat_id, v_text);
      insert into public.telegram_sent (user_id, key) select s.user_id, k from unnest(v_keys) k on conflict do nothing;
      v_sent := v_sent + 1;
    exception when others then
      -- One account's bad setting (e.g. an unknown time zone) never stops the others.
      raise warning 'free games alert for %: %', s.user_id, sqlerrm;
      if to_regprocedure('public.automation_log(text,text,integer,text,text,timestamptz)') is not null then
        perform public.automation_log('free-games', 'warning', null, null,
          'Account ' || public.automation_account(s.user_id) || ': ' || sqlerrm);
      end if;
    end;
  end loop;

  if to_regprocedure('public.automation_log(text,text,integer,text,text,timestamptz)') is not null then
    perform public.automation_log('free-games', 'ok', v_sent,
      v_saved || ' free now, ' || v_new || ' new, ' || v_sent || ' Telegram message' || case when v_sent = 1 then '' else 's' end
      || coalesce(' (' || p_note || ')', ''));
  end if;
  return jsonb_build_object('saved', v_saved, 'new', v_new, 'sent', v_sent);
end $$;

revoke execute on function public.free_games_line(public.free_game_offers, text) from public, anon, authenticated;
revoke execute on function public.free_games_save(text, jsonb, text) from public, authenticated;
-- The refresh route calls this with the publishable key; the secret check above guards it.
grant execute on function public.free_games_save(text, jsonb, text) to anon;
