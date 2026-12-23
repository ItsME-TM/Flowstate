-- Account deletion and the AI helper's daily limit. Run once in the Supabase SQL editor, after
-- schema.sql (it uses public.app_access). Safe to run again.
--
-- 1) public.delete_my_account(): Settings -> Account -> Delete my account. Removes the signed-in
--    account from auth.users; every Flow State table points at auth.users with "on delete cascade",
--    so its tasks, projects, pages, training, games, books, links, friends, Telegram and phone
--    notification settings go with it. The admin account can't delete itself here (it owns
--    Master Drive and is the only one who can switch apps on for others).
--
-- 2) public.ai_usage + public.ai_take_call(limit): the AI helper (/api/ai) counts each call per
--    account per day (UTC) and stops at the limit the server passes in (AI_DAILY_LIMIT, 30 by
--    default). The admin has no limit. Nobody can read or change the counts from the app.

-- 1) Delete my account ----------------------------------------------------------------------

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  if exists (select 1 from public.app_access a where a.user_id = v_uid and a.role = 'admin') then
    raise exception 'The admin account can''t be deleted from the app' using errcode = '42501';
  end if;
  delete from auth.users where id = v_uid;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 2) AI helper daily limit -------------------------------------------------------------------

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day     date not null,
  calls   integer not null default 0 check (calls >= 0),
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from anon, authenticated;

-- Counts one AI call for the signed-in account and says whether it may go ahead.
-- Returns {"allowed": bool, "used": n, "limit": n} ("limit" is null for the admin).
-- A call over the limit isn't counted, so the count stops at the limit.
create or replace function public.ai_take_call(p_daily_limit integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := (select auth.uid());
  v_today date := (now() at time zone 'utc')::date;
  v_limit integer := greatest(coalesce(p_daily_limit, 0), 0);
  v_used  integer;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;

  if exists (select 1 from public.app_access a where a.user_id = v_uid and a.role = 'admin') then
    insert into public.ai_usage (user_id, day, calls) values (v_uid, v_today, 1)
    on conflict (user_id, day) do update set calls = public.ai_usage.calls + 1
    returning calls into v_used;
    return jsonb_build_object('allowed', true, 'used', v_used, 'limit', null);
  end if;

  insert into public.ai_usage (user_id, day, calls) values (v_uid, v_today, 0)
  on conflict (user_id, day) do nothing;

  update public.ai_usage set calls = calls + 1
  where user_id = v_uid and day = v_today and calls < v_limit
  returning calls into v_used;

  if v_used is null then
    select calls into v_used from public.ai_usage where user_id = v_uid and day = v_today;
    return jsonb_build_object('allowed', false, 'used', v_used, 'limit', v_limit);
  end if;

  -- Old days aren't needed.
  delete from public.ai_usage where user_id = v_uid and day < v_today - 30;
  return jsonb_build_object('allowed', true, 'used', v_used, 'limit', v_limit);
end $$;

revoke execute on function public.ai_take_call(integer) from public, anon;
grant execute on function public.ai_take_call(integer) to authenticated;
