#!/usr/bin/env bash
# Runs the Supabase migration and RLS/security tests against a throwaway local
# PostgreSQL instance (needs `initdb`, `pg_ctl`, `psql` — e.g. `brew install postgresql@17`).
set -euo pipefail
export LC_ALL="${LC_ALL:-en_US.UTF-8}" LANG="${LANG:-en_US.UTF-8}"
cd "$(dirname "$0")/.."

PORT="${FUEL_TEST_PG_PORT:-54329}"
DIR="$(mktemp -d -t fuel-pg-XXXXXX)"
cleanup() { pg_ctl -D "$DIR" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT

initdb -D "$DIR" -U postgres --auth=trust >/dev/null
pg_ctl -D "$DIR" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
for _ in $(seq 1 30); do pg_isready -h "$DIR" -p "$PORT" >/dev/null 2>&1 && break; sleep 0.2; done

PSQL=(psql -h "$DIR" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f tests/db/00_supabase_stubs.sql >/dev/null
for f in supabase/migrations/*.sql; do
  echo "Applying $f"
  "${PSQL[@]}" -f "$f" >/dev/null
done
for t in tests/db/[1-9]*.sql; do
  "${PSQL[@]}" -f "$t" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  /  /'
done
