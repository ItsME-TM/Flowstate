-- Tests for supabase/tech_news.sql on plain Postgres (see scripts/test-sql.sh).
\set ON_ERROR_STOP 1
set client_min_messages = warning;

delete from vault.decrypted_secrets;
delete from net.sent;
select vault.create_secret('refresh-secret', 'ufc_refresh_secret');
select vault.create_secret('bot-token', 'telegram_bot_token');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'reader@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'notrending@example.com');
insert into public.app_access (user_id, role, apps) values
  ('00000000-0000-0000-0000-0000000000e1', 'user', array['tasks', 'songs']),
  ('00000000-0000-0000-0000-0000000000e2', 'user', array['tasks'])
on conflict (user_id) do update set role = excluded.role, apps = excluded.apps;
insert into public.telegram_settings (user_id, chat_id, timezone) values
  ('00000000-0000-0000-0000-0000000000e1', '511', 'Asia/Colombo'),
  ('00000000-0000-0000-0000-0000000000e2', '522', 'UTC')
on conflict (user_id) do update set chat_id = excluded.chat_id, enabled = true;

create or replace function pg_temp.stories(p_from int, p_to int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('key', 'site/' || i, 'title', 'Story <' || i || '>', 'url', 'https://site.example/' || i,
                                      'source', 'Rust', 'summary', case when i = 1 then 'A & B' end) order by i)
  from generate_series(p_from, p_to) i
$$;
create or replace function pg_temp.last_text() returns text language sql as $$
  select body->>'text' from net.sent order by id desc limit 1
$$;

-- 1) A wrong secret sends nothing.
do $$ begin
  begin
    perform public.tech_news_send('wrong', pg_temp.stories(1, 5));
    raise exception '1: wrong secret was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 2) The switch needs Trending.
do $$ begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', true);
  begin
    perform public.tech_news_set_my_daily(true);
    raise exception '2: account without Trending turned it on';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  if (public.tech_news_my_daily()->>'on')::boolean then raise exception '2: on before it was turned on'; end if;
  perform public.tech_news_set_my_daily(true);
  if not (public.tech_news_my_daily()->>'on')::boolean then raise exception '2: switch not on'; end if;
end $$;
insert into public.tech_news_users (user_id) values ('00000000-0000-0000-0000-0000000000e2');

-- 3) One message with the first 3 stories, escaped; unsafe links are skipped.
do $$ declare r jsonb; t text; begin
  r := public.tech_news_send('refresh-secret',
         jsonb_build_array(jsonb_build_object('key', 'bad', 'title', 'Bad', 'url', 'javascript:alert(1)')) || pg_temp.stories(1, 6));
  if (r->>'sent')::int <> 1 or (select count(*) from net.sent) <> 1 then raise exception '3: got %', r; end if;
  t := pg_temp.last_text();
  if t not like '%1. <a href="https://site.example/1">Story &lt;1&gt;</a>%A &amp; B%2. %Story &lt;2&gt;%3. %Story &lt;3&gt;%' then raise exception '3: text %', t; end if;
  if t like '%Story &lt;4&gt;%' or t like '%Bad%' then raise exception '3: too much in %', t; end if;
end $$;

-- 4) A second run on the same day sends nothing.
do $$ declare r jsonb; begin
  r := public.tech_news_send('refresh-secret', pg_temp.stories(1, 6));
  if (r->>'sent')::int <> 0 or (select count(*) from net.sent) <> 1 then raise exception '4: sent twice in a day'; end if;
end $$;

-- 5) The next day: the next 3, never a repeat. A day with nothing new sends nothing.
do $$ declare r jsonb; t text; begin
  update public.telegram_sent set key = 'technews-day:2000-01-01' where key like 'technews-day:%';
  r := public.tech_news_send('refresh-secret', pg_temp.stories(1, 6));
  t := pg_temp.last_text();
  if (r->>'sent')::int <> 1 or t not like '%1. %Story &lt;4&gt;%Story &lt;6&gt;%' or t like '%Story &lt;3&gt;%' then raise exception '5: got % %', r, t; end if;
  delete from public.telegram_sent where key like 'technews-day:%';
  r := public.tech_news_send('refresh-secret', pg_temp.stories(1, 6));
  if (r->>'sent')::int <> 0 then raise exception '5: repeated old news'; end if;
end $$;

-- 6) Turned off: nothing more.
do $$ declare r jsonb; begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', true);
  perform public.tech_news_set_my_daily(false);
  r := public.tech_news_send('refresh-secret', pg_temp.stories(7, 9));
  if (r->>'sent')::int <> 0 then raise exception '6: sent after it was turned off'; end if;
end $$;

select 'tech news: all checks passed';

-- Leave the shared tables as the later tests expect them.
delete from public.tech_news_users;
delete from public.telegram_sent where key like 'technews%';
delete from public.telegram_settings where user_id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
delete from public.app_access where user_id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e2');
delete from net.sent;
delete from vault.decrypted_secrets;
