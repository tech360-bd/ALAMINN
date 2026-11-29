#!/usr/bin/env bash
# One-shot: push 3 verified branches -> open PRs -> merge -> poll main CI -> verdict.
# Usage: GH_TOKEN=<PAT> bash scripts/one-shot-merge-and-verify.sh
# Security: the token never enters argv or disk except a 0600 header file + askpass
# script in /tmp, both shredded/removed on exit. Run from the ALAMINN repo root.
set -euo pipefail

REPO="tech360-bd/ALAMINN"
API="https://api.github.com"
BRANCHES=(
  "fix/verify-intel-live-null-fallback"
  "security/redact-env-doc-secrets"
  "feat/ai-agent-wave3-catalog"
)

GH_TOKEN="${GH_TOKEN:-}"
if [ -z "$GH_TOKEN" ]; then echo "ABORT: GH_TOKEN is empty — nothing was touched."; exit 3; fi

T=$(mktemp -d)
hfile="$T/auth-header"; askpass="$T/askpass.sh"
cleanup() { rm -rf "$T"; }
trap cleanup EXIT
printf 'Authorization: Bearer %s\n' "$GH_TOKEN" > "$hfile"; chmod 600 "$hfile"
printf '#!/bin/sh\necho "$GH_TOKEN"\n' > "$askpass"; chmod 700 "$askpass"

api() { curl -sS -H "@$hfile" -H "Accept: application/vnd.github+json" "$@"; }

# ── 1. Token check BEFORE any write ─────────────────────────────────────────
code=$(curl -sS -o /dev/null -D "$T/hdr" -H "@$hfile" -w '%{http_code}' "$API/user")
scope=$(grep -i '^x-oauth-scopes:' "$T/hdr" | sed 's/^x-oauth-scopes: *//I' || echo "(none)")
echo "Token check: HTTP $code; scopes: $scope"
if [ "$code" != "200" ]; then echo "ABORT: token invalid (HTTP $code) — nothing was touched."; exit 3; fi

export GIT_ASKPASS="$askpass" GIT_TERMINAL_PROMPT=0
URL="https://x-access-token@github.com/$REPO.git"   # placeholder user only; password comes from askpass

# ── 2. Push + exact-SHA verification per branch ─────────────────────────────
for b in "${BRANCHES[@]}"; do
  local_sha=$(git rev-parse "$b") || { echo "ABORT: local branch $b missing"; exit 2; }
  remote_sha=$(git ls-remote "$URL" "refs/heads/$b" | awk '{print $1}')
  if [ -z "$remote_sha" ]; then
    echo "Pushing new branch $b ($local_sha)"
    git push "$URL" "$b" >/dev/null 2>&1
  elif [ "$remote_sha" != "$local_sha" ]; then
    echo "ABORT: remote $b is $remote_sha, local is $local_sha — refusing to force. Nothing merged."; exit 2
  else
    echo "Branch $b already up to date ($local_sha)"
  fi
  remote_sha=$(git ls-remote "$URL" "refs/heads/$b" | awk '{print $1}')
  [ "$remote_sha" = "$local_sha" ] || { echo "ABORT: SHA verification failed for $b"; exit 2; }
  echo "Verified remote $b = $local_sha"
done

# ── 3. Open-or-find PR per branch ────────────────────────────────────────────
pr_open() { # $1 = branch; echoes PR number or empty
  api "$API/repos/$REPO/pulls?head=tech360-bd:$1&state=open" \
    | grep -o '"number": *[0-9]\+' | head -1 | grep -o '[0-9]\+' || true
}
pr_create() { # $1 = branch, $2 = title, $3 = body; echoes PR number
  api -X POST "$API/repos/$REPO/pulls" -d "{\"title\":\"$2\",\"head\":\"$1\",\"base\":\"main\",\"body\":$(python3 -c 'import json,sys;print(json.dumps(sys.argv[1]))' "$3")}"
}
declare -A PR_NUM=()
declare -A TITLES=()
declare -A BODIES=()
TITLES=(
  ["fix/verify-intel-live-null-fallback"]="fix(verify-intel-live): null-safe playwright fallback + launch degradation + E2E suite"
  ["security/redact-env-doc-secrets"]="security(docs): redact credential values from committed documentation"
  ["feat/ai-agent-wave3-catalog"]="feat(agentos): Phase 5 approval control + audited tools + wave-3 catalog + agent build plan"
)
BODIES=(
  ["fix/verify-intel-live-null-fallback"]="Fixes null-crash regression in verify-intel-live.js (pw===null never crashes; launch failure degrades to HTTP in auto mode). Adds committed 10-scenario E2E suite with zero-egress mock server + deterministic fake playwright module. Verified 2026-11-30: **E2E SUMMARY 10 PASS / 0 FAIL of 10** (incl. no-TypeError regression and 'browser launch failed — automatic fallback' line)."
  ["security/redact-env-doc-secrets"]="v2 redaction adapted to the post-PR-#111 tree: PR #111 already retired/gutted the operational guides, so the original 12-file/44-line redaction became an empty patch and was superseded. v2 redacts the 29 credential-bearing lines that REMAIN on main, all under docs/archive/ (historical-2026-11-27 snapshot, FULL-PROJECT-GUIDE.md, worklog-history.md): 22x DB password -> <DB_PASSWORD>, AUTH_SECRET, HIGHER_STUDY_REFERRAL_SECRET, ENGLISH_LEARNING_REFERRAL_SECRET and 2 further 64-hex secrets (CRON_SECRET class) -> rotation placeholders, 3x captured session cookie -> <REDACTED-SESSION-COOKIE>. Verified: 0 remaining matches for all five credential classes across docs/ (benign placeholder examples untouched); operational-docs-safety + env-doc-honesty tests 41/41. **History still contains the old values; rotation is required** (MySQL password, AUTH_SECRET, CRON_SECRET, both referral secrets; revoke old PATs)."
  ["feat/ai-agent-wave3-catalog"]="Wave-3 reference catalog (EricTechPro/jarvis AGPL reference-only, sahilatahar/Code-Sync MIT pattern source, topic jarvis-ai 22 repos) + confirmed human-like AI agent build plan + **Phase 5 core: replay-resistant approval control + capability-classed audited tools** (read/draft/effect, single-use payload-bound approvals, shared HMAC audit chain). Tests 20/20 agentos + E2E 10/10; prisma validate both dialects; additive migration unexecuted on real DBs. Not production-ready; no app route wired."
)
for b in "${BRANCHES[@]}"; do
  n=$(pr_open "$b")
  if [ -z "$n" ]; then
    resp=$(pr_create "$b" "${TITLES[$b]}" "${BODIES[$b]}")
    n=$(echo "$resp" | grep -o '"number": *[0-9]\+' | head -1 | grep -o '[0-9]\+' || true)
    if [ -z "$n" ]; then
      n=$(pr_open "$b")   # 422 "already exists" race — re-query
      [ -n "$n" ] || { echo "ABORT: could not open PR for $b"; exit 2; }
    fi
    echo "Opened PR #$n for $b"
  else
    echo "PR #$n already open for $b"
  fi
  PR_NUM[$b]=$n
done

# ── 4. Merge each PR (merge commit; 409 → confirm already merged) ────────────
for b in "${BRANCHES[@]}"; do
  n=${PR_NUM[$b]}
  http=$(api -o /dev/null -w '%{http_code}' -X PUT "$API/repos/$REPO/pulls/$n/merge" -d '{"merge_method":"merge"}') || http=000
  if [ "$http" = "200" ]; then echo "Merged PR #$n ($b)"
  elif [ "$http" = "405" ] || [ "$http" = "409" ]; then
    state=$(api "$API/repos/$REPO/pulls/$n" | grep -o '"merged": *[a-z]*' | head -1 | grep -o 'true\|false')
    if [ "$state" = "true" ]; then echo "PR #$n already merged"; else echo "ABORT: merge rejected for PR #$n (HTTP $http)"; exit 2; fi
  else echo "ABORT: merge failed for PR #$n (HTTP $http)"; exit 2; fi
done

# ── 5. Poll main CI check-runs → verdict ─────────────────────────────────────
sleep 5
new_main=$(api "$API/repos/$REPO/commits/main" | grep -o '"sha": *"[0-9a-f]\{40\}"' | head -1 | grep -o '[0-9a-f]\{40\}')
echo "Merged main is at $new_main"
OK_RE='"conclusion": *"(success|neutral|skipped)"'
BAD_RE='"conclusion": *"(failure|timed_out|cancelled|action_required|startup_failure|stale)"'
deadline=$(( $(date +%s) + 1200 ))
verdict="PENDING"
while [ "$(date +%s)" -lt "$deadline" ]; do
  runs=$(api "$API/repos/$REPO/commits/$new_main/check-runs?per_page=100")
  total=$(echo "$runs" | grep -o '"status": *"[a-z_]*"' | grep -vc '"completed"' || true)
  done_n=$(echo "$runs" | grep -c '"status": *"completed"' || true)
  bad=$(echo "$runs" | grep -cE "$BAD_RE" || true)
  if [ "${bad:-0}" -gt 0 ]; then verdict="FAILURES"; break; fi
  if [ "$done_n" -gt 0 ] && [ "${total:-0}" -eq 0 ]; then verdict="ALL_GREEN"; break; fi
  echo "CI: $done_n completed, ${total:-0} in progress — waiting 20s"
  sleep 20
done
if [ "$verdict" = "PENDING" ]; then verdict="TIMEOUT"; fi
if [ "$verdict" = "ALL_GREEN" ] && [ "$done_n" = "0" ]; then verdict="NO_RUNS"; fi
echo ""
case "$verdict" in
  ALL_GREEN) echo "VERDICT: ALL_GREEN — merged main CI completed, all conclusions success/neutral/skipped" ;;
  FAILURES)  echo "VERDICT: FAILURES — see check-runs on $new_main"; exit 1 ;;
  TIMEOUT)   echo "VERDICT: TIMEOUT — CI did not settle in 20 min; check $REPO/actions"; exit 1 ;;
  NO_RUNS)   echo "VERDICT: NO_RUNS (unknown) — no check-runs recorded; do not assume green"; exit 1 ;;
esac
