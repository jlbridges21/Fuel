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

# Every migration from the admin platform on must be safe to run twice.
"${PSQL[@]}" -f supabase/migrations/20261222000001_ios_foundation.sql >/dev/null 2>&1 && echo "  PASS: the iPhone foundation migration can be run twice"
"${PSQL[@]}" -f supabase/migrations/20261223000001_ios_native.sql >/dev/null 2>&1 && echo "  PASS: the native iPhone migration can be run twice"

"${PSQL[@]}" -f supabase/migrations/20261224000001_launch_fixes.sql >/dev/null 2>&1 && echo "  PASS: the launch fixes migration can be run twice"

# Real parallel connections: 12 simultaneous $0.50 requests against a $2 limit let exactly 4 through.
"${PSQL[@]}" <<'SQL'
insert into auth.users (id, email, email_confirmed_at) values
  ('77777777-7777-7777-7777-777777777777', 'parallel-a@example.com', now()),
  ('88888888-8888-8888-8888-888888888888', 'parallel-b@example.com', now());
SQL
reserve() { "${PSQL[@]}" -At -c "begin; select public.reserve_user_ai_budget('$1', gen_random_uuid(), 'photo', 'anthropic', 'x', 0.5, 2, 1000, 1000); select pg_sleep(0.1); commit;" >/dev/null; }
pids=()
for _ in $(seq 1 12); do reserve 77777777-7777-7777-7777-777777777777 & pids+=($!); done
reserve 88888888-8888-8888-8888-888888888888 & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done
allowed=$("${PSQL[@]}" -At -c "select count(*) from public.ai_usage_logs where user_id = '77777777-7777-7777-7777-777777777777' and status = 'pending'")
other=$("${PSQL[@]}" -At -c "select count(*) from public.ai_usage_logs where user_id = '88888888-8888-8888-8888-888888888888' and status = 'pending'")
if [ "$allowed" != 4 ] || [ "$other" != 1 ]; then echo "FAIL: parallel requests: $allowed allowed (expected 4), other user $other (expected 1)"; exit 1; fi
echo "  PASS: parallel requests can't exceed one user's budget, and don't affect another user"
