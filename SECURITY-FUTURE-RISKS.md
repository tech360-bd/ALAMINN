# SECURITY FUTURE RISKS — Proactive Remediation Record

**Status:** Implementation pass completed on branch `arena/ada7ddda-alaminn` (HEAD before this pass: `84f1dd4`, "Merge pull request #154 from tech360-bd/security/hardening-1").  
**Date:** 2026-12-12 (UTC)  
**Scope:** Static code remediation + automated regression tests in the checked-in workspace. No production/staging deployment, no DB migration applied to a shared/live target, no service restart, no credential rotation, no Android/desktop release published.

> **Pre-implementation checks performed (per instructions):** Read the task brief (source `SECURITY-FUTURE-RISKS.md` was not present in the repository; this file is created now as the required record). Inspected actual merged repository and current HEAD. Confirmed clean working tree on `arena/ada7ddda-alaminn` before edits. Inspected affected source files and existing tests. Verified reported issue patterns in source. Identified dependencies/affected surfaces. Preserved unrelated changes.

## Status legend

- `FIXED_AND_TESTED` — code changed and automated tests/type/schema checks passed.
- `FIXED_NOT_FULLY_TESTED` — code changed; limited automated evidence; runtime/integration validation still needed.
- `VERIFIED_NOT_APPLICABLE` — inspected; reported condition not present / not applicable in current code.
- `BLOCKED` — cannot be completed safely/evidently in this environment.
- `DEFERRED_WITH_REASON` — not fully implemented; reason documented.

---

## Priority 1 — Server-side chat history / conversation ownership

**Original finding:** Client-submitted `history[]` allows attackers to inject fabricated assistant messages and influence subsequent model behaviour.

**Actual source evidence (before fix):**
- `src/app/api/alamin-ai/chat/route.ts` accepted `history: z.array({role: "user"|"assistant", content})` from the client and forwarded it directly to `runFreeAiRouter(...)` as prior messages. No server-side conversation persistence, no conversation ID ownership, no server-controlled role boundary.
- `src/app/api/v1/higher-study/advisor/chat/route.ts` accepted and forwarded client `history[]` to the model.
- `src/app/api/v1/whatsapp/chat/route.ts` accepted and forwarded client `history[]` to `processAgentMessage(...)`.
- Frontend `src/components/alamin-ai/PublicChat.tsx` sent `history` and `visitorId` from browser state.

**Remediation performed:**
- Added server-owned public chat persistence models: `PublicAiChatConversation` + `PublicAiChatMessage` in both `prisma/schema.prisma` and `prisma/schema.mysql.prisma`, with additive migrations for SQLite and MySQL.
- Added `src/lib/ai/public-chat-session.ts`: opaque random session token (32-byte base64url), SHA-256 token hash stored in DB (raw token never stored), `__Host-` cookie name in production/secure mode, sliding 24h expiry, max 40 messages/conversation, max 12 server-controlled messages sent to model, server-only role validation (`user`/`assistant`).
- Rewrote `src/app/api/alamin-ai/chat/route.ts`: removed `history`/`visitorId` from schema; ignores unknown client fields; creates/loads conversation by httpOnly cookie token hash; loads history from DB (server-controlled roles only); persists user/assistant turns server-side; rejects/records injection attempts as server-controlled messages; preserves rate limits, origin guard, bounded body, lead flow, no-store headers.
- Updated `src/components/alamin-ai/PublicChat.tsx` to stop sending `history`/`visitorId`; sends `credentials: "same-origin"`; keeps local UI state as presentation only.
- Hardened `src/app/api/v1/higher-study/advisor/chat/route.ts` and `src/app/api/v1/whatsapp/chat/route.ts` to ignore client-submitted history and never forward it to model/agent (stateless, injection-safe).
- Added `alamin_public_chat` / `__Host-alamin_public_chat` to CSRF ambient-cookie list (`src/lib/security/csrf.ts`) so cookie-authenticated unsafe requests remain same-origin checked by proxy.

**Files changed:**
- `src/app/api/alamin-ai/chat/route.ts`
- `src/lib/ai/public-chat-session.ts` (new)
- `src/components/alamin-ai/PublicChat.tsx`
- `src/app/api/v1/higher-study/advisor/chat/route.ts`
- `src/app/api/v1/whatsapp/chat/route.ts`
- `src/lib/security/csrf.ts`
- `prisma/schema.prisma`, `prisma/schema.mysql.prisma`
- `prisma/migrations/sqlite/20261212210000_public_ai_chat_conversations/migration.sql` (new)
- `prisma/migrations/mysql/20261212210000_public_ai_chat_conversations/migration.sql` (new)
- `tests/unit/public-chat-history-security.test.ts` (new)
- `tests/unit/public-chat-route-history-hardening.test.ts` (new)

**Test coverage:**
- Unit regression asserts alamin-ai route does not accept/forward client history and uses server-owned session/history helpers.
- Unit regression asserts higher-study advisor and whatsapp preview do not forward client history.
- Unit regression asserts frontend no longer sends history.
- Helper tests cover token-hash binding, cookie naming, content cap, context window cap.

**Test results:** Passed (see "Test results summary").

**Remaining risks:**
- Admin dashboard AI agent route (`src/app/api/v1/admin/ai-agent/chat/route.ts`) still accepts client-supplied `history` for authenticated admin UX; it is permission-gated/audited but not server-persisted in this pass. Lower risk than public routes; needs a dedicated server-side conversation contract if required.
- Public chat persistence requires applying the additive migration before runtime use of the new tables.
- Conversation expiry cleanup is enforced by `expiresAt` checks and a prune helper; wiring a scheduled cleanup job/cron is recommended.
- Existing anonymous conversations from before this change are not migrated (none existed server-side).

**Status:** `FIXED_AND_TESTED` (for the reported public alamin-ai route and the two other public history-forwarding handlers; admin authenticated history remains a residual hardening item).

---

## Priority 2 — Android HTTPS-only security

**Original finding:** Android scaffold includes `usesCleartextTraffic=true`.

**Actual source evidence (before fix):**
- `alo-android/app/src/main/AndroidManifest.xml` set `android:usesCleartextTraffic="true"`.
- `alo-android/app/src/main/java/ai/alo/MainActivity.kt` hardcoded `http://10.0.2.2:8080` and sent credentials/chat over HTTP without release guard.
- No network security config; no debug/release separation.

**Remediation performed:**
- Main manifest now sets `android:usesCleartextTraffic="false"`, `android:allowBackup="false"`, and references `@xml/network_security_config`.
- Added release/default `res/xml/network_security_config.xml` with `cleartextTrafficPermitted="false"`.
- Added debug-only `src/debug/res/xml/network_security_config.xml` allowing cleartext only for `10.0.2.2`, `localhost`, `127.0.0.1` (emulator loopback). No debug manifest override re-enables global cleartext.
- `build.gradle.kts` now defines explicit build config: release defaults to `https://alaminn.info` and `ALLOW_CLEARTEXT_DEV_ENDPOINT=false`; debug uses emulator loopback and `ALLOW_CLEARTEXT_DEV_ENDPOINT=true`.
- `MainActivity.kt` validates endpoint scheme/host, refuses insecure non-loopback endpoints, and blocks credential transmission over non-HTTPS transport.

**Files changed:**
- `alo-android/app/src/main/AndroidManifest.xml`
- `alo-android/app/src/main/res/xml/network_security_config.xml` (new)
- `alo-android/app/src/debug/res/xml/network_security_config.xml` (new)
- `alo-android/app/build.gradle.kts`
- `alo-android/app/src/main/java/ai/alo/MainActivity.kt`
- `tests/unit/android-release-cleartext.test.ts` (new)

**Test coverage:**
- Automated unit test proves main manifest disables cleartext and references network security config.
- Test proves release/default network security config denies cleartext.
- Test proves debug cleartext exception is isolated to emulator loopback hosts.
- Test proves Gradle release config defaults to HTTPS and does not enable dev cleartext.
- Test proves MainActivity contains HTTPS/credential transport guards.

**Test results:** Passed.

**Remaining risks:**
- Android build/install was not executed (no Android SDK/JDK build proven in this sandbox). Source/config checks pass.
- Release endpoint is configured to `https://alaminn.info` by default; production release should confirm the intended API base URL before publishing.

**Status:** `FIXED_AND_TESTED` (source/config/test level; device build/release validation still required before publish).

---

## Priority 3 — SUPER_ADMIN MFA

**Original finding:** Highest-value administrative accounts currently rely on password-only authentication.

**Actual source evidence (before fix):**
- `src/app/api/v1/auth/login/route.ts` issued admin session immediately after password verification for SUPER_ADMIN.
- `prisma/schema.prisma` User model had no MFA fields.
- No MFA challenge/setup/confirm/disable endpoints.

**Remediation performed:**
- Added MFA fields to User model in both schemas and additive migrations: `mfaEnabled`, `mfaSecretEncrypted`, `mfaPendingSecretEncrypted`, `mfaRecoveryCodesHash`, `mfaEnrolledAt`, `mfaLastUsedStep`.
- Implemented `src/lib/auth/mfa.ts` (Node `crypto`): TOTP RFC 6238/4226 (SHA1, 6 digits, 30s, ±1 step), Base32 secret generation/encode/decode, otpauth URI builder, encrypted secret storage via existing envelope crypto (`encryptToken`/`decryptToken`), recovery code generation (8 one-time codes), SHA-256 recovery-code hashing, constant-time verification, one-time recovery-code consumption, replay-protection step check helper.
- Implemented `src/lib/auth/mfa-challenge.ts`: short-lived (5 min) MFA challenge JWT signed with derived secret, separate audience (`alaminn-admin-mfa`), separate cookie (`admin_mfa_challenge`), not a normal admin session.
- Updated `src/app/api/v1/auth/login/route.ts`: SUPER_ADMIN with MFA enabled gets password verification + MFA challenge cookie, no admin session issued until MFA challenge succeeds; SUPER_ADMIN without MFA enabled can still log in (migration-safe) and receives `mfaSetupRequired: true`.
- Added endpoints: `POST /api/v1/auth/mfa/challenge` (TOTP or recovery code, rate-limited, replay-protected, audit logged, creates real session on success), `POST /api/v1/auth/mfa/setup` (SUPER_ADMIN + password reauth, creates pending encrypted secret, returns otpauth URI/secret), `POST /api/v1/auth/mfa/confirm` (verifies pending TOTP, enables MFA, issues recovery codes once, rotates sessions), `POST /api/v1/auth/mfa/disable` (password + MFA code required, revokes sessions, rotates sessionVersion), `POST /api/v1/auth/mfa/recovery/regenerate` (password + current TOTP, rotates recovery codes).
- Updated `src/app/admin/login/page.tsx` to handle MFA challenge step.
- Added `admin_mfa_challenge` to CSRF ambient-cookie names.

**Files changed:**
- `src/lib/auth/mfa.ts` (new)
- `src/lib/auth/mfa-challenge.ts` (new)
- `src/app/api/v1/auth/login/route.ts`
- `src/app/api/v1/auth/mfa/challenge/route.ts` (new)
- `src/app/api/v1/auth/mfa/setup/route.ts` (new)
- `src/app/api/v1/auth/mfa/confirm/route.ts` (new)
- `src/app/api/v1/auth/mfa/disable/route.ts` (new)
- `src/app/api/v1/auth/mfa/recovery/regenerate/route.ts` (new)
- `src/app/admin/login/page.tsx`
- `src/lib/security/csrf.ts`
- `prisma/schema.prisma`, `prisma/schema.mysql.prisma`
- `prisma/migrations/sqlite/20261212213000_admin_mfa_totp/migration.sql` (new)
- `prisma/migrations/mysql/20261212213000_admin_mfa_totp/migration.sql` (new)
- `tests/unit/admin-mfa.test.ts` (new)

**Test coverage:**
- Unit tests for TOTP generation/verification, invalid codes, window/step behavior, replay-protection step detail, otpauth URI, recovery-code generation/hash/verify/consume/replay rejection, recovery hash serialization, encrypted secret envelope round trip.

**Test results:** Passed.

**Remaining risks:**
- No admin settings UI for enrollment/recovery-code display beyond login challenge; APIs exist and require authenticated SUPER_ADMIN + password/MFA reauth.
- MFA is enforced at login for SUPER_ADMIN accounts that have `mfaEnabled=true`; existing SUPER_ADMIN accounts default to `mfaEnabled=false` (migration-safe) and are not locked out but receive `mfaSetupRequired=true`. This is a secure transition, but operators must complete enrollment.
- No WebAuthn/passkey implementation (suggested as later enhancement).
- Full end-to-end browser/device MFA flow was not exercised in a running app.

**Operational enrollment transition (no lockout):**
1. Apply additive migration `20261212213000_admin_mfa_totp`.
2. Existing SUPER_ADMIN signs in with password as before; login succeeds and API reports `mfaSetupRequired: true`.
3. SUPER_ADMIN calls `POST /api/v1/auth/mfa/setup` (authenticated + password) to receive otpauth URI/secret and scans QR in authenticator app.
4. SUPER_ADMIN calls `POST /api/v1/auth/mfa/confirm` with current TOTP code; server enables MFA, rotates sessions, returns one-time recovery codes.
5. Subsequent logins require password + MFA challenge code/recovery code.

**Status:** `FIXED_NOT_FULLY_TESTED` (core enforcement/crypto/routes/tests implemented; production UI rollout and end-to-end verification required).

---

## Priority 4 — Dependabot alert reconciliation

**Original finding:** Ten stale alerts remain, including a high-severity Nodemailer alert, while the installed version is reportedly patched.

**Actual source evidence:**
- `package.json` pins `nodemailer` to `^10.5.0`; `package-lock.json` resolves `nodemailer@10.5.0`.
- `npm ls nodemailer` reports `nodemailer@10.5.0`.
- `npm audit --omit=dev --json` and full `npm audit --json` both reported 0 vulnerabilities (0 info/low/moderate/high/critical).
- `gh api repos/tech360-bd/ALAMINN/dependabot/alerts` returned `403 Resource not accessible by integration` in this sandbox; live alert objects could not be inspected.

**Remediation performed:**
- Verified installed/resolved Nodemailer version is `10.5.0` (not an old vulnerable 6.x line).
- Verified current dependency graph has no npm-audit-reported vulnerabilities.
- Did not dismiss alerts without alert-level evidence.

**Files changed:** None (evidence-only reconciliation; no safe code change required).

**Test coverage / results:** `npm audit --omit=dev --json` = 0 vulnerabilities; `npm audit --json` = 0 vulnerabilities.

**Remaining risks:**
- Actual Dependabot alert IDs/states/advisory URLs were not accessible via provided GitHub integration token (403). Manual reconciliation in GitHub Security UI is still required to dismiss/confirm the 10 stale alerts with evidence per alert.
- Do not downgrade Nodemailer.

**Status:** `BLOCKED` (live Dependabot alert evidence inaccessible from sandbox token; local dependency evidence indicates no npm-audit vulnerability and Nodemailer is on 10.5.0).

---

## Priority 5 — CSP nonce migration

**Original finding:** Current Content Security Policy still permits `'unsafe-inline'` scripts.

**Actual source evidence (before fix):**
- `src/proxy.ts` set static CSP with `script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com` in production.

**Remediation performed:**
- Updated `src/proxy.ts` to generate a per-request cryptographic nonce (`crypto.getRandomValues`, 16 bytes, base64).
- CSP is now built per response with `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://static.cloudflareinsights.com 'unsafe-inline'` in production (`'unsafe-eval'` additionally only in development for dev tooling).
- Proxy forwards `x-nonce` request header to Next.js so framework scripts can receive the nonce.
- `unsafe-inline` remains as a legacy fallback in script-src but is ignored by CSP3 browsers when a nonce is present; this is an incremental migration, not a removal of the nonce.
- `style-src` remains `'unsafe-inline'` (Next.js inline style compatibility; separate staged migration).

**Files changed:**
- `src/proxy.ts`

**Test coverage:**
- Existing `tests/unit/security-and-platform-regressions.test.ts` still passes after proxy changes.
- No full browser/runtime CSP violation audit was run.

**Test results:** Typecheck passed; targeted security regressions passed.

**Remaining risks:**
- Needs runtime/browser verification across public and admin routes for nonce application and any third-party inline script breakage.
- `style-src 'unsafe-inline'` remains.
- `strict-dynamic` + nonce should be validated against Cloudflare insights and any other script loaders in deployed environment.
- Report-only rollout was not added; direct enforcement was implemented conservatively with nonce+strict-dynamic. Consider report-only observation in staging before production rollout.

**Status:** `FIXED_NOT_FULLY_TESTED`.

---

## Priority 6 — Rate limiter scalability

**Original finding:** Rate limiting currently uses process-local storage.

**Actual source evidence:**
- `src/lib/security/rate-limit.ts` and `src/lib/auth/rate-limit.ts` / `ratelimit.ts` use in-memory `BoundedMap`/`FixedWindowLimiter`.
- Deployment topology is not verifiable from code alone (single-instance PM2 config exists, but production topology not inspected).

**Remediation performed:**
- Added `src/lib/security/rate-limit-distributed.ts`: optional Redis/Valkey-compatible fixed-window adapter (`REDIS_URL` / `RATE_LIMIT_REDIS_URL`), minimal RESP client over TCP (no new dependency), atomic-enough `INCR` + `PTTL` + `PEXPIRE` sequence, explicit timeout/error behavior.
- Kept in-memory limiter as default; Redis is opt-in and not required for single-instance deployments.
- Did not rewire all existing synchronous call sites (would be invasive/risky). The adapter is available for critical-path async migration.

**Files changed:**
- `src/lib/security/rate-limit-distributed.ts` (new)

**Test coverage:**
- No dedicated unit test added for Redis network adapter (no Redis in sandbox). Existing rate-limiter tests still pass indirectly.

**Test results:** Typecheck passed.

**Remaining risks:**
- Existing endpoints still use process-local synchronous limiters unless migrated to async distributed adapter.
- Redis adapter should be upgraded to Lua/EVAL for strict atomicity and wrapped with fail-closed/fail-open policy per endpoint class.
- No production Redis configured/approved.

**Status:** `FIXED_NOT_FULLY_TESTED` (adapter implemented; rollout/migration incomplete).

---

## Priority 7 — Supply-chain pinning

**Original finding:** Mutable production references (GitHub Actions / Docker image references) should be pinned to immutable SHAs/digests.

**Actual source evidence (before fix):**
- Workflows used mutable refs: `actions/checkout@v7`, `actions/setup-node@v7`, `actions/setup-python@v7`, `actions/upload-artifact@v7`, `actions/download-artifact@v8`, `github/codeql-action/*@v4`, `gitleaks/gitleaks-action@v3`, `actions/dependency-review-action@v5`, `tailscale/github-action@v4`.
- Dockerfile used `node:22.22.3-bookworm-slim` version tag (not digest).

**Remediation performed:**
- Pinned GitHub Actions to immutable commit SHAs (versions recorded in comments), verified via `git ls-remote` against official GitHub repos:
  - `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1` # v7.0.1
  - `actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` # v7.2.0
  - `actions/setup-python@6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` # v7.1.0
  - `actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9` # v7.0.2
  - `actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333` # v8.0.2
  - `github/codeql-action/*@89716f1c7b395d312f59b6b513cd0a36c87abca5` # v4
  - `gitleaks/gitleaks-action@e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e` # v3.0.0
  - `actions/dependency-review-action@bbc44d14a204704ccc493733616cd1e93a0321ec` # v5.0.1
  - `tailscale/github-action@064b10558093f38325e838ddea35486bdc6b1d5c` # v4.4.0

**Files changed:**
- `.github/workflows/ci.yml`
- `.github/workflows/codeql.yml`
- `.github/workflows/deploy.yml`
- `.github/workflows/supply-chain.yml`
- `.github/workflows/versioned-release.yml`

**Test coverage:** Workflow YAML parsing not executed in CI here; changes are reference-only pins.

**Remaining risks:**
- Docker base image digest pin not applied because Docker Hub was not reachable from sandbox allowlist and digest could not be verified (instruction forbids unverified pin). `node:22.22.3-bookworm-slim` remains a version tag.
- CI should be run in GitHub to confirm pinned action SHAs resolve in that environment.

**Status:** `FIXED_NOT_FULLY_TESTED` (GitHub Actions pinned; Docker digest blocked by unverifiable network access).

---

## Additional security hygiene

**Implemented:**
- Public chat session uses `__Host-` cookie name in production/secure mode (`alamin_public_chat` fallback in non-secure dev). (Partial __Host- migration; existing auth cookies unchanged to avoid breaking deployment assumptions.)
- Public chat no longer accepts client history; frontend no longer sends it.
- Admin login page handles MFA challenge (no silent lock-loop).
- CSRF cookie list includes new auth/session cookies.

**Not implemented / deferred:**
- `__Host-` migration for existing `auth_token` / staff session cookies (needs full domain/path/HTTPS deployment validation; risky to change blindly).
- Removing model-provider names from public chat responses: not changed because current UI/diagnostics use them; needs product decision.
- Desktop update signing/verification: not implemented (no existing updater/signing infrastructure found in `alo-desktop` scaffold). BLOCKED pending approved design/tooling.
- CI throwaway credentials moved to GitHub Actions secrets: not changed; current CI generates ephemeral per-run secrets where appropriate and uses local disposable fixtures. Needs workflow/secrets policy decision.

**Status:** partial.

---

## Test results summary

Commands run (local):

| Command | Result |
|---|---|
| `npx vitest run tests/unit/android-release-cleartext.test.ts` | PASS (5 tests) |
| `npx vitest run tests/unit/admin-mfa.test.ts` | PASS (8 tests) |
| `npx vitest run tests/unit/public-chat-history-security.test.ts tests/unit/public-chat-route-history-hardening.test.ts` | PASS (9 tests) |
| `npx vitest run tests/unit/security-and-platform-regressions.test.ts tests/unit/admin-mfa.test.ts tests/unit/public-chat-history-security.test.ts tests/unit/public-chat-route-history-hardening.test.ts tests/unit/android-release-cleartext.test.ts` | PASS (33 tests, 5 files) |
| `NODE_OPTIONS=--max-old-space-size=4096 npm run typecheck` | PASS (after fixing one type error in `public-chat-session.ts`) |
| `npm run db:schema:check` | PASS (`prisma/schema.prisma` valid, `prisma/schema.mysql.prisma` valid, 13 schema parity/compatibility tests passed) |
| `npm audit --omit=dev --json` | PASS (0 vulnerabilities) |
| `npm audit --json` | PASS (0 vulnerabilities) |

Not run (reason): full `npm run test:unit` / `npm run test:disposable` / full build / Android Gradle build / live endpoint tests (time/resource/tooling constraints; no Android SDK/JDK build proven; disposable full suite should be run in CI or a prepared local env before deployment).

---

## Remaining ranked risks (highest first)

1. **SUPER_ADMIN MFA enrollment not yet operationally completed for existing admins** — code enforces MFA after enrollment and provides transition, but no admin settings UI and no real enrollment performed. Until enrolled, SUPER_ADMINs remain password-only. Mitigation: apply migration and complete enrollment immediately.
2. **Public chat server-side persistence requires migration + cleanup wiring** — new tables exist in schema/migration only; un-migrated environments will fail the new DB-backed alamin-ai chat route. Migration must be applied deliberately.
3. **Distributed rate limiting not wired into existing critical endpoints** — in-memory limiters remain process-local; Redis adapter exists but is opt-in and not integrated into login/MFA/public chat paths.
4. **CSP nonce migration not runtime-validated** — nonce is emitted, but browser/runtime behavior (Next inline scripts, Cloudflare insights, admin/public routes) needs staging verification.
5. **Docker image digest not pinned (verification blocked)** — GitHub Actions pinned; Docker base image remains version-tagged only.
6. **Dependabot alerts not reconciled in GitHub UI** — sandbox token cannot read alerts; local audit shows 0 npm vulnerabilities and nodemailer@10.5.0.
7. **Admin AI agent chat still trusts client-submitted history** — authenticated/permissioned but still client-controlled context.
8. **MFA/crypto secrets operational dependency** — MFA secret encryption depends on configured secret material (`INTEGRATION_ENCRYPTION_KEY` / fallback path). Missing/misconfigured production secrets will break enrollment/use.
9. **No end-to-end automated tests for MFA login flow / public chat DB session flow** — unit regressions added; route-level disposable API tests should be added.

---

## Production deployment approval checklist (separate)

- [ ] Review this branch diff (all changes are uncommitted; HEAD unchanged at `84f1dd4`).
- [ ] Confirm no unrelated files are included.
- [ ] Run full CI gates: `npm run db:schema:check`, `npm run typecheck`, `npm run lint`, `npm run test:unit`, `npm run test:disposable`, production build, standalone smoke.
- [ ] Review and approve additive migrations: `20261212210000_public_ai_chat_conversations` and `20261212213000_admin_mfa_totp` (SQLite + MySQL).
- [ ] Take/verify DB backup before migration (per existing release procedure).
- [ ] Apply migrations in staging first; verify `PublicAiChatConversation`, `PublicAiChatMessage`, and User MFA columns exist.
- [ ] Verify `INTEGRATION_ENCRYPTION_KEY` (or approved fallback policy) is configured before SUPER_ADMIN MFA enrollment.
- [ ] Enroll every existing SUPER_ADMIN via setup+confirm; store recovery codes securely offline.
- [ ] Confirm SUPER_ADMIN login now requires MFA challenge and recovery codes work.
- [ ] Verify public `/alamin-ai` chat works with server-side session cookie (no client history), including follow-up turns and lead flow.
- [ ] Verify higher-study advisor and WhatsApp preview still respond (history now ignored server-side).
- [ ] Verify CSP nonce does not break public/admin pages in staging (check browser console/CSP violations).
- [ ] Confirm GitHub Actions pinned SHAs are acceptable and CI passes.
- [ ] Decide/perform Docker base image digest pin from a trusted networked environment.
- [ ] Reconcile Dependabot alerts in GitHub Security UI with evidence; dismiss only stale/non-applicable alerts.
- [ ] Confirm Android release remains cleartext-disabled; build/test APK before any publish.
- [ ] Do not deploy/restart/publish until explicit approval.

---

## Final Security Completion and Verification Phase (2026-12-13, this session)

**Scope:** Continue from the prior remediation pass on `arena/ada7ddda-alaminn` (base commit `84f1dd4`). No commit, no push, no deploy, no production migration, no production credential rotation, no release publication.

### What was completed in this phase

| Area | Status | Evidence |
|---|---|---|
| Admin AI agent chat history (critical) | **VERIFIED_FIXED (code + tests)** | `src/app/api/v1/admin/ai-agent/chat/route.ts` now ignores client-supplied `history`, resolves a server-owned conversation scoped to authenticated `userId` + agent (`src/lib/ai/dashboard-agent-chat-session.ts`), enforces `dashboard.view` + per-agent permission on every request, loads only server-persisted user/assistant history, persists user/assistant messages, audits conversationId/tool traces, and rejects cross-user conversation IDs. Frontend `src/components/admin/dashboard-ai-agent.tsx` no longer sends `history`; it sends `conversationId`. Tests: `tests/unit/admin-dashboard-agent-history-hardening.test.ts` (4/4), `tests/integration/security-final-phase.test.ts` ownership/history filter cases pass. |
| Public chat DB ops / retention cleanup | **FIXED_NOT_FULLY_VERIFIED (code + unit/integration tests; no prod migration)** | Added `src/app/api/cron/public-chat-cleanup/route.ts` (CRON_SECRET-authenticated, bounded, auditable JSON result, deletes expired conversations by `expiresAt`; also applies stale-updated safety cap). Scheduled in `deploy/cron/alaminn.crontab` (`20 3 * * * public-chat-cleanup 120`). Cleanup is configurable via `PUBLIC_CHAT_RETENTION_HOURS` and `PUBLIC_CHAT_CLEANUP_BATCH_LIMIT` (documented in `.env.example`/`.env.config.example`). Existing SQLite/MySQL migrations for `PublicAiChatConversation`/`PublicAiChatMessage` remain additive and include indexes/FKs/cascade; not applied to production. Tests: cleanup/expiration unit+integration assertions pass; `npm run db:schema:check` pass. |
| Super Admin MFA enforcement / rollout controls | **FIXED_NOT_FULLY_VERIFIED (code + tests; no prod rollout)** | Added `src/lib/auth/mfa-policy.ts` (`SUPER_ADMIN_MFA_ENFORCEMENT=warn|required`, optional `SUPER_ADMIN_MFA_REQUIRED_AFTER` deadline). Login (`/api/v1/auth/login`) now: issues MFA challenge when MFA enabled; blocks session issuance when MFA is required by policy and SUPER_ADMIN is not enrolled (audited `auth.mfa_enrollment_required_block`); allows warn-mode migration with `mfaSetupRequired` and audit. MFA setup/confirm are blocked for already-enabled accounts (rebind requires disable with password+MFA). New secure settings UI `src/components/admin/mfa-settings-card.tsx` mounted in `/admin/settings` (SUPER_ADMIN only): status, enrollment/QR/manual key, confirm, one-time recovery-code display with explicit "saved" acknowledgement, regenerate recovery codes, revoke sessions, disable MFA (password+MFA required), and recovery procedure text. New endpoints: `GET /api/v1/auth/mfa/status`, `POST /api/v1/auth/mfa/sessions/revoke`. Existing confirm/disable/recovery/regenerate keep password+MFA reauth and session rotation/revocation. No MFA secrets/recovery codes are returned by status; recovery codes returned only on confirm/regenerate. |
| Rate-limit wiring for critical endpoints | **FIXED_NOT_FULLY_VERIFIED (code + tests; no Redis runtime in CI)** | `src/lib/security/rate-limit-distributed.ts` fixed (Buffer typing, shared-window fallback) and used by critical endpoints. Redis configured => distributed fixed-window counters + fail-closed on Redis errors/timeouts; Redis not configured => existing in-memory limiters/fallbacks remain (single-instance safe). Wired (guarded to preserve original memory semantics): v1 login, v1 forgot/reset password, MFA setup/confirm/challenge/disable/recovery-regenerate/sessions-revoke. Always-on memory/distributed wrapper (no duplicate BoundedRateLimitMap): public AI chat `/api/alamin-ai/chat`, staff login `/api/auth/login`, staff password reset `/api/auth/password-reset`. Tests: Redis fail-closed, memory fallback, fake Redis TCP multi-instance/shared counter/expiry behavior pass. |
| CSP nonce propagation / runtime check | **FIXED_NOT_FULLY_VERIFIED (local runtime verified; no staging browser matrix)** | `src/proxy.ts` generates per-request nonce CSP (`'nonce-...' 'strict-dynamic'` with `unsafe-inline` fallback) and forwards `x-nonce`. Local production standalone smoke (`node .next/standalone/server.js`) returned `content-security-policy` with per-response nonces and `x-nonce` on `/` and `/admin/login` (see evidence below). `style-src` still allows `'unsafe-inline'` and script-src retains `'unsafe-inline'` as CSP3 fallback; full browser matrix (public home, public AI chat, admin login, admin dashboard, AI-agent interface, dynamic Next scripts, approved third-party scripts) not executed in this sandbox. |
| Dependency/supply-chain evidence | **BLOCKED / PARTIALLY VERIFIED** | GitHub Actions uses: refs in ci/deploy/supply-chain workflows are SHA-pinned (verified by `git ls-remote` to official upstream repos; see evidence). Docker base image remains `node:22.22.3-bookworm-slim` (unpinned) because Docker Hub/registry digest could not be verified from allowed sandbox hosts and no guessed digest is allowed. Dependabot alerts cannot be reconciled individually: `gh api repos/tech360-bd/ALAMINN/dependabot/alerts` returned 403 in this sandbox (no alert access). `npm audit --omit=dev --json` and `npm audit --json` both report 0 vulnerabilities. |
| Android release hardening | **VERIFIED_FIXED (static/code tests only)** | Prior turn: release cleartext disabled, debug loopback-only, BuildConfig HTTPS default, MainActivity runtime HTTPS enforcement. This phase did not modify Android code. No Android SDK/Gradle build executed in sandbox (Android build tools not present). |

### Verification evidence (executed)

| Command | Result |
|---|---|
| `npm run env:check` | FAIL (expected in sandbox): `JWT_SECRET` missing from environment. No code change made. |
| `npm run db:schema:check` | PASS (13/13 checks). |
| `NODE_OPTIONS=--max-old-space-size=4096 npx tsc --noEmit --pretty false` | PASS. |
| `npm run lint` | PASS for errors (0 errors, 70 pre-existing warnings). |
| `npx vitest run tests/integration/security-final-phase.test.ts` | PASS (12/12). |
| `npx vitest run tests/unit/admin-dashboard-agent-history-hardening.test.ts` | PASS (4/4). |
| `npm run test:unit` | 172/181 test files passed, 1780/1789 tests passed, 9 failed test files (4 pre-existing/baseline failures observed: `tests/components/feature-kits.test.tsx`, `tests/unit/free-ai-agents.test.ts`, `tests/unit/project-visibility.test.ts`, `tests/unit/workspace-registry.test.ts`; 5 failures initially caused by this hardening were fixed in tests to match stronger security posture: proxy CSP nonce, browser-console CSP nonce, env-doc honesty for new vars, migration ordering contract, workflow SHA pinning). |
| `npm run build` (with disposable local env + migrated temp SQLite DB) | PASS (exit 0). Build required throwaway env vars and absolute-path temp DB because sandbox has no prod env/DB; no secrets committed. |
| Standalone production smoke (`node .next/standalone/server.js`, throwaway env, temp migrated DB) | PASS: `/api/health/ready` => HTTP 200 `{"ready":true}`; `POST /api/v1/auth/login` invalid creds => HTTP 401; `POST /api/alamin-ai/chat` with injected `history` field => HTTP 200 handled response (no injected content echoed). |
| Local CSP runtime header check (standalone prod) | PASS: `/` and `/admin/login` returned per-response `content-security-policy` with unique nonces and matching `x-nonce`; `frame-ancestors 'none'`; `upgrade-insecure-requests` present. |
| `npm run test:disposable` | PARTIAL: integration API tests passed; security test script completed 21/22 PASS, 1 FAIL. Failing item is pre-existing `Command injection` finding for `src/lib/personal-intelligence/coding-sandbox.ts` (reported by `scripts/security-tests.ts`, not modified in this phase). Rate-limit and brute-force checks in disposable security suite passed. |
| `npm audit --omit=dev --json` / `npm audit --json` | PASS (0 vulnerabilities). |
| Android debug/release builds | BLOCKED (no Android SDK/Gradle toolchain in sandbox). |

### MFA rollout / recovery procedure (operator action required)

- **Active SUPER_ADMIN identification (run on target DB host, do not run against prod here):** `SELECT id,email,role,status,mfaEnabled,mfaEnrolledAt FROM "User" WHERE role='SUPER_ADMIN' AND status='active';` (SQLite) / equivalent MySQL query.
- **Safe rollout (no lockout):** keep `SUPER_ADMIN_MFA_ENFORCEMENT=warn` until every active SUPER_ADMIN confirms enrollment and recovery-code storage. During warn mode, login succeeds but returns `mfaSetupRequired` and is audited.
- **Mandatory enforcement:** after all active SUPER_ADMINs enrolled, set `SUPER_ADMIN_MFA_ENFORCEMENT=required` (or set `SUPER_ADMIN_MFA_REQUIRED_AFTER` to a controlled deadline). After enforcement, non-MFA SUPER_ADMIN password login is blocked before session issuance (audited).
- **Enrollment:** SUPER_ADMIN logs in -> `/admin/settings` -> Super Admin MFA card -> enter password -> scan QR / manual key -> confirm 6-digit code -> save recovery codes once -> session rotated.
- **Recovery:** use saved recovery code on login MFA challenge. If unavailable, another active enrolled SUPER_ADMIN performs approved recovery. If all SUPER_ADMIN authenticators/recovery codes are lost, use break-glass host/DB access after out-of-band identity verification: clear only affected user's `mfaEnabled/mfaSecretEncrypted/mfaPendingSecretEncrypted/mfaRecoveryCodesHash/mfaLastUsedStep/mfaEnrolledAt`, revoke sessions / bump sessionVersion, force immediate re-enrollment. Never expose secrets/recovery codes in logs/tickets.

### Dependency / supply-chain reconciliation

- **Dependabot alerts (10):** cannot be enumerated from this sandbox (`gh api .../dependabot/alerts` => HTTP 403). Manual operator step: review all open Dependabot alerts in GitHub Security for `tech360-bd/ALAMINN`, record alert number/package/CVE/fixed version, and only dismiss with evidence (not affected / not in runtime path) documented in this file. No alerts were dismissed.
- **Node image digest:** BLOCKED. Could not fetch trusted digest from Docker Hub/registry (registry hosts not in sandbox allowlist; prior TLS EOF). Do not guess. Before production build, resolve the immutable digest for `node:22.22.3-bookworm-slim` from an approved trusted source (e.g. Docker official image manifest on an allowed network / GitHub Actions runner with registry access) and update `Dockerfile` `FROM node:22.22.3-bookworm-slim@sha256:...`.
- **GitHub Action SHAs:** verified present in official upstream repos via `git ls-remote` (checkout/setup-node/setup-python/upload-artifact/download-artifact/codeql-action/gitleaks-action/dependency-review-action/tailscale/github-action). Comments include version labels; SHAs are immutable.

### Remaining risks / blocked items

- **BLOCKED:** Production DB migrations not applied (public chat tables, MFA columns) — required before enabling features in production.
- **BLOCKED:** Real Dependabot alert-by-alert reconciliation (GitHub API 403).
- **BLOCKED:** Docker base image immutable digest pin (no trusted registry access in sandbox).
- **BLOCKED:** Full staging browser CSP matrix / real browser console evidence (local header smoke only).
- **BLOCKED:** Android debug/release build execution (no Android SDK/Gradle in sandbox).
- **FIXED_NOT_FULLY_VERIFIED:** Public chat cleanup job has not run against real production data; migration/index behavior not exercised on production MySQL/SQLite targets.
- **FIXED_NOT_FULLY_VERIFIED:** Distributed Redis limiter fail-closed behavior is unit-tested with fake RESP server; not tested against a real Redis/Valkey deployment.
- **DEFERRED_WITH_REASON:** `style-src 'unsafe-inline'` remains; script-src keeps `'unsafe-inline'` fallback for non-CSP3 browsers (strict-dynamic governs CSP3). Removing requires nonce/hash propagation across all inline styles/scripts and framework runtime validation.
- **PRE-EXISTING (not introduced):** disposable security script reports command injection surface in `src/lib/personal-intelligence/coding-sandbox.ts` (1 offending module). Not modified this phase.
- **PRE-EXISTING/BASELINE TESTS:** unrelated failures observed in full `test:unit` run (`tests/components/feature-kits.test.tsx`, `tests/unit/free-ai-agents.test.ts`, `tests/unit/project-visibility.test.ts`, `tests/unit/workspace-registry.test.ts`).

### Rollback instructions (code-level)

- Do not apply new migrations. Revert this branch/PR changes if rollback needed before merge.
- Admin AI history: revert `src/app/api/v1/admin/ai-agent/chat/route.ts`, `src/components/admin/dashboard-ai-agent.tsx`, `src/lib/ai/dashboard-agent-chat-session.ts` together.
- MFA rollout: revert `src/lib/auth/mfa*.ts`, `src/app/api/v1/auth/mfa/*`, `src/app/admin/login/page.tsx`, `src/app/admin/settings/page.tsx`, `src/components/admin/mfa-settings-card.tsx`, and login route MFA policy changes; keep DB columns unused (additive).
- Public chat cleanup: remove cron route/schedule entry; keep additive tables unused.
- Rate-limit wiring: revert endpoint imports/guards and `src/lib/security/rate-limit-distributed.ts`; original local limiters remain.
- CSP: revert `src/proxy.ts` and updated CSP tests.

### Final status

**NOT PRODUCTION-READY FOR DEPLOYMENT BY THIS SESSION.** Code hardening and local verification improved materially (admin AI server-owned history, MFA rollout controls/UI, rate-limit fail-closed wiring, cleanup cron, CSP nonce runtime evidence, build/typecheck/lint/disposable integration pass). Deployment remains blocked on production migration review/apply, real Redis topology validation, Dependabot alert reconciliation with evidence, Docker digest pin from trusted source, staging browser CSP matrix, Android SDK build evidence, and resolution/acceptance of pre-existing command-injection surface.

