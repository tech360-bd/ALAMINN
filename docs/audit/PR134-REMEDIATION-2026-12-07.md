# PR #134 remediation — RSS CI failure, eight CodeQL alerts, regression tests

Date: 2026-12-07 (UTC). Branch `arena/17805a57-alaminn`. Pull request #134 (draft, base `main`).

This record starts with the baseline taken **before any change**. The result
sections are added as each step is verified.

## A. Baseline (taken before any change)

| Item | Value |
| --- | --- |
| Repository | `tech360-bd/ALAMINN` |
| Working directory | `/home/user/ALAMINN` (repository root) |
| Branch | `arena/17805a57-alaminn` |
| HEAD | `bff068f45f70a65b871d31ee2c24f5a11c525679` |
| Remote branch | `origin/arena/17805a57-alaminn` at `bff068f` (identical to HEAD; 0 ahead, 0 behind) |
| Upstream tracking | not configured for the local branch; pushes use `git push origin arena/17805a57-alaminn` |
| `origin/main` | `dd320dd4a9a7110b9644e4fc13abcae849dba266` |
| Commits in the PR relative to `main` | 64 ahead, 0 behind (`git rev-list --left-right --count origin/main...HEAD`) |
| Working tree | clean (`git status --porcelain` empty) |
| PR #134 | OPEN, **draft**, base `main`, head `bff068f`, mergeable |

The directive's "50 commits" are the commits pushed after the previous head
`8d738bf`; the PR holds 64 commits relative to `main` in total. Neither set is
rewritten.

### Existing check results on `bff068f`

| Check | Result |
| --- | --- |
| Typecheck · Lint · Test · Security · Build | **fail** at step "Unit + integration tests" |
| MariaDB migration and persistence | pass |
| Container build and runtime readiness | pass |
| Analyze (JS/TS) | pass |
| CodeQL (check run) | **fail** — 8 new alerts, 7 high and 1 medium |
| npm audit (production) | **fail** |
| gitleaks (secret scan) | pass |
| dependency-review (PR only) | pass |

### Existing dependency audit exception

`security/audit-exceptions.json` holds one exception:

- `GHSA-ghv9-86vm-4v8m`, package `cross-spawn`, severity critical,
  path `prisma@7.10.1 → @prisma/dev@0.24.17 → foreground-child@3.3.1 → cross-spawn@7.0.6`,
  `approvedBy: null`, `expiresOn: 2027-01-15`.

It is not modified by this remediation.

### Test and build commands (from `package.json`)

| Purpose | Command |
| --- | --- |
| Type check | `npm run typecheck` (`tsc -p tsconfig.typecheck.json --noEmit`) |
| Lint | `npm run lint` (`eslint .`) |
| Unit and integration tests | `npm run test:unit` (`vitest run tests/unit tests/lib tests/components tests/integration`) |
| API tests | `npm run test:integration` |
| Disposable API and security suites | `npm run test:disposable` |
| Browser tests | Playwright (`playwright.config.ts`) |
| Production build | `npm run build` |
| Schema validation | `npm run db:validate`, `npm run db:validate -- mysql` |
| Migration replay | `python3 tests/migrations/sqlite_replay.py`, `npm run db:verify`, `node tests/migrations/client-parity.mjs sqlite`, `node tests/migrations/sqlite-recovery.mjs` |
| Production audit | `npm run audit:prod` (`node scripts/audit-prod.mjs`) |

## B. RSS test fix

Cause: `tests/unit/rss-feed.test.ts` asserted the production address
`https://alaminn.info` while the CI job sets
`NEXT_PUBLIC_SITE_URL=http://localhost:3000`. The feed implementation
(`src/lib/seo/rss-feed.ts`) was correct and is unchanged.

The test now sets the site URL itself and runs the same assertions for
`https://alaminn.info`, `http://localhost:3000` and the unset fallback:
absolute item links on the configured protocol, host and port; channel link
and `atom:link rel=self`; RSS 2.0 structure; permalink GUID equal to the link
and stable across builds; published and public rows included; draft, review,
unlisted, private, wrong-section and wrong-type rows excluded; item limit;
XML escaping. No assertion was weakened.

Result: 16 of 16 pass with `NEXT_PUBLIC_SITE_URL` unset, set to
`https://alaminn.info` and set to `http://localhost:3000`.

## C. CodeQL alerts (8) — remediation

The eight annotations of the failed CodeQL check run `146313289765` on
`bff068f` (read with `gh api repos/tech360-bd/ALAMINN/check-runs/146313289765/annotations`):

| # | Location | Rule | Root cause | Remediation | Regression tests |
| --- | --- | --- | --- | --- | --- |
| 1 | `scripts/case-studies/draft.ts:164` | Potential file system race condition | `existsSync(file)` and then `writeFileSync(file, …)`: another process could create or change the file in between | New `scripts/case-studies/draft-file.ts`: `writeNewFile` creates with `open(…, "wx")` (exclusive), syncs, closes, and removes only its own partial file on failure; `EEXIST` becomes `FileExistsError`. `replaceFile` (`--force`) writes a unique temporary file in the same directory and renames it over the destination. No delete-before-write. `draft.ts` also checks the slug with `cleanSlug`. | `tests/unit/case-study-draft-file.test.ts`, `tests/unit/case-study-draft-file-failures.test.ts` (16 tests: destination absent, present, concurrent attempts, permission errors, unexpected errors, cleanup) |
| 2 | `src/lib/seo/keyword-check.ts:29-31` | Double escaping or unescaping | Chained `.replace(/&amp;/…,"&")…replace(/&lt;/…,"<")`: `&amp;lt;` became `&lt;` and then `<` | New `src/lib/seo/html-text.ts` decodes entities once, in one pass (`decodeEntities`); `keyword-check.ts` uses it | `tests/unit/seo-html-text.test.ts` (33 tests) and the existing `tests/unit/growth-tools.test.ts` (33 tests) |
| 3 | `src/lib/seo/keyword-check.ts:115` | Bad HTML filtering regexp | `/<script\b[\s\S]*?<\/script>/gi` misses `</script >`, attributes on the closing tag, and an unclosed script | `html-text.ts` tokenizes the document: tags end at the first `>` outside a quoted attribute; `script`, `style`, `noscript`, `title`, `textarea` are raw text that ends at the first matching closing tag whatever its case, whitespace or attributes, or at the end of input; comments, doctypes and processing instructions are dropped. `visibleText`, `titleText`, `elementTexts` | same suites |
| 4–6 | `tests/e2e/seo-feeds.spec.ts:88, 97, 120` | Incomplete string escaping or encoding | `path.replace(/\//g, "\\/")` escaped only `/`; a backslash or any other pattern character in the path stayed active | `tests/support/regex.ts` (`escapeRegExp`, `pathPattern`) escapes `[.*+?^${}()|[\]\\]` and anchors the path at the end; the three sites use `pathPattern(path)`. Assertions and intent unchanged | `tests/unit/escape-regexp.test.ts` (19 tests) and the Playwright spec |
| 7 | `tests/unit/hero.test.ts:37-40` | Incomplete multi-character sanitization | `.replace(/<[^>]+>/g, "")` leaves `<script>` behind in input such as `<<script>` | `tests/support/jsx-text.ts`: a character scanner that removes only complete tags, understands quoted attributes and `{…}` expressions, repeats until stable, and keeps a `<` that does not open a tag. `hero.test.ts` uses `renderedText(h1)` | `tests/unit/jsx-text.test.ts` (8 tests) and `tests/unit/hero.test.ts` (9 tests) |
| 8 | `src/lib/http/safe-error.ts:23` | Log injection | ``console.error(`[${context}] errorId=${errorId}`, detail)`` wrote untrusted text with its line breaks | One `console.error` call with a single JSON object `{context, errorId, detail}`; `safeLogText` redacts secrets (cookie/authorization headers, `Bearer`/`Basic`, URL credentials, JWTs, GitHub tokens, AWS key ids, `name=value` for sensitive names), replaces control characters with spaces, bounds the length and says how much was cut. The returned id and the client response are unchanged | `tests/unit/safe-error-log.test.ts` (15 tests) and the existing `tests/unit/error-handling.test.ts` (10 tests) |

## D. Dependency audit (separate gate)

| Item | Finding |
| --- | --- |
| Tree before | `prisma@7.10.1 → @prisma/dev@0.24.17 → foreground-child@3.3.1 → cross-spawn@7.0.6`; `prisma` is in `dependencies`, so the package is in the production tree |
| Advisories (GitHub Advisory Database, read with `gh api advisories/…`) | `GHSA-ghv9-86vm-4v8m` / CVE-2026-137199, critical, `>=7.0.0 <7.1.0`; `GHSA-m6qr-m48x-3xhh` / CVE-2026-137198, high, `>=7.0.4 <7.1.0`; `GHSA-w3gc-668g-rf8f` / CVE-2026-137197, high, `>=7.0.0 <7.1.1`. All three: Windows only |
| Upstream releases (GitHub API, `moxystudio/node-cross-spawn`) | 7.1.0 fixes the first two, 7.1.1 fixes the third, 7.1.2 is a Windows batch-file fix on top |
| Parent constraint | `foreground-child@3.3.1` requires `cross-spawn: ^7.0.6`; 7.1.2 is in range. `package.json` and `overrides` are unchanged |
| Lockfile impact | one entry, `node_modules/cross-spawn`: version, `resolved`, `integrity` (3 lines) |
| Compatibility | identical exports (`_enoent`, `_parse`, `spawn`, `sync`) and file list; on non-Windows platforms the only change is a file-descriptor close fix in `readShebang`; `cross.spawn` and `foreground-child` smoke test passed with 7.1.2; the tarball's SHA-512 equals the lockfile's `integrity` |
| Result | `npm audit --omit=dev`: exit 0, 0 vulnerabilities. `node scripts/audit-prod.mjs`: exit 0, "0 critical, 0 high, 0 moderate, 0 low" |

`security/audit-exceptions.json` is **not modified**: it still lists
`GHSA-ghv9-86vm-4v8m` with `approvedBy: null`. The audit script now prints
`stale exception GHSA-ghv9-86vm-4v8m: advisory no longer reported — remove it
from security/audit-exceptions.json.` (a warning; exit status 0).

Owner decisions that remain: remove the stale exception entry, and correct the
PR description, which still says that no patched 7.x exists.

## E. Cross-cutting review (section 5 of the directive)

| Area | Finding | Action |
| --- | --- | --- |
| Other SEO tools using HTML extraction | `src/lib/kits/seo.ts` decoded entities with the same chained replacements as alert 2 and read the title with a regexp | Fixed with `decodeEntities` and `titleText`; five tests added to `tests/unit/seo-html-text.test.ts` (the test file is allowlisted by `.gitleaks.toml`, like every `tests/**/*.test.ts`) |
| Other dynamic regular expressions in browser tests | `project-case-studies.spec.ts`, `project-route-status.spec.ts`, `homepage-alignment.spec.ts` built patterns from page data or constants | Now use `pathPattern` / `escapeRegExp` |
| User-controlled names and paths in the draft script | The slug is validated with `cleanSlug` before it becomes a file name; `apply <file>` reads the path the operator types (intended for a local CLI); no shell is used | No change beyond the validation |
| Log formatting reuse across API routes | 96 `serverErrorId` call sites in `src`, every context argument is a string literal; other routes log with `console.error("label", err)`, which CodeQL did not flag | Not changed (would be unrelated refactoring) |
| Test helpers duplicating production logic | `tests/support/jsx-text.ts` is a test-only scanner for JSX source; production has no equivalent (the hero H1 is static JSX) | Kept as a tested helper |
| Other ad-hoc HTML stripping | `src/lib/higher-study/intelligence/collector.ts:300`, `src/lib/higher-study/monitoring/engine.ts:9,14` use their own regex strips; they are not SEO tools and were not flagged | Not changed; documented here |

## F. Local gates (run on the working tree before the commits)

| Gate | Command | Result |
| --- | --- | --- |
| Type check | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0; 0 errors, 40 warnings (none in the changed files) |
| Unit and integration tests | `npm run test:unit` with the CI environment | exit 0; 152 files, 1585 tests passed |
| RSS test, three site URLs | `npx vitest run tests/unit/rss-feed.test.ts` | 16 passed with the variable unset, `https://alaminn.info`, `http://localhost:3000` |
| API tests and security script on a disposable application | `node tests/fixtures/run-api.mjs --security` | exit 0; `tests/api` 11 files, 71 tests passed; `scripts/security-tests.ts` 22 of 22 |
| Browser tests, changed specs | `npx playwright test tests/e2e/seo-feeds.spec.ts tests/e2e/project-case-studies.spec.ts tests/e2e/project-route-status.spec.ts tests/e2e/homepage-alignment.spec.ts` | exit 0; 57 passed, 1 skipped |
| Browser tests, full suite | `npx playwright test` | exit 0; 149 passed, 5 skipped |
| Production build | `npm run build` | exit 0 |
| Schema validation | `node scripts/prisma-generate.mjs validate sqlite`, `… validate mysql`, `npm run db:schema:check` | exit 0; 13 tests passed |
| SQLite migration replay | `python3 tests/migrations/sqlite_replay.py` | exit 0 |
| Database catalog | `npm run db:verify` | **exit 1 — environment, not verified**: the local SQLite fixture has no `_prisma_migrations` ledger because `prisma migrate deploy` cannot run in this sandbox (the engine download is blocked). The same run reported 169 tables, 0 invalid foreign keys and an intact database. The step passed in CI on `bff068f` |
| Client parity | `node tests/migrations/client-parity.mjs sqlite` | exit 0; 169 models |
| Backup and recovery | `node tests/migrations/sqlite-recovery.mjs` | exit 0; 169 tables |
| MariaDB migrations | — | not run locally (no MariaDB); the CI job runs them |
| Container build | — | not run (Docker is not installed) |
| Production audit | `npm audit --omit=dev`, `node scripts/audit-prod.mjs` | exit 0 and exit 0 (section D) |
| Secret scan | gitleaks | **not run locally** (the release binary is not reachable from this sandbox). A pattern scan of every changed and new file found only synthetic fixtures in `tests/unit/safe-error-log.test.ts` |
| Dependency review | — | GitHub only; read from the PR checks |

CodeQL itself was not run locally. Its result is taken from the GitHub check
on the new head (section G).

## G. Git and pull request

| Item | Value |
| --- | --- |
| Branch | `arena/17805a57-alaminn` |
| Base of this work | `bff068f45f70a65b871d31ee2c24f5a11c525679`; the remote branch was at the same commit when the push was made |
| Push | `git push origin arena/17805a57-alaminn` → `bff068f..6eb42d7` (fast-forward, no force) |
| Pull request | #134, open, **draft**, base `main`, head `6eb42d7`, not merged, no deployment |

Commits, in order:

| Commit | Subject |
| --- | --- |
| `ea94b66` | `fix(rss): respect configured site URL in feed tests` |
| `b682b41` | `fix(security): remediate CodeQL findings in application and tests` |
| `93d446f` | `test(security): add regression coverage for CodeQL remediations` |
| `2543814` | `fix(security): extend the CodeQL remediations to the other instances found in review` |
| `a54fd55` | `fix(deps): update cross-spawn to 7.1.2 for the patched 7.x release` |
| `6eb42d7` | `docs(audit): record the PR #134 remediation evidence` |

Each of the first five commits type-checks and passes its own tests when it is
checked out on its own (checked in a temporary worktree; removed afterwards).

GitHub checks on `6eb42d7`:

| Check | Result |
| --- | --- |
| CI run 47742625618 · Typecheck · Lint · Test · Security · Build (job 146377125549) | success — schema validation and SQLite migration replay, typecheck, lint, unit and integration tests, disposable API and security suites, production build, standalone smoke test |
| CI · Container build and runtime readiness (146377125779) | success |
| CI · MariaDB migration and persistence (146377125940) | success |
| CodeQL run 47742625751 · Analyze (JS/TS) (146377125691) | success |
| CodeQL check 146377927570 | success, 0 annotations; "No new alerts in code changed by this pull request" |
| Supply Chain run 47742625664 · gitleaks (146377126361) | success |
| Supply Chain · npm audit (production) (146377126539) | success |
| Supply Chain · dependency-review (146377125936) | success |

On `bff068f` the same checks were: CI failed at the unit tests, the CodeQL
check failed with the eight alerts, and npm audit (production) failed. The
code-scanning alerts API is not readable with the token used here (HTTP 403),
so the evidence for the alert state is the check run's conclusion and its
annotations.

## H. Still open

- Owner decisions: remove the stale `cross-spawn` exception entry; correct the
  PR description, which still says that no patched 7.x exists.
- Unchanged from the earlier audit: undated impact cards, active chip contrast
  3.23:1, JSON-LD on the remaining pages, soft-404 answers for missing
  articles, case studies, journal entries and English-learning courses,
  wrapping ALO Labs step titles, photograph and AI-likeness permissions, and
  the two production migrations that exist only in the sandbox
  (`20261207000000_journal_visibility_and_covers`,
  `20261208000000_project_case_study_fields`).
- The PR is a draft; it has not been approved, marked ready, merged or
  deployed.
