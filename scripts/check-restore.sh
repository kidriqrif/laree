#!/usr/bin/env bash
# Back up a local database with rows in it, rebuild it empty from the migrations, load the rows as
# docs/dev/runbook.md "Restore a backup" says, and show that every row came back unchanged.
#
# THIS EMPTIES THE LOCAL DATABASE. Run after `npm run db:start`: `npm run check:restore`.
set -euo pipefail

status="$(supabase status -o json)"
get() { node -e 'process.stdout.write(JSON.parse(process.argv[1])[process.argv[2]] ?? "")' "$status" "$1"; }
DB_URL="$(get DB_URL)"
SUPABASE_URL="$(get API_URL)"
SUPABASE_SECRET_KEY="$(get SECRET_KEY)"
[ -n "$SUPABASE_SECRET_KEY" ] || SUPABASE_SECRET_KEY="$(get SERVICE_ROLE_KEY)"
export DB_URL SUPABASE_URL SUPABASE_SECRET_KEY ALLOW_LOCAL_HTTP=1
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
fail() { echo "check-restore: $*" >&2; exit 1; }
# The database is emptied below: never one on another machine.
[[ "$DB_URL" =~ @(127\.0\.0\.1|localhost):[0-9]+/ ]] || fail "the database is not on this machine"
sql() { psql "$DB_URL" -v ON_ERROR_STOP=1 -qAt "$@"; }

# Each table with its number of rows and a hash of all their values. Empty tables are left out.
prints() {
  sql -c "
    select * from (
      select n.nspname || '.' || c.relname || ' ' || (xpath('/row/h/text()', query_to_xml(format(
        'select count(*) || '' '' || md5(string_agg(t::text, chr(10) order by t::text)) as h from %I.%I t',
        n.nspname, c.relname), false, true, '')))[1]::text as line
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'auth')
    ) x where line is not null order by line"
}

supabase db reset --no-seed > /dev/null
prints > "$work/empty"
sql <<'SQL'
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000000a', 'coach@example.test'),
  ('00000000-0000-4000-a000-0000000000a1', 'athlete@example.test');
update public.profiles set role = 'coach', plan = 'premium', display_name = 'Coach' where id = '00000000-0000-4000-a000-00000000000a';
insert into public.coach_athletes (coach_id, athlete_id) values
  ('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-0000000000a1');
do $$
declare t text;
begin
  foreach t in array array['planned_workouts', 'races', 'phases', 'thresholds', 'excuses', 'activity_notes',
    'flag_states', 'activities', 'check_ins', 'check_in_skips', 'badges', 'badge_seen', 'kudos', 'kudos_seen'] loop
    execute format('insert into public.%I (athlete_id, id, day, body) values (%L, %L, current_date, %L)',
      t, '00000000-0000-4000-a000-0000000000a1', 'row-1', '{"note": "A \"quoted\" line,\na tab\t and 5 °C"}');
  end loop;
end $$;
insert into public.consents (user_id, purpose, granted, text_version) values
  ('00000000-0000-4000-a000-0000000000a1', 'health_data', true, '2026-11');
insert into public.settings (owner_id, id, body) values ('00000000-0000-4000-a000-0000000000a1', 'settings', '{"aiConsent": true}');
insert into public.workout_templates (owner_id, id, body) values ('00000000-0000-4000-a000-00000000000a', 't-1', '{"name": "Tempo"}');
insert into public.reminders (user_id, push) values ('00000000-0000-4000-a000-0000000000a1', true);
insert into public.client_errors (user_id, message) values ('00000000-0000-4000-a000-0000000000a1', 'It broke');
SQL
prints > "$work/before"
"$here/backup.sh" "$work/dump" > /dev/null

supabase db reset --no-seed > /dev/null
prints > "$work/reset"
cmp -s "$work/empty" "$work/reset" || fail "the rebuilt database is not empty"
sql --single-transaction -f "$work/dump/data.sql" > /dev/null
prints > "$work/after"
diff "$work/before" "$work/after" >&2 || fail "the restored rows differ from the backed-up ones"

# The restored database takes new people and new rows: the sign-up trigger runs, and numbering goes on.
sql <<'SQL'
insert into auth.users (id, email) values ('00000000-0000-4000-a000-0000000000b1', 'new@example.test');
insert into public.client_errors (user_id, message)
  select id, 'After the restore' from public.profiles where id = '00000000-0000-4000-a000-0000000000b1';
SQL
[ "$(sql -c 'select count(*) from public.client_errors')" = 2 ] || fail "a new account got no profile"
echo "Every row came back: $(grep -c . "$work/after") tables with rows, unchanged."
