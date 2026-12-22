-- Edits made in the database (the Telegram bot) get an edit time; the app's own times are kept.
begin;
do $$
declare
  u uuid := gen_random_uuid();
  d jsonb;
begin
  insert into auth.users (id) values (u);
  insert into public.tasks (user_id, id, data)
    values (u, 'edit-1', '{"id":"edit-1","title":"a","updatedAt":"2020-01-01T00:00:00.000Z"}');

  update public.tasks set updated_at = now() where user_id = u and id = 'edit-1';
  select data into d from public.tasks where user_id = u and id = 'edit-1';
  assert d->>'updatedAt' = '2020-01-01T00:00:00.000Z', 'an update that changes nothing keeps the time';

  update public.tasks set data = data || '{"isCompleted":true}' where user_id = u and id = 'edit-1';
  select data into d from public.tasks where user_id = u and id = 'edit-1';
  assert d->>'updatedAt' > '2020-01-01T00:00:00.000Z', 'a server edit gets a new time';
  assert d->>'updatedAt' ~ '^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$', 'same format as the app';

  update public.tasks set data = '{"id":"edit-1","title":"b","updatedAt":"2021-01-01T00:00:00.000Z"}'
    where user_id = u and id = 'edit-1';
  select data into d from public.tasks where user_id = u and id = 'edit-1';
  assert d->>'updatedAt' = '2021-01-01T00:00:00.000Z', 'the app''s own time is kept';
end $$;
rollback;
select 'edit times: ok';
