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
run -f automation_runs.sql
status=0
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
exit "$status"
