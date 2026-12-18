-- Tests for public.ufc_save_events (supabase/ufc_reminders.sql) on plain Postgres (see scripts/test-sql.sh).
-- Each block raises an exception when a check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;
select vault.create_secret('ufc-secret', 'ufc_refresh_secret');

create or replace function pg_temp.ev(p_slug text, p_days int, p_name text, p_fights jsonb default '[]')
returns jsonb language sql as $$
  select jsonb_build_object('slug', p_slug, 'name', p_name,
    'startsAt', to_char((now() + make_interval(days => p_days)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'cards', '[]'::jsonb, 'fights', p_fights)
$$;

-- 1) A wrong secret saves nothing.
do $$ begin
  begin
    perform public.ufc_save_events('wrong', jsonb_build_array(pg_temp.ev('ufc-1', 5, 'One')));
    raise exception '1: wrong secret was accepted';
  exception when insufficient_privilege then null;
  end;
  if exists (select 1 from public.ufc_events) then raise exception '1: rows saved'; end if;
end $$;

-- 2) A first run saves the list.
do $$ begin
  if public.ufc_save_events('ufc-secret', jsonb_build_array(
       pg_temp.ev('ufc-1', 5, 'One', '[{"red":"A","blue":"B"}]'),
       pg_temp.ev('ufc-2', 12, 'Two'), pg_temp.ev('ufc-3', 19, 'Three'), pg_temp.ev('ufc-4', 26, 'Four'))) <> 4 then
    raise exception '2: expected 4 saved';
  end if;
  if (select count(*) from public.ufc_events) <> 4 then raise exception '2: expected 4 rows'; end if;
end $$;

-- 3) The same data again still overwrites every row (updated_at moves on).
update public.ufc_events set updated_at = now() - interval '2 days', name = 'Old name';
do $$ begin
  perform public.ufc_save_events('ufc-secret', jsonb_build_array(
    pg_temp.ev('ufc-1', 5, 'One', '[{"red":"A","blue":"B"}]'),
    pg_temp.ev('ufc-2', 12, 'Two'), pg_temp.ev('ufc-3', 19, 'Three'), pg_temp.ev('ufc-4', 26, 'Four')));
  if exists (select 1 from public.ufc_events where updated_at < now() - interval '1 minute') then
    raise exception '3: a row was not refreshed';
  end if;
  if exists (select 1 from public.ufc_events where name = 'Old name') then raise exception '3: a name was not overwritten'; end if;
end $$;

-- 4) An upcoming event UFC no longer lists is removed; a fight card that didn't load this time is kept;
--    an event that already started (and so left UFC's upcoming list) stays until 3 days after.
insert into public.ufc_events (slug, name, starts_at) values ('ufc-tonight', 'Tonight', now() - interval '2 hours');
do $$ begin
  perform public.ufc_save_events('ufc-secret', jsonb_build_array(
    pg_temp.ev('ufc-1', 5, 'One'), pg_temp.ev('ufc-2', 12, 'Two'), pg_temp.ev('ufc-3', 19, 'Three')));
  if exists (select 1 from public.ufc_events where slug = 'ufc-4') then raise exception '4: dropped event kept'; end if;
  if (select jsonb_array_length(fights) from public.ufc_events where slug = 'ufc-1') <> 1 then
    raise exception '4: fight card lost when the page did not load';
  end if;
  if not exists (select 1 from public.ufc_events where slug = 'ufc-tonight') then raise exception '4: started event removed'; end if;
end $$;

-- 5) A list cut short (under 3 events) refreshes what came through but removes nothing.
do $$ begin
  perform public.ufc_save_events('ufc-secret', jsonb_build_array(pg_temp.ev('ufc-1', 5, 'One')));
  if (select count(*) from public.ufc_events where starts_at > now()) <> 3 then raise exception '5: events removed on a short list'; end if;
end $$;

select 'ufc_events tests passed';
