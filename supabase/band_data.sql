-- Numbers from the owner's Huawei band (/api/band). Run once in the Supabase SQL editor, after
-- wallpaper_feed.sql (it uses the account pinned there). Safe to run again.
--
-- The band syncs to Huawei Health on the iPhone, that writes to Apple Health, and an Apple Shortcut sends
-- it to /api/band. The route calls public.band_ingest(secret, ...) with the publishable key and the
-- band's own secret, so neither the route nor the phone holds a database key. The secret can only add
-- numbers: nothing can be read back with it, and it isn't the wallpaper's secret.
--
-- Then save the secret:
--   select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'band_secret');
-- To cut off a lost phone, change it with vault.update_secret.

create table if not exists public.band_workouts (
  user_id    uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null,
  ended_at   timestamptz not null,
  name       text not null check (length(name) <= 60),
  minutes    integer not null check (minutes between 0 and 1440),
  kcal       integer check (kcal between 0 and 100000),
  updated_at timestamptz not null default now(),
  primary key (user_id, started_at),
  check (ended_at > started_at)
);

create table if not exists public.band_days (
  user_id          uuid not null references auth.users(id) on delete cascade,
  day              date not null,
  steps            integer check (steps >= 0),
  active_kcal      integer check (active_kcal >= 0),
  avg_hr           smallint check (avg_hr between 0 and 300),
  sleep_minutes    integer check (sleep_minutes >= 0),
  updated_at       timestamptz not null default now(),
  primary key (user_id, day)
);

-- Average blood oxygen in percent. Added later, so older databases get it here too.
alter table public.band_days add column if not exists avg_spo2 numeric(4,1) check (avg_spo2 between 50 and 100);

-- Health data: no policies and no grants, so no app account can read it, only functions here and the SQL editor.
alter table public.band_workouts enable row level security;
alter table public.band_days enable row level security;
revoke all on table public.band_workouts, public.band_days from anon, authenticated;

create or replace function public.band_ingest(p_secret text, p_workouts jsonb, p_days jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_secret   text;
  v_user     uuid;
  v_workouts integer;
  v_days     integer;
begin
  select decrypted_secret into v_secret from vault.decrypted_secrets
  where name = 'band_secret' order by created_at desc limit 1;
  -- Comparing hashes keeps the time taken from hinting at how much of a guess was right.
  if v_secret is null or length(v_secret) < 32 or p_secret is null
     or sha256(convert_to(p_secret, 'UTF8')) <> sha256(convert_to(v_secret, 'UTF8')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select user_id into v_user from public.wallpaper_owner;
  if v_user is null then raise exception 'No owner is pinned'; end if;
  if jsonb_array_length(p_workouts) > 5000 or jsonb_array_length(p_days) > 5000 then
    raise exception 'Too many entries' using errcode = '22023';
  end if;

  insert into public.band_workouts as b (user_id, started_at, ended_at, name, minutes, kcal)
  select v_user, w.start, w."end", w.name, w.minutes, w.kcal
  from jsonb_to_recordset(p_workouts) as w(start timestamptz, "end" timestamptz, name text, minutes integer, kcal integer)
  on conflict (user_id, started_at) do update set ended_at = excluded.ended_at, name = excluded.name, minutes = excluded.minutes,
    kcal = coalesce(excluded.kcal, b.kcal), updated_at = now();
  get diagnostics v_workouts = row_count;

  -- "The last 7 days" cuts its first day short, so totals only grow and an older day keeps its averages.
  insert into public.band_days as b (user_id, day, steps, active_kcal, avg_hr, avg_spo2, sleep_minutes)
  select v_user, d.day, d.steps, d."activeKcal", d."avgHr", d."avgSpo2", d."sleepMinutes"
  from jsonb_to_recordset(p_days) as d(day date, steps integer, "activeKcal" integer, "avgHr" smallint, "avgSpo2" numeric,
    "sleepMinutes" integer)
  on conflict (user_id, day) do update set steps = greatest(excluded.steps, b.steps),
    active_kcal = greatest(excluded.active_kcal, b.active_kcal), sleep_minutes = greatest(excluded.sleep_minutes, b.sleep_minutes),
    avg_hr = case when b.day >= (now() at time zone 'Asia/Colombo')::date - 1 then coalesce(excluded.avg_hr, b.avg_hr)
                  else coalesce(b.avg_hr, excluded.avg_hr) end,
    avg_spo2 = case when b.day >= (now() at time zone 'Asia/Colombo')::date - 1 then coalesce(excluded.avg_spo2, b.avg_spo2)
                    else coalesce(b.avg_spo2, excluded.avg_spo2) end,
    updated_at = now();
  get diagnostics v_days = row_count;

  return jsonb_build_object('workouts', v_workouts, 'days', v_days);
end $$;

-- The secret check guards it; signed-in accounts have no use for it.
revoke execute on function public.band_ingest(text, jsonb, jsonb) from public, authenticated;
grant execute on function public.band_ingest(text, jsonb, jsonb) to anon;
