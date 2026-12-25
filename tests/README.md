# Test suite — safe local usage

See the [CI remediation and verification report](../docs/CI-REMEDIATION-REPORT.md) for current gate results and remaining GitHub-hosted checks.

> Tests must never use production data, credentials, a shared database, or a live provider. The disposable API fixture refuses an unmarked target. Do not set `TEST_BASE_URL`, `SECURITY_TEST_BASE`, or `DATABASE_URL` to any existing/shared service/database.

## Commands

Run from the repository with dependencies installed from the lockfile:

```bash
npm ci --no-audit --no-fund
npm run db:generate
npm run typecheck
npm run lint
npm run test:unit
npm run test:integration:offline
npm run test:coverage
npm run test:disposable
```

`npm run test:unit` runs `tests/unit`, `tests/lib`, and `tests/components`. Run `npm run test:integration:offline` separately for the serialized `tests/integration` suite, including the slow final-verification directive audit. `npm run test:coverage` runs the offline suites (`tests/unit`, `tests/lib`, `tests/components`, `tests/integration`), enforces the coverage thresholds and emits `coverage/lcov.info`; it excludes `tests/api/**` because those suites require the live disposable application. Run `npm run test:integration` against a disposable server or `npm run test:disposable` to execute the API tests.

`npm run test:disposable` creates a fresh SQLite database by replaying the checked-in SQLite migrations, generates per-run test credentials, starts a local Next.js app on a dynamically allocated port (`ALAMINN_DISPOSABLE_PORT`), runs API/integration checks and (with `--security`) security probes, and removes the fixture on exit. It refuses an unmarked or unreachable server; never override its fixture URL to target an existing service. Port 25253 is used for the local SMTP test receiver. No actual email, WhatsApp, social post, or other external message is sent.

The unit suite is a local test suite, not a substitute for a disposable-database integration test. Some legacy unit tests log missing-table/provider warnings while asserting pure or mocked behavior; such output is not evidence of persistence. The end-to-end API/security suite uses the disposable fixture.

## Scope and limitations

- Unit tests, AST guards, mocked-provider tests, and SQLite disposable integration tests establish only the behaviors they actually cover.
- The security script can report a passing HTTP status while a probe is rate-limited; interpret output by test behavior and isolation, not its label alone.
- MySQL/MariaDB runtime, cross-replica rate limiting, deployed proxy trust, browser/device behavior, production state, live provider delivery, staging, backup/restore, and production recovery are not verified by these commands.
- Do not run `db:push`, seeds, migrations, collection jobs, social publishing, provider callbacks, or destructive cleanup against any database/service outside the fixture.

For current run-specific results, see [`../docs/combined/IMPLEMENTATION-STATUS.md`](../docs/combined/IMPLEMENTATION-STATUS.md).