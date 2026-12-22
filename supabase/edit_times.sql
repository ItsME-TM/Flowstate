-- When each task and project was last edited, for changes made on the server (run once; safe to re-run).
-- The app writes data.updatedAt with every edit, so the newer of two devices' edits wins. The
-- Telegram bot changes tasks inside the database without it; this fills it in for those.
create or replace function public.stamp_edit_time() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.data is distinct from old.data
     and (new.data->>'updatedAt') is not distinct from (old.data->>'updatedAt') then
    new.data := new.data || jsonb_build_object(
      'updatedAt', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
  end if;
  return new;
end $$;
revoke all on function public.stamp_edit_time() from public;

drop trigger if exists stamp_edit_time on public.tasks;
create trigger stamp_edit_time before update on public.tasks
  for each row execute function public.stamp_edit_time();

drop trigger if exists stamp_edit_time on public.projects;
create trigger stamp_edit_time before update on public.projects
  for each row execute function public.stamp_edit_time();
