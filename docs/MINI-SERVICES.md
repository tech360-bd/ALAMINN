# Mini-services inventory — what runs and what does not

Scope: `mini-services/` in this repository, as of 2026-12-03. This page exists because the
runtime topology is easy to misread: six services live in the tree, but only one of them is
started by a deploy artefact, and the scheduled `health-monitor` cron job is **not** the
`health-monitor` mini-service.

## Summary

| Service | Default port | Entry point | Started by | Consumed by | Status |
|---|---|---|---|---|---|
| `messaging-channel` (UMC) | 3010 (`UMC_PORT`) | `mini-services/messaging-channel/index.ts` | `deploy/alaminn-umc.service` (systemd, `node --import tsx`) | Caddy / nginx / OpenLiteSpeed and Next.js rewrite for `/socket.io/umc`; `tests/api/staff-lifecycle.test.ts` spawns it | **Deployed** (own `package.json` and lockfile) |
| `ai-worker` | 3007 (`AI_WORKER_PORT`) | `mini-services/ai-worker/index.ts` | nothing | `backfillLegacyQueuedAiTasks` is imported by `tests/integration/crud-factories-and-rbac.test.ts` | Not started; optional |
| `email-worker` | 3002 (`EMAIL_WORKER_PORT`) | `mini-services/email-worker/index.ts` | nothing | Input validators and the router are imported by `tests/integration/service-review-center.test.ts` and `tests/unit/security-and-platform-regressions.test.ts` | Not started; optional |
| `audit-worker` | 3003 (`AUDIT_WORKER_PORT`) | `mini-services/audit-worker/index.ts` | nothing | Nothing in the app | Not started; optional |
| `notification-service` | 3005 (`NOTIFICATION_SERVICE_PORT`) | `mini-services/notification-service/index.ts` | nothing | Nothing in the app | Not started; optional (in-memory log, no database) |
| `health-monitor` | 3004 (`HEALTH_MONITOR_PORT`) | `mini-services/health-monitor/index.ts` | nothing | Nothing in the app | Not started; optional |

`_shared/bun-shim.ts` and `_shared/db-shim.ts` are libraries used by the five loopback
services: loopback-only binding, bounded bodies, constant-time `INTERNAL_SERVICE_SECRET`
checks, and a Prisma 7 driver-adapter client.

## What the main application does instead

The Next.js application performs the same background work in-process, so no mini-service is
required for the platform to function:

| Work | Main application path |
|---|---|
| AI workflow generation | `src/lib/agent/workflow-queue.ts` (lease-fenced `AgentWorkflowJob` queue) driven by `GET /api/cron/agent-workflows` every minute |
| Transactional email | `src/lib/email/queue.ts` (durable `OutboundEmailJob` state machine) drained by `GET /api/cron/email-queue` every minute |
| Audit records | `writeAudit()` in `src/lib/admin-api-server.ts` writes `AuditLog` rows directly |
| In-app notifications | `Notification` rows written by the workflow queue and admin routes |
| Health monitoring | `GET /api/cron/health-monitor` every 5 minutes (`deploy/cron/alaminn.crontab`) |

Running a mini-service next to the application is safe for the two queue workers: both call
the same lease-fenced claim functions, so a second worker competes for jobs without
double-processing them.

## Health probes are opt-in

`GET /api/cron/health-monitor` always pings the application's own `/api/health`. It pings a
sibling mini-service only when that service's base URL is configured:

| Variable | Service |
|---|---|
| `MINI_SERVICE_NOTIFICATION_URL` | `notification-service` |
| `MINI_SERVICE_EMAIL_WORKER_URL` | `email-worker` |
| `MINI_SERVICE_AUDIT_WORKER_URL` | `audit-worker` |
| `MINI_SERVICE_HEALTH_MONITOR_URL` | `health-monitor` |

A sibling without a URL is reported as `not_configured` and is excluded from `up` / `total`.
A sibling with a malformed URL is reported as `down` with `error: "invalid_url"`, because a
typo should not look healthy. The response is `overall: "healthy"` only when no configured
target is down.

This is a change from the previous behaviour, which probed four hard-coded
`http://localhost:<port>/health` URLs on every run. Since nothing starts those services, the
monitor reported `degraded` every five minutes in production.

## Historical documents

`docs/ARCHITECTURE.md` describes a PostgreSQL / Redis / BullMQ worker topology and says the
worker "replaces the legacy standalone mini-services". That document is labelled historical
and is not evidence of the current runtime; the tables above are derived from the source tree
and the deploy artefacts. `docs/MASTER_ARCHITECTURE.md` and `MASTER-SPECIFICATION.md` still
list the five loopback services as side services, with ports that differ from the defaults in
the source (`MASTER-SPECIFICATION.md` assigns 3002–3005 in a different order).
