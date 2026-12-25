# Contributing

See the [CI remediation and verification report](docs/CI-REMEDIATION-REPORT.md) for current gate results, CI-only checks, and the Phase H review boundary. to ALAMINN

This guide defines the non-destructive engineering workflow, environment configuration contract, dual-database schema parity rules, and mandatory verification checks for contributors.

## 1. Environment Configuration Contract

- **Canonical template:** `.env.config.example` (mirrored in `.env.example` for tooling compatibility).
- **Local configuration:** Copy `.env.config.example` to `.env.config` (or `.env.config.local`) and generate fresh local secrets (`openssl rand -hex 32`).
- **No `$` variable expansion:** `src/lib/load-env.ts`, `server.js`, `ecosystem.config.cjs`, and `scripts/check-env.mjs` parse `.env.config` literally without `$` interpolation so passwords containing `$` are preserved byte-for-byte.
- **Never commit secrets:** Every new `process.env.*` reference in `src/` or `scripts/` must be documented in `.env.config.example` and `.env.example` (enforced by `tests/unit/env-doc-honesty.test.ts`).
- Validate configuration with:
  ```bash
  npm run env:check
  ```

## 2. Dual Database Schema & Migration Parity

ALAMINN maintains strict 1:1 parity across **SQLite / LibSQL** (`prisma/schema.prisma`, `prisma/migrations/sqlite/`) and **MariaDB / MySQL** (`prisma/schema.mysql.prisma`, `prisma/migrations/mysql/`).

- Every schema change **must** be applied to both `prisma/schema.prisma` and `prisma/schema.mysql.prisma` along with matching additive SQL migrations in both `prisma/migrations/sqlite/` and `prisma/migrations/mysql/`.
- Never use destructive commands (`prisma db push --accept-data-loss`, `DROP TABLE`, or history rewrites).
- Validate both schemas and catalog parity non-destructively:
  ```bash
  npm run db:schema:check
  ```
- Production and container migrations run via `prisma.release.config.mjs` (`npm run db:migrate:release`), which validates `DATABASE_PROVIDER` against `DATABASE_URL` and fails closed on missing or relative paths.

## 3. External Service Governance

- Any **new** third-party API, AI provider, messaging gateway, webhook, storage backend, or SaaS connector must first be proposed and approved in the **Service Review & Approval Center** (`/admin/service-reviews`, `src/lib/service-reviews/`).
- Existing baseline integrations are inventoried as `isExistingService: true` (`existing_legacy_unreviewed`) and are never auto-disabled.
- Paid accounts, vendor signups, legal/DPA terms, or customer/student PII transfers require explicit `OWNER` authorization (`service_reviews.owner_decide`).

## 4. Required Quality Gates Before Opening a PR

All changes must pass strict multi-directory TypeScript (`noImplicitAny: true` across `src/`, `mini-services/`, `scripts/`, `prisma/`, `tests/`, and `server-ai-service.ts`), ESLint, unit/component/integration tests, and disposable API/security verification:

```bash
npm ci --no-audit --no-fund
npm run db:generate            # required for multi-directory typecheck and tests
npm run db:schema:check
npm run typecheck              # sets NODE_OPTIONS=--max-old-space-size=3072
npm run lint
npm run test:unit              # fast unit/component/lib suite
npm run test:integration:offline  # serialized offline integration/security suite
npm run test:coverage          # offline unit/component/integration coverage + lcov
npm run test:disposable        # live API & security checks against a disposable app
```
