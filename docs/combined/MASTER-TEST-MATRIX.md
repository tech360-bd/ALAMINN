# Master test matrix — incomplete

| Area / IDs | Existing or added test | Result and limitation |
|---|---|---|
| PWA SEC-03 | `tests/unit/service-worker-privacy.test.ts` | 9 simulated-worker tests pass; browser, shared-device and logout tests pending |
| Phone SEC-05 | `tests/unit/whatsapp-normalization.test.ts` | 11 targeted cases pass; provider send and legacy data migration unverified |
| Matching SEC-06 | `tests/unit/whatsapp-lead-matching.test.ts` | 4 mocked tests pass; owner isolation and legacy-format reconciliation absent |
| AI limit SEC-07 | `tests/unit/ai-services-rate-limit-capacity.test.ts` | 2 tests pass; distributed limits and trusted IP absent |
| Admin reset SEC-04 | `tests/api/admin-reset-concurrency.test.ts`; `tests/integration/auth-password-reset-session.test.ts` | Disposable API concurrency and session replay tests pass; mock suite 9 passed; MySQL and full race/rollback matrix pending |
| Staff auth SEC-01 | `tests/api/staff-lifecycle.test.ts` | Disposable staff reset and admin replay tests pass; MySQL and exhaustive route coverage pending |
| Bounded request bodies, original-byte webhook signatures, public schedule listener | `tests/unit/bounded-body.test.ts`, `tests/unit/ai-gateway.test.ts`, `tests/integration/whatsapp-webhook-security.test.ts`, `tests/integration/public-comment-body-limits.test.ts`, `tests/components/public-schedule-meeting-host.test.tsx` | 5 files / 32 tests passed locally. Some JSON routes still surface a bounded-reader rejection as 400; multipart route coverage is incomplete, and upstream/deployed limits plus browser/device behavior remain unverified. |
| Canonical Agent chat, private knowledge, capability/RBAC/idempotency | `tests/unit/agent-*.test.ts`, `tests/unit/stage-inbox-cms-chat-api.test.ts`, `tests/integration/agent-knowledge.test.ts`, `agent-memory.test.ts`, `agent-workflows.test.ts`, `tests/migrations/sqlite_replay.py`; current unit suite 78 files/860 tests and integration suite 18 files/64 tests pass | LOCAL UNIT/MOCKED-ROUTE/SQLITE REPLAY PASS; no browser/E2E, Agent route/queue runtime on MariaDB, live provider, or deployment acceptance; see `../agent-platform/TEST-EVIDENCE-INDEX.md` |
| Durable workflow queue (leases/fencing/recovery, admin/proposal/SOP submissions) | `src/lib/agent/workflow-queue.ts`, `tests/integration/agent-workflows.test.ts`, `/api/cron/agent-workflows` route test | LOCAL SQLITE INTEGRATION PASS; MariaDB migration/persistence CI does not exercise this queue runtime; no live provider, external cron schedule, load or deployment test |
| Other security, MAYA/Jara cross-channel functions, connectors, deployment | Existing `tests/`; requested full acceptance matrix remains incomplete | NOT VERIFIED; exact atomic requirement mapping and external acceptance outstanding |

| UCI SEC-08 | `tests/integration/uci-directory-pagination.test.ts` | 2 disposable SQLite tests passed; MySQL, concurrent changes and performance unverified |
| Admin password SEC-09 | `tests/unit/admin-password-policy.test.ts` | Byte-limit and legacy verification unit tests passed; endpoint coverage incomplete |
