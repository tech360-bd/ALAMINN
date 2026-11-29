# Repository audit — current working tree, bounded scope

**Review snapshot:** 2026-11-27 (UTC)
**Branch:** `arena/391153e0-alaminn`
**Starting commit / branch base:** `c56c04cc2476a31f5fec2975d5c9e0827bf0e7e2`
**Current HEAD during this audit:** same starting commit; changes are uncommitted in the working tree.

> Static repository inspection and local test execution only. No production/staging host, database, secret, backup, restore, deployment, live provider, or external communication was accessed or changed. This is not a complete application/security/data audit.

## Stack and data boundaries observed locally

- Node.js 22.22.3; npm 10.9.8; Next.js `^16.4.6`, React/TypeScript, Prisma 7.10.1.
- The repository has SQLite/libSQL and MySQL-oriented Prisma configurations/migration histories. Their compatibility and deployed provider are not established by static files.
- Relevant existing models include executive `User`, `AiTask`, `AiApproval`, `AuditLog`, `KnowledgeChunk`, experimental `AgentOsTask`/`AgentOsApproval`/`AgentOsAudit`, and distinct messaging `Tenant`, `MessagingUser`, `Conversation`, `ConversationParticipant`, and `Message` records. Do not merge identities, re-key rows, or infer that one database/provider is active from schema presence.
- Existing deployment artifacts conflict across proxies, service managers, and ports. The active runtime, origin, TLS/proxy chain, process manager, data state, backups, restore capability, and recovery topology are unknown. See [`DEPLOYMENT-BASELINE.md`](DEPLOYMENT-BASELINE.md).
- A prior report in this path named another branch/base; that was historical text and has been replaced. Other older audit/proposal files must be read with their own historical/status banners.

## Changes present in this worktree

- Trusted client IP parsing and proxy-header handling changed across affected Next API routes, proxy code, Express middleware, and AI gateway; raw caller-controlled forwarded-chain reads were removed in the affected source. Active deployment trust, origin bypass, CDN behavior, and shared multi-instance rate limits remain unverified.
- Higher Study collection/robots/monitoring use a bounded HTTPS approved-source fetch helper with DNS-address checks/pinning and size/time/redirect limits. Local coverage does not establish deployed egress or source permission.
- Stale social publishing claims move to failed/operator review rather than automatic resend after an ambiguous provider result. Tests are isolated/mocked; no post was made.
- Historical operational documentation was withdrawn, qualified, or archived; detected credential-like examples were redacted in archived Markdown. The scan/test coverage is not exhaustive and does not prove the repository contains no secret.
- `docs/combined/EXTERNAL-REPOSITORY-ASSESSMENT.md` records a metadata inventory and targeted reviews for Code-Sync, Postmill, and MirrorFly. No external repository source, package, or service was integrated.
- A limited canonical AI Workspace slice is present: one `AgentIdentity`; owner/RBAC-scoped persistent chat with bounded history and an execution/idempotency ledger; explicit owner-scoped memory plus a separate private lexical reference-document store; three fixed, read-only public research tools for authorized Jara turns; and approval-required workflow drafts with requester self-approval denied through reviewed routes. Supported `AiTask` entrypoints now transactionally enqueue `AgentWorkflowJob` rows with lease/CAS fencing, heartbeat and recovery that avoids duplicate generation after ambiguous provider start. Prisma migrations add chat, memory, source-link, workflow, knowledge and queue structures. This does not complete the general scheduler, exact-action execution governance, full memory lifecycle, realtime, or cross-channel identity. SQLite and route-test evidence is local/disposable; MySQL/MariaDB engine replay, external cron scheduling, provider operation and production application remain unverified. See `docs/agent-platform/IMPLEMENTATION-REGISTER.md`.

## Current local validation evidence

- `npm run test:unit -- --reporter=dot`: 75 files / 835 tests passed; non-fatal missing-table diagnostics appeared in legacy provider-catalog/knowledge-chunk tests.
- `npx vitest run tests/integration --reporter=dot`: 17 files / 60 tests passed, including Agent owner-scoped knowledge/memory and workflow queue recovery/submission tests. Provider behavior remains mocked.
- `npm run typecheck`: passed. Agent UI/routes/libraries/executor-scoped ESLint passed with `--max-warnings=0`; other changed source was not covered by that scoped lint claim.
- `npm run test:disposable`: exited 0 with disposable API/integration fixtures; the security harness reported 22/22. This is not live-security acceptance.
- `python3 tests/migrations/sqlite_replay.py`: fresh/restored-copy/legacy-chat, knowledge and queue replay passed. Both Prisma schemas validated and SQLite client generation passed; no MySQL/MariaDB engine replay was performed.
- Production build passed with fixture SQLite and local-only test secrets; direct HTTP smoke returned home/chat UI 200 and cron 503 without a cron secret as expected. No browser/E2E was run.
- `git diff --check`: passed.
- Current source inventory: 144 model blocks per schema, 20 SQLite / 17 MySQL migration directories. Counts are not deployed database evidence.

These are bounded local results, not provider-, browser-, MySQL-, staging-, or production-verified acceptance. Exact evidence is tracked in [`TEST-AND-ACCEPTANCE-REPORT.md`](TEST-AND-ACCEPTANCE-REPORT.md), [`IMPLEMENTATION-STATUS.md`](IMPLEMENTATION-STATUS.md), and [`SECURITY-FINDINGS-REMEDIATION.md`](SECURITY-FINDINGS-REMEDIATION.md). The production build, MySQL engine replay, provider operation, browser E2E, staging, production, backups and restore remain unverified.

## Product and security status

A limited identity-aware ALAMINN Workspace slice exists, but the full requested canonical Agent platform remains incomplete. Explicit owner-scoped memory and separate private reference documents are implemented locally; source verification/citations, memory export/retention/correction, a universal task/permission/approval executor, skill lifecycle, cross-channel provider routing/communications, authenticated realtime, and unified cross-channel history remain incomplete. Selected existing workflow routes use a lease-fenced `AgentWorkflowJob` queue; external scheduling and MySQL runtime remain unverified. The experimental `AgentOs*` slice remains separate. The full requirement register and acceptance matrix remain incomplete.

No claims are made about live users, data, history, migrations, backups, restore/recovery readiness, production security, active deployment, or external providers. Preserve all existing IDs, records, relationships, and configuration; use only fresh disposable local databases for tests. Any production/staging discovery or change requires separate owner authorization and a reviewed non-destructive plan.
