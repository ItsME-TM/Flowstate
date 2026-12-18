-- Tests for the Links app's database part (public.links in schema.sql, and supabase/links.sql,
-- which adds it to an older database) on plain Postgres (see scripts/test-sql.sh). Runs last, on
-- the same database as the other tests: 'a' is the admin. Each block raises an exception when a
-- check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- 1) An older database where Trending ('songs') can't be switched on, like the live one:
--    links.sql adds 'links' and leaves 'songs' out. Running it twice changes nothing.
update public.app_access set apps = array_remove(array_remove(apps, 'songs'), 'links');
alter table public.app_access drop constraint app_access_apps_check;
alter table public.app_access add constraint app_access_apps_check
  check (apps <@ array['tasks', 'kickboxing', 'games', 'books']::text[]);
\i links.sql
\i links.sql
do $$
declare v_def text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'app_access_apps_check';
  if v_def !~ '\mlinks\M' then raise exception '1: links not allowed: %', v_def; end if;
  if v_def ~ '\msongs\M' then raise exception '1: songs was added: %', v_def; end if;
  if v_def !~ '\mbooks\M' or v_def !~ '\mtasks\M' then raise exception '1: lost an app: %', v_def; end if;
end $$;

-- 2) Where 'songs' was allowed, it stays allowed.
alter table public.app_access drop constraint app_access_apps_check;
alter table public.app_access add constraint app_access_apps_check
  check (apps <@ array['tasks', 'kickboxing', 'games', 'books', 'songs']::text[]);
\i links.sql
do $$
declare v_def text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint where conname = 'app_access_apps_check';
  if v_def !~ '\mlinks\M' then raise exception '2: links not allowed: %', v_def; end if;
  if v_def !~ '\msongs\M' then raise exception '2: songs was dropped: %', v_def; end if;
end $$;

-- An unknown app is still refused.
do $$ begin
  begin
    update public.app_access set apps = array['tasks', 'nope'] where user_id = '00000000-0000-0000-0000-00000000000a';
    raise exception '2: unknown app accepted';
  exception when check_violation then null;
  end;
end $$;

-- Two new accounts: 'e1' gets Tasks only (the sign-up default), 'e2' also gets Links.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'links-c@example.com'),
  ('00000000-0000-0000-0000-0000000000e2', 'links-d@example.com');
update public.app_access set apps = array['tasks', 'links'] where user_id = '00000000-0000-0000-0000-0000000000e2';

-- 3) Without Links, an account can't save or read links.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
do $$ begin
  if (select apps from public.app_access where user_id = '00000000-0000-0000-0000-0000000000e1') <> array['tasks'] then
    raise exception '3: new sign-up has more than Tasks';
  end if;
  begin
    insert into public.links (id, data) values ('c1', '{"url":"https://www.youtube.com/@c"}');
    raise exception '3: saved a link without the app';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 4) With Links, an account saves, reads, changes and deletes its own links.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);
insert into public.links (id, data) values
  ('d1', '{"url":"https://www.youtube.com/@d","title":"@d"}'),
  ('d2', '{"url":"https://www.facebook.com/dpage","title":"dpage"}');
update public.links set data = data || '{"favorite":true}', updated_at = now() where id = 'd1';
delete from public.links where id = 'd2';
do $$ begin
  if (select count(*) from public.links) <> 1 then raise exception '4: wrong number of own links'; end if;
  if not (select (data->>'favorite')::boolean from public.links where id = 'd1') then raise exception '4: change not saved'; end if;
  begin
    insert into public.links (user_id, id, data)
      values ('00000000-0000-0000-0000-0000000000e1', 'x', '{"url":"https://example.com"}');
    raise exception '4: saved a link for someone else';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 5) The admin has every app, and still only sees their own links.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
insert into public.links (id, data) values ('a1', '{"url":"https://www.instagram.com/a"}');
do $$ begin
  if (select count(*) from public.links) <> 1 then raise exception '5: admin sees other accounts'' links'; end if;
end $$;
reset role;

-- 6) Switching Links off hides the rows and deletes nothing; switching it on brings them back.
update public.app_access set apps = array['tasks'] where user_id = '00000000-0000-0000-0000-0000000000e2';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false);
do $$ begin
  if (select count(*) from public.links) <> 0 then raise exception '6: links visible after switching off'; end if;
  update public.links set data = '{}' where id = 'd1';
  delete from public.links where id = 'd1';
end $$;
reset role;
do $$ begin
  if (select count(*) from public.links where user_id = '00000000-0000-0000-0000-0000000000e2') <> 1 then
    raise exception '6: switching off changed or deleted rows';
  end if;
  if (select data->>'url' from public.links where id = 'd1') <> 'https://www.youtube.com/@d' then
    raise exception '6: row was changed while switched off';
  end if;
end $$;

-- 7) Signed-out visitors can't read links.
set role anon;
do $$ begin
  begin
    perform 1 from public.links;
    raise exception '7: anon can read links';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

select 'links tests passed';
