# Development reference — local code and test boundaries

> Earlier versions of this file contained stale model/route counts, deployment assumptions, cron examples, destructive database recovery steps, and environment-specific commands. Those sections are withdrawn. This file intentionally does not provide deployment, production database, seed, backup/restore, or service-control instructions. No production/staging environment was accessed or changed for the current review.

## Source map

- `src/app/` — Next.js pages and API route handlers.
- `src/lib/auth/`, `src/lib/rbac.ts`, `src/proxy.ts` — auth, permissions, and request-boundary logic.
- `src/lib/ai/` — AI provider routing, knowledge retrieval, tools, and dashboard-scoped agent capabilities. This is not a complete single-identity ALAMINN Digital Twin.
- `src/lib/higher-study/`, `src/lib/english-learning/`, `src/lib/social/`, `src/lib/uci/` — domain services and integrations.
- `prisma/schema.prisma`, `prisma/schema.mysql.prisma`, and provider-specific migration directories — schema sources; no active DB provider or production state is inferred.
- `tests/` — unit, isolated integration, API/security, migration, and schema-parity coverage.

## Safe local workflow

Use the version selected by `.nvmrc`, install from `package-lock.json`, and run static checks without a production environment loaded:

```bash
npm ci --no-audit --no-fund
npm run db:generate            # generates the Prisma client for the selected provider
npm run typecheck              # sets NODE_OPTIONS=--max-old-space-size=3072 internally
npm run lint
npm run test:unit
npm run test:coverage          # offline coverage + coverage/lcov.info (excludes tests/api/**)
npm run test:disposable        # live API & security checks against a disposable app
```

`npm run test:disposable` provisions its own temporary SQLite database, per-run test-only secrets, local app instance, and cleanup marker. It refuses unmarked targets and removes its fixture. Do not pass a custom database or base URL, source a deployment `.env`, or run against any shared or live service. See [`tests/README.md`](tests/README.md).

## Database and schema work

Preserve all existing users, IDs, relationships, history, and work. Never use schema push, reset, seed, migration, import, restore, or cleanup operations against an existing/shared database as part of local testing. For schema changes, review both provider schemas and the migration diff, then rehearse only on fresh disposable databases with synthetic data. Passing SQLite tests do not establish MySQL/MariaDB runtime compatibility.

See [`docs/PHASE-5-DATABASE.md`](docs/PHASE-5-DATABASE.md) for current repository-level migration and data-preservation notes; it is not a production runbook or approval.

## Agent and external-provider boundaries

- A future Agent must have one canonical identity, personality, runtime, memory, and governance system; MAYA/Jara capabilities cannot create independent assistants.
- External communications, public/business-impacting actions, production changes, and sensitive/irreversible actions require explicit owner authorization at the relevant boundary. The Agent must not grant itself permissions.
- External source code is not to be blindly cloned, copied, installed, or bundled. Review actual code, dependency tree, license, and security posture per repository. Postmill is declared AGPL-3.0 and requires legal compatibility review before copying, modifying, bundling, or distributing.

Current reproduced checks and known limitations are in [`docs/combined/IMPLEMENTATION-STATUS.md`](docs/combined/IMPLEMENTATION-STATUS.md). Production/staging, live providers, backup/restore, recovery, and complete Digital Twin acceptance remain unverified.
