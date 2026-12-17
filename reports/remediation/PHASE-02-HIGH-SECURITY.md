# Phase 2 — High-Severity Security Remediation Report

- **Branch:** `arena/64d18549-alaminn` (base `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Status:** Complete (all sandbox-executable checks PASS)

## Summary of Changes

### 2.1 AES-256-GCM Tag Length Enforcement
- `src/lib/social/crypto.ts`: validated `iv.length === 12` and `tag.length === 16` before decryption and passed `{ authTagLength: 16 }` to `createDecipheriv("aes-256-gcm", ...)` (this was the last `createDecipheriv` call site in `src/`, `mini-services/`, and `scripts/` without explicit `authTagLength`). Truncated 4-byte tags and malformed IVs now return `null`.

### 2.2 MCP Server Event-Loop & DoS Protection
- `src/lib/personal-intelligence/mcp-server.ts`: added `hashMcpTokenAsync()` via `promisify(scrypt)` preserving the existing hash format (`N=1024, r=8, p=1`, same salt) and switched `authenticateMcpBearer()` and `issueMcpCredential()` to await it instead of blocking the event loop with `scryptSync`. Capped bearer token length at 256 chars and replaced the unbounded `mcpRateBuckets` `Map` with `BoundedMap` (10,000 max entries with expiry eviction).
- `src/app/api/v1/mcp/route.ts`: added pre-authentication per-client rate limiting (120 req/min via `createRateLimiter` keyed by `rateLimitKey(req)`) before invoking `scrypt` or querying the database.

### 2.3 Password Policy, Reset Ordering & Rate-Limit Keying
- `src/app/api/auth/password-reset/route.ts`: switched IP rate limiting from `clientIp(req)` to `rateLimitKey(req)` (eliminating the shared `"unknown"` bucket when `TRUST_PROXY=false`), enforced `validatePassword(input.newPassword)`, and verified the 6-digit reset code with `timingSafeEqual` (and atomic attempt increment on mismatch) **before** calling `hashPassword()`, then re-verified and claimed the code atomically inside `$transaction`.
- `src/app/api/auth/register/route.ts`, `src/app/api/staff/route.ts`, `src/app/api/staff/[id]/route.ts`: enforced `validatePassword()` on account creation and password updates; switched `register` rate limiting to `rateLimitKey(req)`.
- `src/app/api/v1/auth/forgot-password/route.ts`, `src/app/api/v1/auth/reset-password/route.ts`, `src/app/api/v1/newsletter/unsubscribe/route.ts`, `src/app/api/v1/higher-study/ai-services/route.ts`: switched rate-limit IP keys from `clientIp(req)` to `rateLimitKey(req)`.

### 2.4 English Learning & Higher Study Integrity
- `src/app/api/v1/english-learning/progress/route.ts`: rejected client-supplied `scorePercent` when `testId` is provided (`400`, `client_score_not_allowed`) so practice-test scores are computed strictly server-side by `POST /api/v1/english-learning/practice-tests/[slug]/submit`; completing a practice test still requires an existing server-graded score (`scorePercent_required_for_test_completion`). Switched rate-limit key to `rateLimitKey(req)`.
- `src/app/api/v1/higher-study/_lib/caller.ts`: rejected `"anonymous"`, `"default"`, and trivial repeated-character IDs (e.g. `"00000000"`) in `isValidAnonymousSessionId()`, and explicitly documented the `userId: null` trust boundary for anonymous `sessionId` callers.

### 2.5 Intelligence Grid Concurrency & Router Metadata
- `src/app/api/v1/admin/intelligence-grid/tasks/[taskId]/run/route.ts`: replaced non-atomic `gridTask.update` with an optimistic atomic `updateMany({ where: { id, status: task.status }, data: { status: "RUNNING", attempts: { increment: 1 } } })` (returning `409 concurrent_transition` on race), and populated `providerId` / `model` from the actual `runFreeAiRouter()` fields (`result.providerName` / `result.modelUsed`) instead of hardcoded `preferred` / nonexistent `.model`.

### 2.6 Upload Validation & Symlink Containment
- `src/lib/upload-validation.ts`: updated `looksLikePlainText()` to use `TextDecoder("utf-8", { fatal: true })` with `{ stream: b.length > 8192 }` so valid multibyte UTF-8 text (e.g. Bangla) split across the 8 KB sample boundary is accepted while truncated/invalid UTF-8 at EOF, NUL bytes, control chars, and `0x7f` are still rejected.
- `src/app/uploads/[filename]/route.ts` and `src/app/api/v1/admin/uploads/[filename]/route.ts`: enforced `lstat()` (`isFile() && !isSymbolicLink()`) and `realpath()` containment inside the resolved base directory before reading uploaded files.

### 2.7 Inbound Webhooks & Cron Auth
- `src/app/api/v1/webhooks/inbox/[channel]/route.ts`: lowered default `META_WEBHOOK_MAX_AGE_SECONDS` from `604800` (7 days) to `900` (15 minutes, clamped to ≤86,400s), downgraded synthetic `WEBHOOK_SESSION.role` from `"OWNER"` to `"VIEWER"`, added `X-Content-Type-Options: nosniff` + `Cache-Control: no-store` on GET verification, and added a bounded 300 req/min pre-signature rate limiter.
- `src/app/api/v1/whatsapp/webhook/route.ts` and `src/app/api/v1/social/webhooks/[platform]/route.ts`: added `Content-Type: text/plain; charset=utf-8`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` on GET `hub.challenge` responses, added bounded 300 req/min pre-signature rate limiters, normalized sec-vs-ms timestamps, and enforced the 15-minute replay window on `entry[].messaging[]` DM events in `social/webhooks`.
- `src/lib/cron-auth.ts`: raised minimum production `CRON_SECRET` length from 16 chars to 32 bytes (aligning with `.env*.example` and `server.js`) and updated `tests/unit/p1-security-hardening.test.ts`.
- `src/lib/prisma-adapter.ts`: recognized `mysqls://`, added `charset: "utf8mb4"`, and preserved `src/lib/database-url.ts`'s strict fail-closed rejection of query-string options on `mysql://` (enforcing env-based `DATABASE_SSL`, `MYSQL_SSL_CA`, `DATABASE_POOL_LIMIT`, `DATABASE_ACQUIRE_TIMEOUT_MS`).

## Verification

| Check | Result | Notes |
|---|---|---|
| `tests/unit/phase2-security-remediation.test.ts` + 9 related Vitest suites | **PASS** | 10/10 files, 54/54 tests |
| Note on `src/lib/ai/public-chat-session.ts` | Retained | Actively tested by 3 test suites and used by `cron/public-chat-cleanup` |
