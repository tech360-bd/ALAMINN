# CI Remediation and Verification Report

**Review date:** 2026-12-25 UTC
**Branch:** `arena/c63add11-alaminn` (base `4f3a5e3850e3c79587dbbc4e50bffba98bdf854c`)
**Scope:** CI/helper restoration, dependency remediation, canonical URL handling, test separation, offline integration coverage, webhook/ingestion review, security documentation, and repeatable verification.

This report records locally executed evidence separately from checks that require GitHub-hosted runners or repository configuration outside this workspace. It does not grant or approve deployment.

## 1. Executive result

The CI and security remediation code is implemented. The final local gates are green: clean dependency install, Prisma generation and schema parity/compatibility checks, typecheck, lint, unit, offline integration, coverage, disposable security checks, production build, standalone startup/health smoke, and production dependency audit.

Two boundaries remain:

1. **GitHub-hosted execution:** the new workflows have been parsed and statically tested, but have not run on GitHub runners in this session. Their live evidence is still required.
2. **Deployment:** this review does not alter server-side deployment state or enable automatic deployment. The checked-in `AUTO_DEPLOY_MAIN` reference is documentation only; no deployment activation was performed.

Consequently, the engineering work is ready for report review, but **Phase H remains gated** on the required remediation/security reports, their review, and an approved design preview.

## 2. Baseline and final results

| Gate | Baseline | Final result |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | Passed | Passed after final changes; 1,269 packages installed, Prisma postinstall completed |
| `npm run db:generate` | Passed | Passed |
| `npm run db:schema:check` | Passed | Passed; SQLite/MySQL valid, 14/14 parity/compatibility tests |
| `npm run typecheck` | Passed | Passed, exit 0 |
| `npm run lint` | Passed | Passed, exit 0; 0 errors, 62 non-blocking warnings |
| `npm run test:unit` | 2 failed, 1,875 passed because workflows were absent | **170 files / 1,732 tests passed** |
| `npm run test:integration:offline` | Included slow final-directive audit | **32 files / 169 tests passed** |
| `npm run test:coverage` | Not established in final baseline | **202 files / 1,901 tests passed; all thresholds passed** |
| `npm run test:disposable` | Passed | **13 files / 96 tests plus 22/22 security probes passed** |
| `npm run build` | Passed | Passed with disposable production environment |
| `node server.js` standalone + `/api/health` | Not established | Passed; health returned `{"success":true,"status":"ok"}` in the response data |
| `npm audit --omit=dev` | 8 high | **0 vulnerabilities, exit 0** |

Coverage summary for the executed coverage command:

- Statements: 44.87%
- Branches: 40.27%
- Functions: 50.70%
- Lines: 48.28%

These are measured whole-project totals, not claims that every individual module has high coverage. The repository's configured coverage command completed successfully with all configured thresholds.

## 3. Phase C — dependency security

### Changes

- Removed unused `react-email` and `@react-email/components` dependency chains, dropping 76 packages from the install graph.
- Kept MariaDB support through Prisma 7.10.1 and `@prisma/adapter-mariadb` 7.10.1.
- Resolved `mysql2` to **3.27.0** through the existing override.
- Added regression coverage in `tests/unit/dependency-audit.test.ts` so the unused email packages do not return and the MariaDB driver cannot silently downgrade into the affected range.

### Evidence

`npm ls` resolves `mysql2@3.27.0` beneath Prisma 7.10.1. The lockfile contains no `react-email` or `@react-email/components` package entry. A fresh `npm audit --omit=dev` reports:

```json
{
  "info": 0,
  "low": 0,
  "moderate": 0,
  "high": 0,
  "critical": 0,
  "total": 0
}
```

The audit is a point-in-time result, not a guarantee against future advisory publication.

## 4. Phase D — canonical site URL

### Implementation

`src/lib/site-url.ts` is the single resolver for public canonical URLs. It:

- defaults to `https://alaminn.info`;
- normalizes configured production, staging, and preview origins;
- validates environment-specific URLs;
- joins site-relative paths without trusting request `Host` or `X-Forwarded-Host` headers;
- rejects malformed or unsupported absolute inputs instead of emitting ambiguous metadata URLs.

Canonical consumers were updated across metadata, layout, robots, sitemap, JSON-LD, verification, SEO/breadcrumbs, links, llms.txt, journal, and case-study metadata.

Intentionally unchanged literals include user-agent strings, cron comments, administrator examples/placeholders, and the existing development localhost fallback in the environment test. These are not public production canonical URLs.

### Regression coverage

`tests/unit/site-url.test.ts` contains 14 passing tests, including a request-level regression proving that spoofed `Host` and `X-Forwarded-Host` headers cannot replace the configured canonical origin in `/.well-known/security.txt`.

The fresh-clone README instruction now explicitly requires replacing the template's relative SQLite `DATABASE_URL` with an **absolute** `file:/...` path. Local environment templates were not modified.

## 5. Phase A/B — CI and helper restoration

### CI workflows

- `.github/workflows/ci.yml`
- `.github/workflows/supply-chain.yml`
- `docs/CI-PIPELINE.md`

The workflows use read-only `contents: read` permissions, pinned full-length action commit SHAs with version comments, SQLite and MariaDB schema checks that fail on nonzero diffs, `DATABASE_PROVIDER=mysql` for the MariaDB path, `node server.js` for the standalone smoke path, and `fail-on-severity: high` for dependency review. Forbidden warning-only drift language is absent.

Pinned tags were checked against GitHub and resolve directly to the SHAs used in the workflows:

| Action | Tag | SHA |
| --- | --- | --- |
| checkout | v7.0.1 | `3d3c42e5aac5ba805825da76410c181273ba90b1` |
| setup-node | v7.2.0 | `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` |
| setup-python | v7.1.0 | `6d4fd22b20465ccc0f7354476588e8df7c9ca0e0` |
| upload-artifact | v7.0.2 | `cf430e030ddbb5b0abf93d22962f4752f3646cd9` |
| download-artifact | v7 | `37930b1c2abaa49bbe596cd826c3c89aef350131` |
| gitleaks-action | v3.0.0 | `e0c47f4f8be36e29cdc102c57e68cb5cbf0e8d1e` |
| dependency-review-action | v5.0.1 | `bbc44d14a204704ccc493733616cd1e93a0321ec` |

The dependency review action's public documentation confirms that `contents: read` is sufficient for dependency review. Public repositories can use it directly; private repositories require GitHub Advanced Security licensing.

Static checks passed for both workflow YAML documents. Original workflow tests pass **11/11**, and extended provisioning security guards pass **8/8**.

### Helpers

- `scripts/ci-mysql-smoke.mjs`
- `tests/fixtures/run-e2e.mjs`

Both helpers pass `node --check`. Their MariaDB information-schema parameterization, Playwright execution, and MariaDB adapter options were reviewed; **their full runtime paths have not been validated in this sandbox** because MariaDB and Chromium are not installed.

The production standalone path was validated separately and successfully using a disposable SQLite database and per-run secrets. No local or production configuration was changed.

### Actionable follow-up

On a GitHub-hosted runner, execute the new CI and supply-chain workflows and inspect their logs/artifacts. If the MariaDB or Playwright jobs fail, use their runner logs to distinguish workflow configuration from application behavior. The Prisma schema-engine download endpoint is blocked in this sandbox, so migration drift commands cannot be executed locally here; CI must continue to fail on nonzero diff exits rather than downgrade them to warnings.

## 6. Test separation and integration coverage

`test:unit` runs `tests/unit`, `tests/lib`, and `tests/components`.

`test:integration:offline` runs `tests/integration` with `--no-file-parallelism` so the slower final-verification directive audit no longer blocks the unit suite.

The existing API command named `test:integration` is unchanged.

Offline integration includes `tests/integration/final-verification-directive.test.ts` and the new `tests/integration/inbox-webhook-replay.test.ts`. The five inbox replay tests cover signed Messenger/Instagram delivery, stale events, concurrent duplicates, and channel namespacing.

## 7. Phase E — proxy and project visibility

Analysis is recorded in `docs/PROXY-PROJECT-GATE-REVIEW.md`.

The inspected implementation uses:

- a narrow slug lookup plus a separate full project lookup;
- public pass-through for public projects;
- session `projects.view` authorization for non-public previews;
- real 404 rewrites;
- server errors for database failures; and
- no authorization result cache.

**Recommendation:** request-scoped reuse only. Do not introduce a TTL or process-local authorization cache.

No proxy, project-page, database, or authorization runtime changes were made for Phase E.

## 8. Phase F — inbox ingestion and webhook coverage

`src/lib/inbox/ingest.ts` now performs transactional idempotency and handles the unique-race case. The concurrent replay test exposed Prisma `P2002` before the transaction rewrite and passes afterward.

Existing coverage includes WhatsApp/Meta/inbox HMAC verification, fail-closed behavior, stale timestamps, replay deduplication, multi-account persistence, verification challenges, and bounded raw-byte signatures.

The unified inbox route exposes `whatsapp`, `messenger`, and `instagram`. Email, website-chat, and social ingestion types are not exposed by that route. This is an explicit channel-boundary finding, not a claim that every integration type is covered by the unified inbox route.

The five replay tests pass, along with the existing inbox/WhatsApp focused tests. These tests exercise the application ingestion path; they do not prove external provider delivery or account-specific production configuration.

## 9. Documentation and repository hygiene

- `README.md`, `prisma/seed.ts`, `docs/CI-PIPELINE.md`, `CONTRIBUTING.md`, `tests/README.md`, and `docs/ALAMINN_DEPENDENCY_MATRIX.md` were updated for install, workflow, seed, and dependency behavior.
- `docs/SECURITY_ARCHITECTURE.md` retains its dated historical snapshot and adds a 2026-12-25 remediation note.
- 73 design screenshots were recompressed from approximately 42 MB to 26 MB. Paths, names, and dimensions were preserved. The compression is lossy, so original design evidence should remain available where pixel-perfect archival is required.
- Unused `zip-exclude.txt` and `scripts/mock-intel-server.js` were removed.
- No generated build, coverage, database, or E2E report artifacts are included in the change set.

## 10. Verification commands and status

| Command/check | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | Pass |
| `npm run db:generate` | Pass |
| `npm run db:schema:check` | Pass |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass; 62 warnings retained |
| `npm run test:unit` | Pass, 170 files / 1,732 tests |
| `npm run test:integration:offline` | Pass, 32 files / 169 tests |
| `npm run test:coverage` | Pass, 202 files / 1,901 tests; thresholds met |
| `npm run test:disposable` | Pass, 22/22 security probes |
| `npm run build` | Pass |
| Standalone `node server.js` + health | Pass |
| `npm audit --omit=dev` | Pass, 0 vulnerabilities |
| Helper `node --check` | Pass, syntax only |
| Workflow YAML parsing | Pass, syntax/static only |
| `git diff --check` | Pass |
| Playwright browser E2E | Not run locally; Chromium unavailable |
| MariaDB runtime smoke | Not run locally; MariaDB unavailable |
| GitHub-hosted workflow run | Pending repository execution |
| Production migration deployment | Not performed |

## 11. Review and Phase H decision

The required engineering evidence is now assembled in this report and in `docs/PROXY-PROJECT-GATE-REVIEW.md`, with the security remediation note in `docs/SECURITY_ARCHITECTURE.md`.

**Phase H remains gated** until the user and the appropriate engineering/security reviewers complete and approve those reports, confirm or schedule the GitHub-hosted checks, and approve a design preview. This report does not itself constitute that approval.
