#!/usr/bin/env bash
# Runs the SQL tests on a throwaway local Postgres (16 or newer), with plain stand-ins for the
# Supabase parts (auth, vault, pg_cron, pg_net). Usage: PGHOST=/tmp PGPORT=5432 PGUSER=postgres scripts/test-sql.sh
set -euo pipefail
cd "$(dirname "$0")/../supabase"
export PGOPTIONS="-c client_min_messages=error"
db="flowstate_test_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -q -v ON_ERROR_STOP=1 -d "$db" "$@" >/dev/null; }
run -f tests/plain-postgres-stubs.sql
run -f schema.sql
sed '/create extension/d' telegram_reminders.sql | run
run -f ufc_reminders.sql
status=0
# Saving UFC events (runs on its own data and clears it, so the checks below start empty).
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/ufc_events_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
run -c "delete from public.ufc_events; delete from vault.decrypted_secrets"
# Free games alerts (before automation_runs.sql, so it also checks it works without the log).
run -f free_games.sql
run -f free_games.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/free_games_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# The morning tech news (also before the log).
run -f tech_news.sql
run -f tech_news.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/tech_news_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
run -f automation_runs.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/automation_runs_test.sql 2>&1) || status=$?
# Show the result and any failure; skip the expected warnings and the values that setup queries print.
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# Phone notifications go on top (they add a timer, which the checks above don't expect).
sed '/create extension/d' push_notifications.sql | run
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/push_notifications_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# Master Drive pins the one admin as its owner, so it runs after the tests above made one.
run -f master_drive.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/master_drive_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# Edit times on tasks and projects changed inside the database.
run -f edit_times.sql
psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/edit_times_test.sql
# Links: the table in schema.sql, and links.sql run on older databases (with and without Trending).
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/links_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$\|^BEGIN$\|^COMMIT$' || true
[ "$status" -eq 0 ] || exit "$status"
# The desktop wallpaper's read-only feed (run twice: it must be safe to run again).
run -f wallpaper_feed.sql
run -f wallpaper_feed.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/wallpaper_feed_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# The band's numbers, on top of the feed (which was tested without them above).
run -f band_data.sql
run -f band_data.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/band_data_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# Account deletion and the AI helper's daily limit.
run -f account_and_ai_limit.sql
run -f account_and_ai_limit.sql
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/account_and_ai_limit_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
[ "$status" -eq 0 ] || exit "$status"
# Starter apps for new sign-ups and asking the admin for the others (the test runs the file twice).
out=$(psql -q -v ON_ERROR_STOP=1 -d "$db" -tA -f tests/app_requests_test.sql 2>&1) || status=$?
printf '%s\n' "$out" | grep -v 'WARNING\|^$\|^[0-9a-f-]\{36\}$\|^[0-9]*$' || true
exit "$status"
