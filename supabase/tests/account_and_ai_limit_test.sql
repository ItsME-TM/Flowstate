-- Tests for supabase/account_and_ai_limit.sql on plain Postgres (see scripts/test-sql.sh).
-- Uses its own accounts and removes them at the end.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000c1', 'del-user@example.com'),
  ('00000000-0000-0000-0000-0000000000c2', 'del-admin@example.com'),
  ('00000000-0000-0000-0000-0000000000c3', 'del-other@example.com');
update public.app_access set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000c2';
insert into public.tasks (user_id, id, data) values
  ('00000000-0000-0000-0000-0000000000c1', 'del-t1', '{"id":"del-t1"}'),
  ('00000000-0000-0000-0000-0000000000c3', 'del-t3', '{"id":"del-t3"}');
insert into public.games (user_id, id, data) values
  ('00000000-0000-0000-0000-0000000000c1', 'del-g1', '{"id":"del-g1"}');

-- 1) AI limit: a user stops at the limit, and a call over it isn't counted.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
do $$
declare r jsonb;
begin
  r := public.ai_take_call(2);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 1 then raise exception '1a: %', r; end if;
  r := public.ai_take_call(2);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 2 then raise exception '1b: %', r; end if;
  r := public.ai_take_call(2);
  if (r->>'allowed')::boolean or (r->>'used')::int <> 2 or (r->>'limit')::int <> 2 then raise exception '1c: %', r; end if;
  -- A limit of 0 (or nothing) allows nothing.
  r := public.ai_take_call(0);
  if (r->>'allowed')::boolean then raise exception '1d: %', r; end if;
  r := public.ai_take_call(null);
  if (r->>'allowed')::boolean then raise exception '1e: %', r; end if;
end $$;

-- The counts can't be read or changed from the app.
do $$ begin
  begin
    perform 1 from public.ai_usage;
    raise exception '1f: ai_usage was readable';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.ai_usage set calls = 0;
    raise exception '1g: ai_usage was writable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 2) The admin has no limit.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
do $$
declare r jsonb;
begin
  r := public.ai_take_call(1);
  r := public.ai_take_call(1);
  if not (r->>'allowed')::boolean or (r->>'limit') is not null then raise exception '2: %', r; end if;
end $$;

-- 3) Signed out: neither function can be called.
reset role;
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ begin
  begin
    perform public.ai_take_call(5);
    raise exception '3a: anon could call ai_take_call';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_my_account();
    raise exception '3b: anon could call delete_my_account';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 4) The admin can't delete its own account here.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false);
do $$ begin
  begin
    perform public.delete_my_account();
    raise exception '4: the admin deleted itself';
  exception when insufficient_privilege then null;
  end;
end $$;

-- 5) A user deletes their account: their rows go, everyone else's stay.
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);
select public.delete_my_account();
reset role;
do $$ begin
  if exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000c1') then raise exception '5a: account still there'; end if;
  if exists (select 1 from public.tasks where user_id = '00000000-0000-0000-0000-0000000000c1') then raise exception '5b: tasks left'; end if;
  if exists (select 1 from public.games where user_id = '00000000-0000-0000-0000-0000000000c1') then raise exception '5c: games left'; end if;
  if exists (select 1 from public.app_access where user_id = '00000000-0000-0000-0000-0000000000c1') then raise exception '5d: access row left'; end if;
  if exists (select 1 from public.ai_usage where user_id = '00000000-0000-0000-0000-0000000000c1') then raise exception '5e: AI counts left'; end if;
  if not exists (select 1 from public.tasks where id = 'del-t3') then raise exception '5f: another account lost a task'; end if;
  if not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-0000000000c2') then raise exception '5g: admin gone'; end if;
end $$;

-- Clean up.
delete from auth.users where id in ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3');
select 'account deletion and AI limit: ok';
