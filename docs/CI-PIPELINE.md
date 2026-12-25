# CI pipeline — PR-only validation architecture

> Restored 2026-12-25. GitHub Actions run **validation only**: they never
> deploy, never restart services, never touch production configuration or
> data, and never merge pull requests. Deployment remains a manual,
> server-side operation (`deploy/`, `AUTO_DEPLOY_MAIN=false`).

## Workflows

| Workflow | Trigger | Jobs |
|---|---|---|
| `.github/workflows/ci.yml` | `pull_request`, `workflow_dispatch` | `quality`, `integration`, `disposable`, `build`, `audit`, `mysql-runtime`, `e2e` |
| `.github/workflows/supply-chain.yml` | `pull_request`, `workflow_dispatch` | `secret-scanning` (gitleaks, full history), `dependency-review` (fails on high) |

### ci.yml

- **quality** — pinned-lockfile `npm ci`, Prisma generation, dual-schema
  validation & parity (`db:schema:check`), environment configuration check,
  strict multi-directory TypeScript, ESLint, the fast unit/component/lib suite
  (`test:unit`), and a Python syntax check over repository tooling.
- **integration** — `npm run test:integration:offline`: the serialized
  offline integration and security regression suite, including the slow
  final-verification directive audit. These tests create isolated SQLite
  fixtures and mock external providers; they do not need live credentials.
- **disposable** — `npm run test:disposable`: API/security suites against a
  per-run disposable SQLite application (fresh DB from the checked-in
  migrations, per-run generated credentials, local SMTP fixture; refuses any
  shared target).
- **build** — production standalone build (SQLite client) with per-run build
  secrets, plus a standalone HTTP smoke via `node server.js`, then packages
  the bundle for the E2E job.
- **audit** — `npm audit --omit=dev` on the production dependency tree; any
  vulnerability fails the job. Fix dependency findings in
  `package.json`/`package-lock.json` (removals or explicit overrides with
  regression tests, e.g. `tests/unit/dependency-audit.test.ts`) — never with
  audit exceptions added just to obtain a green run.
- **mysql-runtime** — MariaDB 11.4 service: replay checked-in MySQL
  migrations with `prisma migrate deploy`, block the PR on **any** non-zero
  `prisma migrate diff` exit for both the SQLite and MariaDB
  schema↔migration pairs (drift is a hard failure, not a warning), run a
  read-only adapter/tables smoke, then build and boot the production bundle
  against the MariaDB client (`node server.js` smoke).
- **e2e** — downloads the standalone bundle from `build`, provisions its own
  disposable database + per-run admin credentials (`tests/fixtures/run-e2e.mjs`),
  and runs the Playwright suite against the production bundle. The job
  **fails when zero tests executed**: skipped-only runs are not coverage.
  The executed/passed/failed/skipped counts are uploaded as the
  `e2e-summary` artifact (`tests/e2e-report/e2e-summary.json`).

### supply-chain.yml

- **secret-scanning** — gitleaks over the full history, rules in
  `.gitleaks.toml`.
- **dependency-review** — GitHub dependency review on the pull request diff,
  `fail-on-severity: high`.

## Security properties

1. **Least privilege.** Top-level `permissions: contents: read` in both
   workflows. No job escalates.
2. **Immutable actions.** Every `uses:` is pinned to a full commit SHA with
   the version recorded in a trailing comment; enforced by
   `tests/unit/deploy/provisioning-security.test.ts`.
3. **No secrets exposure.** No repository secrets are referenced by `ci.yml`
   (only the runner-provided `GITHUB_TOKEN`, read-only, in
   `supply-chain.yml`). Everything tests need is generated per run inside the
   runner and discarded with the job, so fork pull requests cannot extract
   anything.
4. **No production reach.** No SSH/SCP/rsync, no deploy scripts, no PM2, no
   auto-merge, no push triggers — enforced by the same test file.
5. **Honest E2E evidence.** Zero-executed E2E runs fail the job.

## Local equivalence

The CI gates are the same commands documented in `README.md` /
`CONTRIBUTING.md`. The only CI-specific helpers are
`tests/fixtures/run-e2e.mjs` (Playwright orchestration) and
`scripts/ci-mysql-smoke.mjs` (MariaDB drift shadow + read-only runtime smoke),
both of which refuse any non-loopback or shared target.

## Dependabot & CODEOWNERS

`.github/dependabot.yml` monitors the `github-actions` ecosystem (restored
workflows) and npm weekly, with grouped React/Radix/Prisma/Tailwind updates
and manual review for React/Next majors. `/.github/CODEOWNERS` requires owner
review for `/.github/`, `/deploy/`, `/prisma/`, and the auth/RBAC/AI/social/
WhatsApp paths.
