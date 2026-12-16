-- ---------------------------------------------------------------------------
-- Game Tracker: friends
-- ---------------------------------------------------------------------------
-- Run once in the Supabase SQL editor (safe to run again). Needs schema.sql first (games,
-- app_access, has_app, user_has_app).
--
-- Accounts with the Games app can send a friend request by email. Once the other person accepts,
-- each can see the other's game library read-only: what they're playing and what they've finished
-- (title, platform, dates, rating, hours, cover). Notes stay private to their owner.
--
-- The table has no direct access from the app; everything goes through the functions below, so
-- nobody can read another account's email or games without an accepted friendship. If either
-- account loses the Games app, the friendship stays saved but shows nothing until it's back.

create table if not exists public.game_friends (
  requester   uuid not null references auth.users(id) on delete cascade,
  addressee   uuid not null references auth.users(id) on delete cascade,
  status      text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (requester, addressee),
  check (requester <> addressee)
);

-- One row per pair of people, whichever of them asked.
create unique index if not exists game_friends_pair
  on public.game_friends (least(requester, addressee), greatest(requester, addressee));
create index if not exists game_friends_addressee on public.game_friends (addressee);

alter table public.game_friends enable row level security;
revoke all on table public.game_friends from anon, authenticated;

-- Send a request to the account with this email. Returns what happened:
-- sent, accepted (they had already asked you), already_sent, already_friends, not_found, self, too_many.
create or replace function public.game_friend_send(p_email text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_me    uuid := (select auth.uid());
  v_other uuid;
  v_row   public.game_friends%rowtype;
begin
  if v_me is null then raise exception 'Sign in to add friends'; end if;
  if not public.user_has_app(v_me, 'games') then raise exception 'Your account does not have the Games app'; end if;

  select a.user_id into v_other
  from public.app_access a
  where lower(a.email) = lower(trim(coalesce(p_email, '')))
  limit 1;

  if v_other is null or not public.user_has_app(v_other, 'games') then return 'not_found'; end if;
  if v_other = v_me then return 'self'; end if;

  select * into v_row from public.game_friends f
  where (f.requester = v_me and f.addressee = v_other) or (f.requester = v_other and f.addressee = v_me);

  if found then
    if v_row.status = 'accepted' then return 'already_friends'; end if;
    if v_row.requester = v_other then
      update public.game_friends set status = 'accepted', accepted_at = now()
      where requester = v_other and addressee = v_me;
      return 'accepted';
    end if;
    return 'already_sent';
  end if;

  if (select count(*) from public.game_friends f where f.requester = v_me and f.status = 'pending') >= 30 then
    return 'too_many';
  end if;

  insert into public.game_friends (requester, addressee) values (v_me, v_other);
  return 'sent';
end $$;

-- Accept or decline a request someone sent you.
create or replace function public.game_friend_respond(p_other uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  if p_accept then
    if not public.user_has_app(v_me, 'games') then raise exception 'Your account does not have the Games app'; end if;
    update public.game_friends set status = 'accepted', accepted_at = now()
    where requester = p_other and addressee = v_me and status = 'pending';
  else
    delete from public.game_friends
    where requester = p_other and addressee = v_me and status = 'pending';
  end if;
end $$;

-- Cancel a request you sent, or remove a friend (either side may).
create or replace function public.game_friend_remove(p_other uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  delete from public.game_friends
  where (requester = v_me and addressee = p_other) or (requester = p_other and addressee = v_me);
end $$;

-- Your friends and requests, with how many games each friend is playing and has finished.
create or replace function public.game_friends_list()
returns table (
  user_id   uuid,
  email     text,
  status    text,
  incoming  boolean,
  playing   integer,
  finished  integer,
  since     timestamptz
) language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id)
  select
    o.other,
    a.email,
    f.status,
    f.addressee = me.id,
    case when f.status = 'accepted' then
      (select count(*)::int from public.games g where g.user_id = o.other and g.data->>'status' = 'playing')
    end,
    case when f.status = 'accepted' then
      (select count(*)::int from public.games g where g.user_id = o.other and g.data->>'status' = 'finished')
    end,
    coalesce(f.accepted_at, f.created_at)
  from me
  join public.game_friends f on me.id in (f.requester, f.addressee)
  cross join lateral (
    select case when f.requester = me.id then f.addressee else f.requester end as other
  ) o
  join public.app_access a on a.user_id = o.other
  where public.user_has_app(me.id, 'games')
    and public.user_has_app(o.other, 'games')
  order by f.status desc, a.email;
$$;

-- A friend's games, read-only. Fails unless you are accepted friends and both have the Games app.
create or replace function public.game_friend_library(p_friend uuid)
returns table (id text, data jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid := (select auth.uid());
begin
  if v_me is null
    or not public.user_has_app(v_me, 'games')
    or not public.user_has_app(p_friend, 'games')
    or not exists (
      select 1 from public.game_friends f
      where f.status = 'accepted'
        and ((f.requester = v_me and f.addressee = p_friend) or (f.requester = p_friend and f.addressee = v_me))
    )
  then
    raise exception 'You can only see the games of accepted friends';
  end if;

  return query
    select g.id, g.data - 'notes' - 'noCover' - 'coverCheckedAt', g.updated_at
    from public.games g
    where g.user_id = p_friend;
end $$;

revoke execute on function
  public.game_friend_send(text),
  public.game_friend_respond(uuid, boolean),
  public.game_friend_remove(uuid),
  public.game_friends_list(),
  public.game_friend_library(uuid)
from public, anon;

grant execute on function
  public.game_friend_send(text),
  public.game_friend_respond(uuid, boolean),
  public.game_friend_remove(uuid),
  public.game_friends_list(),
  public.game_friend_library(uuid)
to authenticated;
