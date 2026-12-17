# Phase 3 — Runtime, Mini-Services & Native Clients Remediation Report

- **Branch:** `arena/64d18549-alaminn` (base `97d93e694f0569cab26ad67e148bd4673cdcd00e`)
- **Date:** 2026-12-16
- **Status:** Complete (Android Gradle build `BLOCKED` in sandbox due to missing JDK/Android SDK)

## Summary of Changes

### 3.1 `mini-services/_shared/bun-shim.ts`
- Narrowed the modular-hash rejection regex in `verifyInternalCredential()` from `includes("$")` to `/^(argon2|pbkdf2|sha\d+|md5|bcrypt|scrypt)\$|^\$/` so legitimate raw `INTERNAL_SERVICE_SECRET` values containing `$` (preserved by `.env.config`) work while malformed hash prefixes (`sha256$...`, `$2b$...`, `argon2$...`) remain rejected.
- Validated/sanitized `Host` header and wrapped `new URL(...)` in `try/catch` (returning `400` on malformed URLs instead of `500`).
- Attached `.catch(() => {})` to `handlerPromise` in `Promise.race([handlerPromise, timeoutPromise])` so late handler rejections after a timeout cannot become unhandled promise rejections.

### 3.2 Standalone AI Gateway (`server-ai-service.ts`)
- Replaced bare `import "./src/lib/load-env"` (which did not invoke `loadEnvConfig()`) with explicit `import { loadEnvConfig }` + `loadEnvConfig()`.
- Removed `AUTH_SECRET` / `JWT_SECRET` fallback from `resolveGatewaySecret()` so the internal AI gateway only accepts a dedicated `INTERNAL_SERVICE_SECRET` (≥32 bytes in production, ≥16 bytes in dev/test), compared in constant time via SHA-256 + `timingSafeEqual` (also supporting `x-internal-service-secret` and case-insensitive `Bearer`).
- Guarded `PORT` and `maxTokens` parsing against `NaN` / out-of-range values, sanitized `x-request-id` (`/^[a-zA-Z0-9._-]{1,128}$/`), rejected browser-originated requests (`Origin` / `Sec-Fetch-*` / `OPTIONS` → `403`), enforced loopback-by-default binding via `resolveBindHostname(HOST)`, wrapped `new URL(...)` in `try/catch`, attached `.catch()` to `handleAiGatewayHttp(req, res)`, and made the entrypoint guard compatible with both CJS (`require.main === module`) and ESM (`import.meta.url`) while skipping auto-listen under `VITEST`.

### 3.3 Mini-Services & Workers (`mini-services/*`)
- Called `loadEnvConfig()` explicitly in `ai-worker`, `email-worker`, `audit-worker`, `health-monitor`, `notification-service`, and `messaging-channel` (fixing `ai-worker`'s bare `import "../../src/lib/load-env"`).
- `ai-worker/index.ts`: guarded `PORT` and `POLL_MS` against `NaN`, gated detailed `/health` queue counters behind `verifyInternalServiceRequest(req).ok` (matching sibling workers), wrapped `handleAiWorkerRequest` and `loop()` with `.catch()`, and skipped auto-listen under `VITEST`.
- `health-monitor/index.ts`: moved `clearTimeout(timeout)` into `finally`, set `redirect: "manual"` on target probes (so `x-internal-service-secret` cannot follow redirects), attached `.catch()` to `runCheckRound()` timers, and skipped auto-listen under `VITEST`.
- `audit-worker/index.ts`: recognized `mysqls://` in provider label and skipped auto-listen under `VITEST`. Note: `mini-services/_shared/db-shim.ts` is actively imported by `audit-worker/index.ts` and was kept.
- `notification-service/index.ts`: wrapped `decodeURIComponent(byType[1])` in `try/catch` (returning `400` instead of `500` on malformed percent-encoding) and skipped auto-listen under `VITEST`.
- `messaging-channel/index.ts` & `src/lib/realtime.ts`: added early `Content-Length` rejection (`413`), skipped auto-listen under `VITEST`, and wrapped `new URL(process.env.NEXT_PUBLIC_SITE_URL)` in `try/catch`.
- `mini-services/{ai-worker,email-worker,health-monitor,messaging-channel,notification-service}/package.json`: standardized `dev`/`start` scripts on `npx tsx` (matching `audit-worker` and the Node 22 runtime; `dev:bun`/`start:bun` retained).

### 3.4 Native Clients & Service Worker
- `alo-android/app/src/main/java/ai/alo/MainActivity.kt`: verified `build.gradle.kts` already isolates `http://10.0.2.2:3000` + `ALLOW_CLEARTEXT_DEV_ENDPOINT=true` to the `debug` variant (and release uses `https://alaminn.info` with cleartext disabled); added relative-path validation (`/` prefix, not `//`), `c.instanceFollowRedirects = false` (rejecting 3xx responses so credentials/cookies cannot follow redirects), and a 2 MiB response read cap.
- `alo-desktop/alo_desktop.py`: added `_validate_base_url()` (allowing only `https://` or loopback `http://`), `_NoRedirect` handler, path validation, 2 MiB response read cap, optional `name` parameter on `register()`, and removed unused `messagebox` import.
- `public/sw.js`: prevented `networkFirst()` from caching responses carrying `Set-Cookie`, `Cache-Control: no-store`, or `Cache-Control: private`.

## Verification

| Check | Result | Notes |
|---|---|---|
| `python3 -m py_compile alo-desktop/alo_desktop.py` + scheme validation | **PASS** | `ALO_DESKTOP_OK` (rejects remote `http://` & `file://`) |
| `node --check public/sw.js` | **PASS** | Valid JS |
| `node alo-android/check-cleartext.mjs` | **PASS** | Release Android config HTTPS-only |
| `./gradlew assembleDebug` (Android) | **BLOCKED** | JDK / Android SDK absent in sandbox |
