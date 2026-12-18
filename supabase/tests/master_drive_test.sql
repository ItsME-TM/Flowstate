-- Tests for supabase/master_drive.sql on plain Postgres (see scripts/test-sql.sh).
-- Runs after the other tests on the same database: 'a' is the admin, 'b' a normal user.
-- Each block raises an exception when a check fails, so psql stops with ON_ERROR_STOP.
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- The owner was pinned when master_drive.sql ran: the one admin.
do $$ begin
  if (select owner_id from public.master_drive_settings) <> '00000000-0000-0000-0000-00000000000a' then
    raise exception '0: wrong owner pinned';
  end if;
end $$;

-- 1) A normal user, even with admin's apps or as a second admin, gets nothing.
update public.app_access set role = 'admin' where email = 'user@example.com';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ begin
  if public.master_drive_is_owner() then raise exception '1: second admin counts as owner'; end if;
  begin
    perform public.master_drive_register(repeat('x', 43));
    raise exception '1: non-owner registered a proof';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.master_drive_accounts;
    raise exception '1: user can read the accounts table';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.master_drive_settings;
    raise exception '1: user can read the settings table';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.master_drive_forget_all();
    raise exception '1: non-owner forgot all';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
update public.app_access set role = 'user' where email = 'user@example.com';

-- 2) The owner registers the server's proof once; a different one later reads as 'mismatch'.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  if not public.master_drive_is_owner() then raise exception '2: owner not recognised'; end if;
  begin
    perform public.master_drive_register('short');
    raise exception '2: short proof accepted';
  exception when invalid_parameter_value then null;
  end;
  if public.master_drive_register(repeat('p', 43)) <> 'registered' then raise exception '2: first register'; end if;
  if public.master_drive_register(repeat('p', 43)) <> 'ok' then raise exception '2: same proof'; end if;
  if public.master_drive_register(repeat('q', 43)) <> 'mismatch' then raise exception '2: other proof'; end if;
end $$;
reset role;

-- 3) Saving an account needs the proof and the pinned owner; works without a sign-in (anon).
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare v uuid; begin
  begin
    perform public.master_drive_save_account(repeat('q', 43), '00000000-0000-0000-0000-00000000000a',
      'sub-1', 'One@Gmail.com', 'One', 'v1.' || repeat('c', 40), array['drive.readonly']);
    raise exception '3: wrong proof saved';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000b',
      'sub-1', 'one@gmail.com', 'One', 'v1.' || repeat('c', 40), array['drive.readonly']);
    raise exception '3: saved for a non-owner';
  exception when insufficient_privilege then null;
  end;
  v := public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000a',
    'sub-1', 'One@Gmail.com', 'One', 'v1.' || repeat('c', 40), array['drive.readonly']);
  if v is null then raise exception '3: no id'; end if;
  -- Same Google account again: refreshed, not doubled.
  if public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000a',
       'sub-1', 'one@gmail.com', 'One', 'v1.' || repeat('d', 40), array['drive.readonly', 'drive.file']) <> v then
    raise exception '3: second save made a new row';
  end if;
  -- anon can't list them.
  begin
    perform public.master_drive_accounts_for_server(repeat('p', 43));
    raise exception '3: anon listed accounts';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- 4) The owner's server reads the tokens with the proof; not without it.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare r record; n int := 0; v_id uuid; begin
  for r in select * from public.master_drive_accounts_for_server(repeat('p', 43)) loop
    n := n + 1;
    v_id := r.id;
    if r.email <> 'one@gmail.com' or r.token_ciphertext <> 'v1.' || repeat('d', 40) or r.status <> 'ok' then
      raise exception '4: wrong row %', row_to_json(r);
    end if;
  end loop;
  if n <> 1 then raise exception '4: expected 1 account, got %', n; end if;
  begin
    perform public.master_drive_accounts_for_server(repeat('q', 43));
    raise exception '4: wrong proof listed accounts';
  exception when insufficient_privilege then null;
  end;
  perform public.master_drive_set_status(repeat('p', 43), v_id, 'reconnect', 'Google said the sign-in expired');
  if (select status from public.master_drive_accounts_for_server(repeat('p', 43))) <> 'reconnect' then
    raise exception '4: status not saved';
  end if;
  -- Saving again (a fresh sign-in) clears it.
  perform public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000a',
    'sub-1', 'one@gmail.com', 'One', 'v1.' || repeat('e', 40), array['drive.readonly', 'drive.file']);
  if (select status from public.master_drive_accounts_for_server(repeat('p', 43))) <> 'ok' then
    raise exception '4: reconnect not cleared';
  end if;
end $$;

-- 4b) Thumbnail/file links: proof + pinned owner, no sign-in needed; nothing for anyone else.
reset role;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare v_id uuid; n int; begin
  select id into v_id from public.master_drive_accounts where email = 'one@gmail.com';
  set local role anon;
  if current_user <> 'anon' then raise exception '4b: not running as anon'; end if;
  select count(*) into n from public.master_drive_account_for_media(repeat('p', 43), '00000000-0000-0000-0000-00000000000a', v_id);
  if n <> 1 then raise exception '4b: owner link found % rows', n; end if;
  begin
    perform * from public.master_drive_account_for_media(repeat('p', 43), '00000000-0000-0000-0000-00000000000b', v_id);
    raise exception '4b: non-owner link worked';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.master_drive_account_for_media(repeat('q', 43), '00000000-0000-0000-0000-00000000000a', v_id);
    raise exception '4b: wrong proof link worked';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

-- 5) At most 8 accounts.
do $$ begin
  for i in 2..8 loop
    perform public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000a',
      'sub-' || i, 'acct' || i || '@gmail.com', null, 'v1.' || repeat('c', 40), '{}');
  end loop;
  begin
    perform public.master_drive_save_account(repeat('p', 43), '00000000-0000-0000-0000-00000000000a',
      'sub-9', 'acct9@gmail.com', null, 'v1.' || repeat('c', 40), '{}');
    raise exception '5: ninth account saved';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- 6) Unlink returns the token (for cancelling it at Google); forget-all clears the rest and the proof.
do $$ declare v_id uuid; v_token text; begin
  select id into v_id from public.master_drive_accounts_for_server(repeat('p', 43)) where email = 'one@gmail.com';
  v_token := public.master_drive_delete_account(repeat('p', 43), v_id);
  if v_token <> 'v1.' || repeat('e', 40) then raise exception '6: wrong token returned'; end if;
  if (select count(*) from public.master_drive_accounts_for_server(repeat('p', 43))) <> 7 then
    raise exception '6: delete did not remove one';
  end if;
  if public.master_drive_forget_all() <> 7 then raise exception '6: forget_all count'; end if;
  -- New key: registers fresh.
  if public.master_drive_register(repeat('n', 43)) <> 'registered' then raise exception '6: new proof not registered'; end if;
end $$;
reset role;

select 'master_drive tests passed';
