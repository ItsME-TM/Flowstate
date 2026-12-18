-- Plain Postgres stand-ins for the Supabase parts Flow State's SQL uses (local tests only).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth; create schema vault; create schema cron; create schema net; create schema extensions;
grant usage on schema auth, public to anon, authenticated;
create table auth.users (id uuid primary key, email text, created_at timestamptz default now(), raw_user_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
grant execute on function auth.uid() to anon, authenticated;
create table vault.decrypted_secrets (name text, decrypted_secret text, created_at timestamptz default now());
create function vault.create_secret(s text, n text) returns uuid language sql as $$ insert into vault.decrypted_secrets(name, decrypted_secret) values (n, s); select gen_random_uuid() $$;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
create table cron.job_run_details (jobid bigint, runid bigserial, job_pid int, database text, username text, command text,
  status text, return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values (n, s, c)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname = n returning true $$;
create table net._http_response (id bigint primary key, status_code int, content_type text, headers jsonb, content text,
  timed_out boolean, error_msg text, created timestamptz default now());
create sequence net.req_seq;
create table net.sent (id bigint, url text, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language plpgsql as $$ declare i bigint := nextval('net.req_seq'); begin insert into net.sent values (i, url, body); return i; end $$;
create function net.http_get(url text, params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000)
  returns bigint language plpgsql as $$ declare i bigint := nextval('net.req_seq'); begin insert into net.sent values (i, url, null); return i; end $$;
