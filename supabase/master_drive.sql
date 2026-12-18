-- ---------------------------------------------------------------------------
-- Master Drive (the admin's own Google Drives in one place)
-- ---------------------------------------------------------------------------
-- Run once in the Supabase SQL Editor, after schema.sql. Safe to run again.
--
-- One person only: the account that is the admin when this first runs is pinned here as the owner.
-- Changing app_access later (another admin, or apps switched on for someone) never opens this app to
-- anyone else; only this SQL can change the owner.
--
-- The Google sign-in of each linked account is kept as a refresh token, encrypted by the server
-- (src/lib/masterDriveCrypto.ts) with MASTER_DRIVE_KEY, which only Vercel holds. The database never
-- sees the key or a plain token. Nobody reads these tables directly (no row rules, no grants): the
-- functions below are the only way in, and each one checks the owner's sign-in, a proof that only
-- the server can make from the key, or both.
--
-- The proof: on the first connect the server sends a value made from MASTER_DRIVE_KEY and the
-- database keeps only its SHA-256 hash. Later calls must send the same value. If the key is ever
-- changed, "Forget all accounts" (master_drive_forget_all) clears the hash and the saved accounts.

-- The owner is pinned once. Stop if there isn't exactly one admin to pin (set one first, see schema.sql).
create table if not exists public.master_drive_settings (
  id         boolean primary key default true check (id),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  proof_hash bytea,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from public.master_drive_settings) then
    if (select count(*) from public.app_access where role = 'admin') <> 1 then
      raise exception 'Master Drive needs exactly one admin in public.app_access to pin as its owner';
    end if;
    insert into public.master_drive_settings (owner_id)
    select user_id from public.app_access where role = 'admin';
  end if;
end $$;

create table if not exists public.master_drive_accounts (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references auth.users(id) on delete cascade,
  google_sub       text not null check (length(google_sub) between 1 and 255),
  email            text not null check (length(email) between 3 and 320),
  name             text check (length(name) <= 200),
  token_ciphertext text not null check (length(token_ciphertext) between 20 and 4000),
  scopes           text[] not null default '{}',
  status           text not null default 'ok' check (status in ('ok', 'reconnect')),
  status_detail    text check (length(status_detail) <= 300),
  connected_at     timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (owner_id, google_sub)
);

alter table public.master_drive_settings enable row level security;
alter table public.master_drive_accounts enable row level security;
revoke all on table public.master_drive_settings from public, anon, authenticated;
revoke all on table public.master_drive_accounts from public, anon, authenticated;

-- True when the signed-in account is the pinned owner.
create or replace function public.master_drive_is_owner()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.master_drive_settings s
    where s.owner_id = (select auth.uid()));
$$;

-- True when p_proof is the server's proof (never granted to anyone; used by the functions below).
create or replace function public.master_drive_proof_ok(p_proof text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(p_proof, '') <> '' and exists (
    select 1 from public.master_drive_settings s
    where s.proof_hash is not null and s.proof_hash = sha256(convert_to(p_proof, 'UTF8')));
$$;

-- Called by the server, signed in as the owner, before each connect: keeps the proof's hash the
-- first time. Answers 'registered', 'ok' or 'mismatch' (the key changed since).
create or replace function public.master_drive_register(p_proof text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_hash bytea;
begin
  if not public.master_drive_is_owner() then
    raise exception 'Only the Master Drive owner can do this' using errcode = '42501';
  end if;
  if coalesce(length(p_proof), 0) < 32 then
    raise exception 'Proof too short' using errcode = '22023';
  end if;
  select proof_hash into v_hash from public.master_drive_settings for update;
  if v_hash is null then
    update public.master_drive_settings set proof_hash = sha256(convert_to(p_proof, 'UTF8'));
    return 'registered';
  end if;
  return case when v_hash = sha256(convert_to(p_proof, 'UTF8')) then 'ok' else 'mismatch' end;
end $$;

-- Called by the server after Google sends the owner back (no Flow State sign-in on that request, so
-- the proof and the owner id from the server's signed state stand in for it). Adds or refreshes one
-- linked Google account. At most 8 accounts.
create or replace function public.master_drive_save_account(
  p_proof text, p_owner uuid, p_sub text, p_email text, p_name text, p_token text, p_scopes text[])
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid;
  v_id uuid;
begin
  select owner_id into v_owner from public.master_drive_settings;
  if not public.master_drive_proof_ok(p_proof) or p_owner is distinct from v_owner then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.master_drive_accounts where owner_id = v_owner and google_sub = p_sub)
     and (select count(*) from public.master_drive_accounts where owner_id = v_owner) >= 8 then
    raise exception 'You can link up to 8 Google accounts' using errcode = '22023';
  end if;
  insert into public.master_drive_accounts as a (owner_id, google_sub, email, name, token_ciphertext, scopes)
  values (v_owner, p_sub, lower(p_email), nullif(left(p_name, 200), ''), p_token, coalesce(p_scopes, '{}'))
  on conflict (owner_id, google_sub) do update
    set email = excluded.email, name = excluded.name, token_ciphertext = excluded.token_ciphertext,
        scopes = excluded.scopes, status = 'ok', status_detail = null, updated_at = now()
  returning a.id into v_id;
  return v_id;
end $$;

-- The linked accounts with their encrypted tokens, for the server (owner's sign-in + proof).
create or replace function public.master_drive_accounts_for_server(p_proof text)
returns table (id uuid, google_sub text, email text, name text, token_ciphertext text, scopes text[],
               status text, status_detail text, connected_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.master_drive_is_owner() or not public.master_drive_proof_ok(p_proof) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select a.id, a.google_sub, a.email, a.name, a.token_ciphertext, a.scopes, a.status, a.status_detail, a.connected_at
    from public.master_drive_accounts a
    where a.owner_id = (select auth.uid())
    order by a.connected_at;
end $$;

-- One account's encrypted token for the thumbnail and file links. Those are plain <img>/<video>
-- requests with no Flow State sign-in, so the server sends the proof and the owner id from the link
-- it signed (valid for 2 hours).
create or replace function public.master_drive_account_for_media(p_proof text, p_owner uuid, p_id uuid)
returns table (id uuid, google_sub text, email text, token_ciphertext text, status text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.master_drive_proof_ok(p_proof)
     or p_owner is distinct from (select s.owner_id from public.master_drive_settings s) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query
    select a.id, a.google_sub, a.email, a.token_ciphertext, a.status
    from public.master_drive_accounts a
    where a.id = p_id and a.owner_id = p_owner;
end $$;

-- Marks an account as needing a new sign-in (Google said its token no longer works), or ok again.
create or replace function public.master_drive_set_status(p_proof text, p_id uuid, p_status text, p_detail text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.master_drive_is_owner() or not public.master_drive_proof_ok(p_proof) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.master_drive_accounts
     set status = p_status, status_detail = left(p_detail, 300), updated_at = now()
   where id = p_id and owner_id = (select auth.uid());
end $$;

-- Unlinks one account. Returns its encrypted token so the server can also cancel it at Google.
create or replace function public.master_drive_delete_account(p_proof text, p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
begin
  if not public.master_drive_is_owner() or not public.master_drive_proof_ok(p_proof) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  delete from public.master_drive_accounts
   where id = p_id and owner_id = (select auth.uid())
  returning token_ciphertext into v_token;
  return v_token;
end $$;

-- For a changed MASTER_DRIVE_KEY: the old tokens can't be read any more, so drop them all and the
-- old proof. Owner only. Returns how many accounts were removed.
create or replace function public.master_drive_forget_all()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if not public.master_drive_is_owner() then
    raise exception 'Only the Master Drive owner can do this' using errcode = '42501';
  end if;
  delete from public.master_drive_accounts where owner_id = (select auth.uid());
  get diagnostics v_count = row_count;
  update public.master_drive_settings set proof_hash = null;
  return v_count;
end $$;

revoke execute on function
  public.master_drive_is_owner(), public.master_drive_proof_ok(text), public.master_drive_register(text),
  public.master_drive_save_account(text, uuid, text, text, text, text, text[]),
  public.master_drive_accounts_for_server(text), public.master_drive_set_status(text, uuid, text, text),
  public.master_drive_delete_account(text, uuid), public.master_drive_forget_all(),
  public.master_drive_account_for_media(text, uuid, uuid)
  from public, anon, authenticated;

grant execute on function
  public.master_drive_is_owner(), public.master_drive_register(text),
  public.master_drive_accounts_for_server(text), public.master_drive_set_status(text, uuid, text, text),
  public.master_drive_delete_account(text, uuid), public.master_drive_forget_all()
  to authenticated;
-- Google's return to the server, and thumbnail/file links, carry no Flow State sign-in; the proof
-- (which only the server can make) guards these two.
grant execute on function public.master_drive_save_account(text, uuid, text, text, text, text, text[]) to anon, authenticated;
grant execute on function public.master_drive_account_for_media(text, uuid, uuid) to anon, authenticated;
