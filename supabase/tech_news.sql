-- Flow State > Trending > Tech: the day's top 3 tech stories on Telegram, once each morning.
--
-- What this adds:
--   * public.tech_news_users        the accounts that turned on "Top 3 on Telegram" on the Tech tab.
--   * public.tech_news_send()       a GitHub Actions job calls /api/trending/tech/daily each morning, which
--                                   ranks the news and passes it here. Each account gets ONE message a day (its
--                                   own calendar day) with the 3 best stories it hasn't been sent before. Run
--                                   again on the same day, it sends nothing.
--
-- Needs supabase/schema.sql (user_has_app), supabase/telegram_reminders.sql (telegram_settings,
-- telegram_sent, telegram_send) and the vault secret 'ufc_refresh_secret' from supabase/ufc_reminders.sql
-- (the GitHub job sends the same repository secret, UFC_REFRESH_SECRET). Logs to the admin's Automations
-- screen when supabase/automation_runs.sql is there.
-- Run this whole file in the Supabase dashboard: SQL Editor -> New query -> paste -> Run. It is safe to run again.

create table if not exists public.tech_news_users (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.tech_news_users enable row level security;
-- Only the functions below read or write this table.
revoke all on table public.tech_news_users from anon, authenticated;

-- ---------------------------------------------------------------------------
-- The switch on the Tech tab
-- ---------------------------------------------------------------------------

create or replace function public.tech_news_my_daily()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  return jsonb_build_object(
    'on', exists (select 1 from public.tech_news_users u where u.user_id = v_user),
    'linked', exists (select 1 from public.telegram_settings s where s.user_id = v_user and s.enabled)
  );
end $$;

create or replace function public.tech_news_set_my_daily(p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'Not signed in';
  end if;
  if not p_on then
    delete from public.tech_news_users where user_id = v_user;
    return;
  end if;
  if not public.user_has_app(v_user, 'songs') then
    raise exception 'Trending is not switched on for this account' using errcode = '42501';
  end if;
  insert into public.tech_news_users (user_id) values (v_user) on conflict do nothing;
end $$;

revoke execute on function public.tech_news_my_daily() from public, anon;
revoke execute on function public.tech_news_set_my_daily(boolean) from public, anon;
grant execute on function public.tech_news_my_daily() to authenticated;
grant execute on function public.tech_news_set_my_daily(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The morning message
-- ---------------------------------------------------------------------------

-- p_secret must match the vault secret 'ufc_refresh_secret'. p_stories is the list from lib/techNews.ts
-- digestStories(), best first: [{key, title, url, source, summary}]. Returns {stories, sent}.
create or replace function public.tech_news_send(p_secret text, p_stories jsonb, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_secret text;
  v_sent   integer := 0;
  s        record;
  v_day    text;
  v_lines  text[];
  v_keys   text[];
begin
  select decrypted_secret into v_secret
  from vault.decrypted_secrets where name = 'ufc_refresh_secret'
  order by created_at desc limit 1;
  if v_secret is null or p_secret is null or p_secret <> v_secret then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_stories) is distinct from 'array' or jsonb_array_length(p_stories) > 50 then
    raise exception 'Expected a list of at most 50 stories';
  end if;
  -- One run at a time: a retried call waits, then finds today's message already sent.
  perform pg_advisory_xact_lock(hashtext('flowstate-tech-news'));

  for s in
    select t.* from public.telegram_settings t
    join public.tech_news_users u on u.user_id = t.user_id
    where t.enabled and public.user_has_app(t.user_id, 'songs')
  loop
    begin
      v_day := 'technews-day:' || to_char(now() at time zone s.timezone, 'YYYY-MM-DD');
      continue when exists (select 1 from public.telegram_sent ts where ts.user_id = s.user_id and ts.key = v_day);

      select array_agg(
               n || '. <a href="' || replace(public.telegram_html_escape(left(url, 500)), '"', '&quot;') || '">'
               || public.telegram_html_escape(left(title, 200)) || '</a>'
               || coalesce(E'\n   ' || public.telegram_html_escape(left(nullif(summary, ''), 200)), '')
               || coalesce(E'\n   <i>' || public.telegram_html_escape(left(nullif(source, ''), 80)) || '</i>', '')
               order by n),
             array_agg('technews:' || key)
        into v_lines, v_keys
      from (
        select row_number() over (order by e.ord) as n, left(e.j->>'key', 300) as key,
               e.j->>'title' as title, e.j->>'url' as url, e.j->>'source' as source, e.j->>'summary' as summary
        from jsonb_array_elements(p_stories) with ordinality as e(j, ord)
        where length(coalesce(e.j->>'key', '')) >= 3 and coalesce(e.j->>'title', '') <> ''
          and coalesce(e.j->>'url', '') ~ '^https://'
          and not exists (select 1 from public.telegram_sent ts
                          where ts.user_id = s.user_id and ts.key = 'technews:' || left(e.j->>'key', 300))
        order by e.ord limit 3
      ) top;
      continue when v_lines is null;

      perform public.telegram_send(s.chat_id,
        '📰 <b>Today''s top tech news</b>' || E'\n\n' || array_to_string(v_lines, E'\n\n')
        || E'\n\nMore on Trending › Tech.');
      insert into public.telegram_sent (user_id, key) select s.user_id, k from unnest(v_keys || v_day) k on conflict do nothing;
      v_sent := v_sent + 1;
    exception when others then
      -- One account's bad setting (e.g. an unknown time zone) never stops the others.
      raise warning 'tech news for %: %', s.user_id, sqlerrm;
      if to_regprocedure('public.automation_log(text,text,integer,text,text,timestamptz)') is not null then
        perform public.automation_log('tech-news', 'warning', null, null,
          'Account ' || public.automation_account(s.user_id) || ': ' || sqlerrm);
      end if;
    end;
  end loop;

  if to_regprocedure('public.automation_log(text,text,integer,text,text,timestamptz)') is not null then
    perform public.automation_log('tech-news', 'ok', v_sent,
      jsonb_array_length(p_stories) || ' stories, ' || v_sent || ' Telegram message' || case when v_sent = 1 then '' else 's' end
      || coalesce(' (' || p_note || ')', ''));
  end if;
  return jsonb_build_object('stories', jsonb_array_length(p_stories), 'sent', v_sent);
end $$;

revoke execute on function public.tech_news_send(text, jsonb, text) from public, authenticated;
-- The daily route calls this with the publishable key; the secret check above guards it.
grant execute on function public.tech_news_send(text, jsonb, text) to anon;
