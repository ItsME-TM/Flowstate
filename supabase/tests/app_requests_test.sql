-- Tests for supabase/app_requests.sql (starter apps and asking the admin for the other apps) on
-- plain Postgres (see scripts/test-sql.sh). Runs last, on the same database as the other tests:
-- 'a' is the admin and 'b' an ordinary account made before this file ran. Each block raises an
-- exception when a check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- 0) Existing accounts keep what they have.
create temp table before_access as select user_id, apps from public.app_access;
\i app_requests.sql
\i app_requests.sql
do $$ begin
  if exists (select 1 from before_access b join public.app_access a using (user_id) where a.apps is distinct from b.apps) then
    raise exception '0: existing accounts'' apps changed';
  end if;
end $$;

-- 1) A new sign-up starts with Tasks, Games, Books and Links.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'req-one@example.com'),
  ('00000000-0000-0000-0000-0000000000a2', 'req-two@example.com');
do $$ begin
  if (select apps from public.app_access where user_id = '00000000-0000-0000-0000-0000000000a1')
     is distinct from array['tasks', 'games', 'books', 'links'] then
    raise exception '1: wrong starter apps: %', (select apps from public.app_access where user_id = '00000000-0000-0000-0000-0000000000a1');
  end if;
end $$;

-- 2) An account asks for Trending and Kickboxing; asking twice keeps one open request.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
do $$ begin
  if public.request_app('songs') <> 'requested' then raise exception '2: first request'; end if;
  if public.request_app('songs') <> 'pending' then raise exception '2: second request not pending'; end if;
  if public.request_app('kickboxing') <> 'requested' then raise exception '2: kickboxing request'; end if;
  if public.request_app('drive') <> 'requested' then raise exception '2: drive request'; end if;
end $$;
do $$ begin
  if (select count(*) from public.app_access_requests) <> 3 then
    raise exception '2: wrong number of own requests: %', (select count(*) from public.app_access_requests);
  end if;
  -- Nobody writes requests directly, or answers their own.
  begin
    insert into public.app_access_requests (user_id, app) values ('00000000-0000-0000-0000-0000000000a1', 'songs');
    raise exception '2: wrote a request directly';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.app_access_requests set status = 'approved';
    raise exception '2: changed a request directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.decide_app_request((select id from public.app_access_requests where app = 'songs'), true);
    raise exception '2: approved its own request';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_app('nope');
    raise exception '2: unknown app accepted';
  exception when invalid_parameter_value then null;
  end;
  -- Starter apps aren't asked for; the admin switches them in Users.
  begin
    perform public.request_app('games');
    raise exception '2: starter app requested';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

-- 3) Another account can't see those requests.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a2', false);
do $$ begin
  if (select count(*) from public.app_access_requests) <> 0 then raise exception '3: sees someone else''s requests'; end if;
end $$;
reset role;

-- 4) The admin sees every request, approves Trending, rejects Kickboxing and can't approve Master Drive.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$
declare v_songs uuid; v_kick uuid; v_drive uuid;
begin
  if (select count(*) from public.app_access_requests where status = 'pending') <> 3 then
    raise exception '4: admin doesn''t see all requests';
  end if;
  select id into v_songs from public.app_access_requests where app = 'songs';
  select id into v_kick from public.app_access_requests where app = 'kickboxing';
  select id into v_drive from public.app_access_requests where app = 'drive';
  if public.decide_app_request(v_songs, true) <> 'approved' then raise exception '4: approve'; end if;
  -- A second tap (or another device) changes nothing.
  if public.decide_app_request(v_songs, false) <> 'approved' then raise exception '4: second answer changed it'; end if;
  if public.decide_app_request(v_kick, false) <> 'rejected' then raise exception '4: reject'; end if;
  begin
    perform public.decide_app_request(v_drive, true);
    raise exception '4: Master Drive approved';
  exception when feature_not_supported then null;
  end;
  if (select status from public.app_access_requests where id = v_drive) <> 'pending' then
    raise exception '4: refused Master Drive approval changed the request';
  end if;
  if public.decide_app_request(v_drive, false) <> 'rejected' then raise exception '4: reject drive'; end if;
end $$;
reset role;
do $$ begin
  if (select apps from public.app_access where user_id = '00000000-0000-0000-0000-0000000000a1')
     is distinct from array['books', 'games', 'links', 'songs', 'tasks'] then
    raise exception '4: approving didn''t add exactly Trending: %', (select apps from public.app_access where user_id = '00000000-0000-0000-0000-0000000000a1');
  end if;
  if (select decided_by from public.app_access_requests where app = 'kickboxing') <> '00000000-0000-0000-0000-00000000000a' then
    raise exception '4: who decided wasn''t kept';
  end if;
end $$;

-- 5) With Trending now on, asking again answers 'has_app'. After a rejection, the account can ask
--    again (one open request), and the daily cap stops a flood.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
do $$
declare i int;
begin
  if public.request_app('songs') <> 'has_app' then raise exception '5: has_app'; end if;
  if public.request_app('kickboxing') <> 'requested' then raise exception '5: ask again after reject'; end if;
  if (select count(*) from public.app_access_requests where app = 'kickboxing' and status = 'pending') <> 1 then
    raise exception '5: not one open request';
  end if;
end $$;
reset role;
-- Fill the day's cap with answered requests, then one more ask is refused.
update public.app_access_requests set status = 'rejected' where user_id = '00000000-0000-0000-0000-0000000000a1';
insert into public.app_access_requests (user_id, app, status)
select '00000000-0000-0000-0000-0000000000a1', 'drive', 'rejected' from generate_series(1, 6);
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
do $$ begin
  begin
    perform public.request_app('kickboxing');
    raise exception '5: daily cap not applied';
  exception when program_limit_exceeded then null;
  end;
end $$;
reset role;

-- 6) Signed-out visitors can't read or make requests.
set role anon;
do $$ begin
  begin
    perform 1 from public.app_access_requests;
    raise exception '6: anon read requests';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.request_app('songs');
    raise exception '6: anon made a request';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 7) The admin's own account never needs to ask.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  if public.request_app('kickboxing') <> 'has_app' then raise exception '7: admin asked'; end if;
end $$;
reset role;

select 'app_requests tests passed';
