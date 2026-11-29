#!/usr/bin/env bash
# E2E regression suite for scripts/verify-intel-live.js (10 scenarios).
# Proves: auto-engine fallback, http-only, route-failure detection, unreachable,
# protocol guard, conflicting flags, null-crash regression, launch degradation,
# help output and unknown-arg tolerance. Requires only node + this repo (no egress).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERIFY="$ROOT/scripts/verify-intel-live.js"
MOCK="$ROOT/scripts/mock-intel-server.js"
FAKE="$ROOT/scripts/fake-playwright-launch-thrower.js"
PORT=4312
BASE="http://127.0.0.1:$PORT"
OUT=/tmp/e2e-intel-out.txt
PASS=0; FAIL=0; MOCK_PID=""

mkdir -p /tmp/npbin /tmp/e2e-isolated
ln -sf "$(command -v node)" /tmp/npbin/node
cp "$VERIFY" /tmp/e2e-isolated/verify.js

stop_mock() { if [ -n "$MOCK_PID" ] && kill -0 "$MOCK_PID" 2>/dev/null; then kill "$MOCK_PID" 2>/dev/null; wait "$MOCK_PID" 2>/dev/null; fi; MOCK_PID=""; }
start_mock() { # $1 = MOCK_MODE, $2 = MOCK_MISSING_PATH
  stop_mock
  MOCK_MODE="${1:-normal}" MOCK_MISSING_PATH="${2:-/admin/crm}" MOCK_PORT="$PORT" node "$MOCK" >/dev/null 2>&1 &
  MOCK_PID=$!
  for i in $(seq 1 40); do
    if node -e "fetch('http://127.0.0.1:$PORT/api/health').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then return 0; fi
    sleep 0.25
  done
  echo "E2E: mock server failed to start"; stop_mock; exit 1
}
assert() { # $1 = label, $2 = condition-result (0/1)
  if [ "$2" -eq 0 ]; then echo "PASS  $1"; PASS=$((PASS+1)); else echo "FAIL  $1"; FAIL=$((FAIL+1)); fi
}
run_node() { PATH=/tmp/npbin node "$@" > "$OUT" 2>&1; }
grep_q() { grep -q "$1" "$OUT" 2>/dev/null; }

# S1 — auto engine with no playwright reachable (isolated copy, node-only PATH): clean fallback to HTTP, 21/21, exit 0
start_mock normal
run_node /tmp/e2e-isolated/verify.js --attempts 2 --base-url "$BASE"; s1=$?
assert "S1 auto fallback + 21/21 (exit 0)" "$([ $s1 -eq 0 ] && grep_q 'RESULT: 21 PASS / 0 FAIL of 21 (engine=http' && echo 0 || echo 1)"

# S2 — --http-only from the repo: deterministic HTTP engine, 21/21, exit 0
run_node "$VERIFY" --http-only --attempts 2 --base-url "$BASE"; s2=$?
assert "S2 --http-only 21/21 (exit 0)" "$([ $s2 -eq 0 ] && grep_q 'RESULT: 21 PASS / 0 FAIL of 21 (engine=http' && echo 0 || echo 1)"

# S3 — injected missing route: exactly 20/21, exit 1
start_mock missing /admin/crm
run_node "$VERIFY" --http-only --attempts 1 --base-url "$BASE"; s3=$?
assert "S3 injected 404 -> 20/21 (exit 1)" "$([ $s3 -eq 1 ] && grep_q 'RESULT: 20 PASS / 1 FAIL of 21' && grep_q 'FAIL 404 /admin/crm' && echo 0 || echo 1)"

# S4 — unreachable base (closed port, fail-fast): exit 1 with FAILURES list
stop_mock
run_node "$VERIFY" --http-only --attempts 1 --base-url "http://127.0.0.1:9"; s4=$?
assert "S4 unreachable -> exit 1 + FAILURES" "$([ $s4 -eq 1 ] && grep_q 'FAILURES:' && echo 0 || echo 1)"

# S5 — unsupported protocol rejected as fatal
run_node "$VERIFY" --http-only --base-url "ftp://example.com"; s5=$?
assert "S5 ftp:// -> exit 2 FATAL" "$([ $s5 -eq 2 ] && grep_q 'FATAL unsupported protocol' && echo 0 || echo 1)"

# S6 — mutually exclusive flags rejected as fatal
run_node "$VERIFY" --http-only --browser --base-url "$BASE"; s6=$?
assert "S6 conflicting flags -> exit 2" "$([ $s6 -eq 2 ] && grep_q 'mutually exclusive' && echo 0 || echo 1)"

# S7 — null-crash regression: the whole S1 run must contain no TypeError of any kind
if grep_q 'TypeError'; then echo "S7 output had TypeError:"; head -5 "$OUT" >/dev/null; assert "S7 no TypeError in S1 output" 1; else assert "S7 no TypeError in S1 output" 0; fi

# S8 — launch failure degrades to HTTP (fake module loads, launch throws): exit 0 + degradation line + 21/21
start_mock normal
PLAYWRIGHT_PATH="$FAKE" run_node "$VERIFY" --attempts 2 --base-url "$BASE"; s8=$?
assert "S8 launch failure degradation (exit 0)" "$([ $s8 -eq 0 ] && grep_q 'browser launch failed (simulated launch failure) — automatic fallback to HTTP engine.' && grep_q 'RESULT: 21 PASS / 0 FAIL of 21 (engine=http' && echo 0 || echo 1)"

# S9 — --help exits 0 with usage
run_node "$VERIFY" --help; s9=$?
assert "S9 --help (exit 0)" "$([ $s9 -eq 0 ] && grep_q 'Usage: node scripts/verify-intel-live.js' && echo 0 || echo 1)"

# S10 — unknown args are tolerated (NOTE line) and probing still succeeds
run_node "$VERIFY" --http-only --totally-unknown-flag --attempts 2 --base-url "$BASE"; s10=$?
assert "S10 unknown flag tolerated (exit 0)" "$([ $s10 -eq 0 ] && grep_q 'NOTE: ignoring unrecognised argument' && grep_q 'RESULT: 21 PASS / 0 FAIL of 21' && echo 0 || echo 1)"

stop_mock
echo ""
echo "E2E SUMMARY: $PASS PASS / $FAIL FAIL of 10"
[ "$FAIL" -eq 0 ]
