# ALAMINN

ALAMINN is a Next.js application repository containing public executive, Higher Study, English Learning, CRM, administration, AI-provider, social, and staff-messaging code. The checked-in source is the authority for implementation details; feature descriptions are not proof of external connectivity or a running deployment.

> **Evidence boundary:** No production or staging environment, deployed host, live database, backup/restore capability, or external provider was inspected or changed during the current review. Active topology and live state are unknown. Do not use documentation or scripts here as production authorization.

## Architecture at a glance

- `src/app/` — public pages, authenticated administration, and API route handlers.
- `src/lib/ai/` — existing provider routing, chat, knowledge retrieval, and provider-specific services.
- `src/lib/agent/` — a limited canonical Agent identity/capability runtime, owner-scoped explicit memories and private reference documents, fixed read-only Jara research tools, and reviewed workflow drafts. Supported workflows use a durable `AiTask`-linked queue with lease recovery; this is not the complete cross-channel Digital Twin, general task/approval governance, realtime, or full memory lifecycle.
- `src/lib/agent/local-code-worker.ts` and `/admin/ai-agents/evolution` — opt-in, CPU-first Ollama code proposals from explicitly supplied allowlisted source. The only delegated admin mutation is an audited AI task draft; no code execution, auto-apply, cloud fallback, privilege grants, or deployment. See [local code improvement](docs/agent-platform/LOCAL-CODE-EVOLUTION.md).
- `src/lib/auth/`, `src/lib/rbac.ts`, and `src/proxy.ts` — unified authentication (`StaffSession` + `AdminSession`), exhaustive `PERMISSION_REGISTRY`, `sessionVersion`/`passwordChangedAt` revocation, and request-boundary CSP/static guards.
- `src/lib/service-reviews/` and `/admin/service-reviews` — **Service Review & Approval Center**: non-blocking inventory of existing integrations, mandatory approval gate for new external services, anti-self-approval, and explicit `OWNER` authorization gate for paid services, vendor signups/legal terms, or PII transfers.
- `src/lib/email/queue.ts` (`OutboundEmailJob`) and `src/lib/agent/workflow-queue.ts` (`AgentWorkflowJob`) — single canonical lease-based durable queues for outbound email/campaigns and governed AI drafts.
- `src/lib/security/ssrf.ts`, `src/lib/social/crypto.ts`, `src/lib/upload-validation.ts`, and `src/lib/csv.ts` — DNS-pinned SSRF + redirect rejection, dedicated `INTEGRATION_ENCRYPTION_KEY` versioned AES-256-GCM envelopes (`v2:`), persistent upload validation/storage outside `public/`, and formula-safe streaming CSV exports.
- `mini-services/` — loopback-bound (`127.0.0.1`) internal workers (`audit-worker`, `notification-service`, `health-monitor`, `email-worker`, `ai-worker`, `messaging-channel`) authenticated via `INTERNAL_SERVICE_SECRET` and Prisma 7 driver adapters. Only `messaging-channel` is started by a deploy artefact; the others are optional and their health probes are opt-in — see [`docs/MINI-SERVICES.md`](docs/MINI-SERVICES.md).
- `src/lib/higher-study/`, `src/lib/english-learning/`, `src/lib/social/`, and UCI/UMC modules — centralized capability-aware admin CRUD factories and product-specific services.
- `prisma/` — dual SQLite (`schema.prisma`) and MySQL/MariaDB (`schema.mysql.prisma`) schemas in full 203-model parity, with `prisma.release.config.mjs` supporting production container and packaged release migrations.
- `tests/` — unit, component, integration, disposable API/security (dynamic port allocation), migration-replay, and schema-parity coverage. Pull requests are validated by the PR-only GitHub Actions pipeline in [`docs/CI-PIPELINE.md`](docs/CI-PIPELINE.md) (typecheck, lint, tests, disposable suite, production build, production dependency audit, MariaDB migration/drift gates, and Playwright E2E against the standalone build).

## Safe local checks

Use the pinned npm lockfile. API/security integration tests must use the generated, disposable SQLite fixture; do not point tests or seed scripts at an existing/shared database or live service.

```bash
# 1. Install the pinned dependency tree.
npm ci --no-audit --no-fund

# 2. Create your local configuration from the template, then replace every
#    <REPLACE_WITH_...> placeholder with fresh local secrets
#    (openssl rand -hex 32). For SQLite, also replace the template's relative
#    DATABASE_URL example with an absolute file:/... path. This step is
#    REQUIRED: scripts/check-env.mjs refuses to run without a configured
#    JWT_SECRET.
cp .env.config.example .env.config

# 3. Run the gates. CI (see docs/CI-PIPELINE.md) enforces the same chain on
#    every pull request.
npm run env:check
npm run db:schema:check
npm run typecheck
npm run lint
npm run test:unit
npm run test:integration:offline
npm run test:disposable
```

`npm run test:unit` covers unit/component/lib tests. The heavier offline
integration cases, including the slow final-verification directive audit, run
separately with `npm run test:integration:offline`; they use isolated
disposable databases and mocked providers. The API suite remains available
against the disposable application through `npm run test:integration` or
`npm run test:disposable`.

`npm run test:disposable` creates a new temporary SQLite database and test-only credentials, starts a local app, runs integration/security checks, and removes its fixture on exit. See [`tests/README.md`](tests/README.md). Do not run these commands with a production environment loaded.

## Data and change safety

- Preserve existing user data, IDs, histories, relations, and work; do not use destructive schema operations or unreviewed migrations.
- Use only isolated, disposable databases and test credentials for integration tests.
- Do not run `db:push`, migrations, seeds, collection/import jobs, provider actions, backup/restore, production verification, or deployment commands against a shared/live target based on repository docs.
- Production operations and external communications need explicit owner authorization at the relevant boundary. The Agent must never grant itself permissions.
- No external repository is copied into this tree by virtue of being listed. Check actual source, transitive dependencies, security, and per-repository license before any reuse; Postmill is AGPL-3.0 and requires a legal compatibility decision before copying, modification, bundling, or distribution.

## Current status and documentation

- [`docs/SERVICE_REVIEW_AND_GOVERNANCE.md`](docs/SERVICE_REVIEW_AND_GOVERNANCE.md) documents the Service Review & Approval Center, approval statuses, lifecycle states, and Owner gates.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) documents local setup, dual-schema parity rules, environment configuration, and quality gates.
- [`docs/combined/IMPLEMENTATION-STATUS.md`](docs/combined/IMPLEMENTATION-STATUS.md) records current local evidence and limitations.
- [`docs/combined/MASTER-REQUIREMENTS-REGISTER.md`](docs/combined/MASTER-REQUIREMENTS-REGISTER.md) is an incomplete requirements register, not a completion claim.
- [`docs/combined/SECURITY-FINDINGS-REMEDIATION.md`](docs/combined/SECURITY-FINDINGS-REMEDIATION.md) records security evidence and unresolved deployment-boundary risks.
- [`docs/combined/UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md`](docs/combined/UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md) describes the target unified Agent and non-destructive migration gates; only the limited AI Workspace slice exists locally, and the wider platform remains incomplete.
- [`docs/combined/EXTERNAL-REPOSITORY-ASSESSMENT.md`](docs/combined/EXTERNAL-REPOSITORY-ASSESSMENT.md) and [`docs/combined/JARVIS-TOPIC-METADATA-INVENTORY.csv`](docs/combined/JARVIS-TOPIC-METADATA-INVENTORY.csv) contain a bounded repository/dependency/license review; no external code is integrated.
- [`docs/MASTER_ARCHITECTURE.md`](docs/MASTER_ARCHITECTURE.md), [`docs/AGENT_SYSTEM.md`](docs/AGENT_SYSTEM.md), and [`docs/MEMORY_ARCHITECTURE.md`](docs/MEMORY_ARCHITECTURE.md) are proposals/requirements unless separately marked implemented and tested.
- Deployment-era guides are retired or review-only; consult [`docs/README.md`](docs/README.md) and [`docs/archive/README.md`](docs/archive/README.md). They are not runbooks.
