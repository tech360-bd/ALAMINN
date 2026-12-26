# Phase 11 — Production Release Preflight (READ-ONLY)

_Prepared 2026-12-26 from the sandbox, independently re-verified.
Supersedes the 2026-12-25 version of this document (which is preserved in
git history at `d5e84d6`/`766410d`)._

**No production state was changed:** no deploy, no PM2 restart/reload, no
migrations, no Nginx/Cloudflare edits, no production writes of any kind.
All runtime checks ran against a locally built candidate on a disposable
sandbox database. Production was inspected only with read-only fetches.

**Awaiting explicit written production deployment approval from the project
owner. STOP CONDITION at the end of this document.**

Verdict vocabulary used throughout: **PASS**, **FAIL**, **BLOCKED**,
**NOT VERIFIED**.

**Follow-up (same day, owner-directed “complete all missing work”):** every
in-repo CI failure from PR #191 has been fixed on branch
`arena/017f17b9-alaminn` and re-verified locally (§6/§7/§12 updated).
Production is still untouched and un-deployed; the follow-up must merge
and go green in CI, then deploy by its merged `main` SHA (§10).

---

## 1. Candidate commit — PASS (identity reconciled)

| Item | Evidence (2026-12-26) |
|---|---|
| Repository / remote | `origin = https://github.com/tech360-bd/ALAMINN.git` (fetch + push) — **PASS** |
| Task-stated candidate | Branch `arena/f0068a6b-alaminn`, reported commit `d5e84d6` |
| Actual branch tip now | `766410ddc2108504a75854f88b0bcca79413ded7` (`git ls-remote origin arena/f0068a6b-alaminn`) — i.e. `d5e84d6` **plus** the previous (2026-12-25) version of this preflight doc |
| Merged state | PR #191 (`Premium homepage redesign + Higher Study Course Finder…`) merged 2026-12-26T05:04:09Z as merge commit `626011fa6b79f9a99524719e3a50bc7dc15a5f44` on `main`; parents `1ae126f004de6540e015223fa3ba71fe4d007681` (base) + `766410d` (GitHub API) |
| This working branch | `arena/017f17b9-alaminn` @ `626011fa6b79f9a99524719e3a50bc7dc15a5f44`, identical to `origin/main` |
| Tree equality | `git diff 766410d..626011f` = **empty** (merge tree == candidate-branch tree). `git diff d5e84d6..766410d` = only `docs/PHASE-11-RELEASE-PREFLIGHT.md` (+189, previous version). **Therefore the code in merged `main@626011f` is byte-identical to reported candidate `d5e84d6`.** |
| Commits in release (PR #191, GitHub API `commit_count=4`) | `133cb0e` redesign + Course Finder/Guidelines → `7a8aa20` saved-sync + status doc → `d5e84d6` doc fix → `766410d` Phase 11 preflight (previous version). Plus merge commit `626011f` on `main`. |
| Base | `1ae126f004de6540e015223fa3ba71fe4d007681` (previous `main`, PR #190 merge) |
| Working tree | **Clean** (`git status --porcelain` empty) before this doc edit; no uncommitted user work; no unexpected production-only changes (single remote, candidate is the only delta vs base) |
| Local checkout depth | Shallow/grafted (`git rev-parse --is-shallow-repository` = true). Parent chain verified via GitHub API + fetched objects, not local history alone — noted so the evidence is not overstated. |
| Diff size vs base (code candidate `d5e84d6`) | 50 files, **+2105 / −1485** |
| Schema changes | **None** — `git diff base..d5e84d6 -- prisma/` = 0 lines |
| Dependency changes | `package.json`: only `+ "pdf-lib": "^1.17.1"` (lockfile updated in same diff) |
| New API routes | Exactly 1: `GET /api/v1/higher-study/guidelines` (`src/app/api/v1/higher-study/guidelines/route.ts`) |
| New env requirements | **None.** The new route references only the pre-existing optional `HIGHER_STUDY_REFERRAL_SECRET` (fallback `"alaminn-hs"`), already used by Higher Study helpers. No `.env*` example files changed in the diff. |

**Conclusion:** the intended release is exactly identified. Deployable SHA
going forward should be the merged `main` tip `626011f…` (code-identical
to `d5e84d6`), not the stale reported short SHA on its own. See §10.

## 2. Current production commit / baseline

Production domain `https://alaminn.info`, production port `3056` (per task
and repo config). Read-only fetches performed 2026-12-26 (~10:48 UTC) via
the fetch tool. Direct `curl` from the sandbox to `alaminn.info:443`
fails with `OpenSSL SSL_ERROR_SYSCALL` (sandbox egress allowlist) — that
is a sandbox limitation, **not** evidence about production.

| Item | Status | Evidence / exact owner command to close |
|---|---|---|
| Live site HTTP (homepage) | **PASS** (baseline intact, candidate NOT deployed) | `https://alaminn.info/` fetched 2026-12-26: **previous** design (headline “Transforming Strategy Into Scalable Operations…”, portrait + operating-model diagram). Candidate redesign is not live. |
| API health (live) | **PASS** | `GET https://alaminn.info/api/health` → 200 `{"success":true,"message":"Alaminn.info is operational.",…,"timestamp":"2026-12-26T10:48:37Z"}` |
| Course Finder (live) | **PASS** (old version serving) | `GET /higher-study/course-finder` → old page (“Courses 464 … Filter by subject, specialisation, study mode, tuition range…”), real production data present (464 courses). No candidate Quick-Finder lock panel / Guidelines download visible. Candidate not deployed. |
| Sitemap (live) | **PASS** | `GET /sitemap.xml` → 200, production URLs (destinations, universities with `lastmod` 2026-11-23, etc.) |
| Robots (live) | **PASS** | `GET /robots.txt` → 200 (Cloudflare-managed block + app rules disallowing `/api/`, `/admin`; `Sitemap: https://alaminn.info/sitemap.xml`) |
| Guidelines endpoint (live) | **NOT VERIFIED** (status code) | Fetch tool returned an error for `GET /api/v1/higher-study/guidelines?country=uk` on production, consistent with the route being absent on the old code (404), but the tool does not expose the status code. Owner: `curl -s -o /dev/null -w '%{http_code}\n' 'https://alaminn.info/api/v1/higher-study/guidelines?country=uk'` — expect 404 pre-release, 200 post-release. |
| Current production commit | **BLOCKED** | Not derivable from sandbox (no SSH). On server: `cd ~/alaminn.info && readlink -f current && git -C "$(readlink -f current)" rev-parse HEAD` |
| PM2 app identity/status | **BLOCKED** | Expected `alaminn-info` on `127.0.0.1:3056` (repo `ecosystem.config.cjs`). On server: `pm2 list && pm2 describe alaminn-info`. PM2 is not installed in the sandbox. |
| Node.js version (prod) | **BLOCKED** | Pinned by `.nvmrc` = `22.22.3`; sandbox matches (`node -v` → `v22.22.3`). On server: `node -v` inside the app dir. |
| Production port | **PASS (config) / BLOCKED (live listener)** | Repo Nginx config proxies `127.0.0.1:3056` (see below); PM2 config defaults to 3056. Live: `ss -ltnp \| grep 3056` on server. |
| Nginx routing (live) | **BLOCKED** | Repo config reviewed (§8): 443 http2, `server_name alaminn.info www.alaminn.info`, `/` → `127.0.0.1:3056`, `/_next/static/` → 3056, `/api/health` → 3056, www → apex 301, unknown Host → 444. Live: `nginx -t && nginx -T \| grep -A2 server_name` on server. |
| HTTPS certificate | **BLOCKED** | Repo config: Let’s Encrypt `/etc/letsencrypt/live/alaminn.info/fullchain.pem`. Expiry on server: `certbot certificates` (confirm >30 days remaining before release). Fetches over HTTPS succeed, so a valid cert is being served, but issuer/expiry are **NOT VERIFIED** here. |
| Database connectivity (prod) | **BLOCKED** | Live pages render real data (464 courses), so production DB reads work, but provider/connectivity were not directly verified from sandbox. On server: `npm run env:check` (validates, prints no secrets). Do not print `.env.config`. |
| Recent production errors | **BLOCKED** | On server: `pm2 logs alaminn-info --lines 100 --nostream` |

## 3. Backup evidence

| Item | Status | Evidence |
|---|---|---|
| Production DB backup tool | **PASS (reviewed)** | `scripts/release-backup.mjs` (`npm run db:backup`): SQLite via `node:sqlite` online `.backup`, or MariaDB dump; requires explicit `--approved` for production/network DBs; credential-sanitized errors (userinfo masked); independently reopens (SQLite) or restores to a scratch DB (MariaDB, `BACKUP_VERIFY_DATABASE_URL` must be a distinct empty `alaminn_backup_verify_*` DB with a distinct user); hard-links the verified artifact, mode `600`; refuses to overwrite. `deploy/deploy-release.sh` runs it pre-release automatically. |
| Scheduled backup (`deploy/cron/backup.sh`) | **PASS (reviewed)** | Runs `release-backup.mjs`, requires `ALAMINN_BACKUP_APPROVED=1`, Node ≥22.13, private backup dir (mode check), retention only if `BACKUP_RETENTION_COUNT` set. Defaults: app `/home/alamin/alaminn`, backups `$APP_DIR/backups`, status `.last-success.json`. Server-side schedule/active state: **BLOCKED** (§2 pattern — `ls -lt` backups dir + cron status on server). |
| SQLite shell scripts | **PASS (reviewed)** | `deploy/backup-sqlite.sh` uses sqlite3 `.backup` (never file copy); `deploy/restore-sqlite.sh` refuses without `--confirm-destructive`, takes pre-restore backup, integrity-checks, auto-recovers; `deploy/verify-backup.sh` integrity-checks an isolated copy. All pass `bash -n`. Note: these need the `sqlite3` CLI on the server (absent in sandbox); the `.mjs` path does not. `verify-backup.sh`’s hard-coded required-table list (`user session …`) predates this schema — warning only, integrity check is authoritative. |
| Pre-release backup created in this session | **PASS (sandbox drill) / BLOCKED (production)** | A production backup was **not** created (no server access, and this phase forbids altering production state beyond backup preparation). The isolated drill in §4 proves the procedure. `deploy-release.sh` performs the real pre-release backup automatically at deploy time. |
| App config / env recovery | **PASS (procedure)** | `deploy-release.sh` copies `.env.config` from the active release to the new release with mode `600`, never prints it. Candidate adds no new env vars (§1). |
| Uploads / user files | **BLOCKED** | `release-backup.mjs` scope is the database only. Confirm server-side uploads/user-file backup (e.g. `public/uploads`, `storage/`) on the host before release. Not exercised here. |
| Backup timestamp/location (prod) | **BLOCKED** | On server: `ls -lt storage/backups/ deploy/backups/ ~/alaminn.info/backups 2>/dev/null \| head` (check both layouts in §9) and confirm the latest verified artifact is recent. |
| Disk space (prod) | **BLOCKED** | Sandbox: 17 GB free / 21 GB (sandbox only, not production evidence). On server: `df -h ~/alaminn.info` — confirm headroom for a new release dir + `npm ci` + backup. |

## 4. Restore verification — PASS (isolated SQLite drill, 2026-12-26)

Executed in this preflight (not carried over from the previous report):

1. Disposable SQLite DB created from checked-in migrations
   (`node tests/fixtures/init-sqlite.mjs`), one fixture `HigherStudyCountry`
   row inserted (sandbox-only data).
2. `DATABASE_URL=file:<disposable> node scripts/release-backup.mjs /tmp/preflight-backups/pre-release-20261226`
   → exit 0, “SQLite backup creation and integrity verification succeeded.”
3. Artifact: `pre-release-20261226.sqlite`, **3,825,664 bytes**, mode
   `600`, sha256 `927a244b305e96bb14d39c2d110aa4b9f9ea867489dbf274adb69fcf36a6cbba`.
4. Independent reopen (`node:sqlite`, read-only): `PRAGMA integrity_check`
   = `ok` on **both** source and backup; **203 tables** in both; identical
   per-table row counts (zero diffs); fixture country row intact.

**Status: PASS** for the SQLite restore procedure in an isolated
environment. This was the sandbox SQLite path, **not** a production
(MariaDB) backup.

| MariaDB backup/restore path | **NOT VERIFIED** | No MariaDB in sandbox; code reviewed (§3). Owner: run `npm run db:backup -- <prefix> --approved` on the server pre-release and confirm exit 0 with the scratch-restore verification. |

## 5. Rollback verification — PASS (procedure) / server state NOT VERIFIED

- `deploy/rollback.sh` (reviewed line-by-line, `bash -n` PASS): resolves
  the active release via `readlink -f current`, flips the symlink to the
  most recent non-current release (never deletes current), `pm2 reload`,
  then polls `127.0.0.1:3056/api/health` up to 15×. Refuses to run without
  a previous release.
- `deploy/deploy-release.sh` auto-rollbacks identically if its health
  check fails, and `deploy/healthcheck.sh` supports the same path.
- Previous app configuration preserved: `.env.config` carried forward
  mode-600 (§3), never printed.
- **Database compatibility: PASS.** Candidate contains **zero schema
  changes and zero migrations** (§1, §6) — the existing production DB works
  unchanged under both old and candidate code, so rollback is a symlink
  flip + PM2 reload with **no DB rollback step required** for this release.
- Server-side prerequisites **NOT VERIFIED / BLOCKED** from sandbox
  (owner confirms at release): `releases/` contains ≥1 previous release;
  `APP_DIR` paths in scripts match the real layout (defaults differ:
  `deploy-release.sh`/`rollback.sh` use `$HOME/alaminn.info`, cron backup
  defaults to `/home/alamin/alaminn`, root PM2 config references the
  release `current` dir — confirm the real layout before running anything).

Rollback was **not** executed (forbidden in this phase).

## 6. Database migration assessment — PASS for candidate (none required); drift gate rebuilt + 1 genuine drift fixed (follow-up)

- Candidate diff touches **no** Prisma schema, **no** migrations
  (`prisma/migrations/{sqlite,mysql}/…20261212213000_admin_mfa_totp` was the
  newest on both providers, unchanged by the candidate), **no** seed data.
  (The follow-up branch adds one SQLite migration — see below.)
- Production (MariaDB or SQLite, per its `.env.config`) needs **no
  migration step** for the candidate itself (`626011f`). The follow-up CI
  branch adds exactly one corrective **SQLite-only** migration
  (`20261226120000_fix_ai_chat_archived_boolean_type`, §6 below);
  `db:migrate:release` applies it automatically on SQLite and no-ops on
  MySQL. No backfill in either case.
- No backfill required. Optional future admin curation of
  `HigherStudyCountry.imageUrl` improves PDF imagery but is not a release
  gate (UI/PDF fall back gracefully — §7 PDF checks).
- All 21 fields read by the guidelines route exist on
  `HigherStudyCountry` in `prisma/schema.prisma` (script-checked:
  slug, name, region, overview, educationSystem, studyLevels,
  popularSubjects, tuitionFeeRange, livingCostRange, majorStudentCities,
  admissionRequirements, englishRequirements, availableIntakes,
  applicationDeadlines, scholarshipsAvailable, researchOpportunities,
  requiredDocuments, studentVisaOverview, officialSources,
  officialSourceUrl, lastVerifiedAt, + imageUrl). **PASS**.
- `npm run db:schema:check` (both providers validate + schema-parity &
  MySQL-compatibility tests): **PASS** (14/14).
- CI job “MariaDB migrations · drift · runtime smoke” on PR #191 head
  `766410d`: **FAIL** at step “SQLite schema ↔ migration drift gate”
  (`prisma migrate diff` exit 1). Because the candidate changes zero
  schema/migration files, this drift is **pre-existing on the base**, not
  candidate-introduced. Local reproduction of the *exact* tool:
  **NOT VERIFIED** — `prisma migrate diff` in the sandbox fails
  downloading the Prisma schema-engine binary (`binaries.prisma.sh` is
  outside the sandbox egress allowlist).
- **Follow-up resolution (2026-12-26, this branch):** deep-dive with a
  `node:sqlite` replay of all SQLite migrations found **zero**
  table/column drift (203/203 tables) and exactly **one** genuine
  structural mismatch: `AiChatConversation.archived` is `INTEGER` in the
  SQLite migration but `BOOLEAN` in `prisma/schema.prisma` (MySQL agrees
  with the schema). Everything else the old gate flagged is
  **default-only** noise: this codebase treats `@default` as a
  Prisma-client-side default — hand-written migrations intentionally omit
  most DB defaults, the two provider schemas themselves differ in
  defaults (79 vs 39 `@default("")`), and `schema-parity.test.ts` ignores
  defaults by design. `prisma migrate diff --exit-code` cannot express
  that convention, so it was permanently red.
- Fix shipped on this branch: new structural checker
  `scripts/check-schema-drift.mjs` (replays migrations, compares tables,
  columns, types, nullability, indexes, FKs; defaults deliberately
  ignored — rationale in the script header) wired into `ci.yml` for both
  providers, replacing the old diff steps; plus corrective SQLite
  migration `20261226120000_fix_ai_chat_archived_boolean_type`
  (table-rebuild pattern from `20261102000000_integrated_feature_kits`,
  data-preserving — verified: row + values survive, `foreign_key_check`
  0 violations, `integrity_check` ok). **SQLite gate: PASS locally**
  (203 tables, exit 0). **MariaDB gate: NOT VERIFIED locally** (no
  MariaDB in sandbox) — CI on this PR is authoritative. No MySQL
  migration needed (already `BOOLEAN`). Production impact on SQLite:
  `db:migrate:release` applies the rebuild; values 0/1 are valid BOOLEAN
  storage, and pre-fix code also tolerates the column, so rollback needs
  no DB step either way.

## 7. Build and test results (independently re-run 2026-12-26)

Local sandbox = candidate tree `626011f` (= `d5e84d6` code) **plus the
follow-up diff on this branch** (tests, `scripts/check-schema-drift.mjs`,
one SQLite migration, workflow TOML/YML, plus three small `src/` fixes
found via CI: disposable-instance readiness gate in
`src/app/api/health/ready`, `force-dynamic` on the eight higher-study
detail pages — §7 Playwright row), Node `v22.22.3` (matches `.nvmrc`),
`npm ci` from lockfile (1274 packages). All rows below were re-run on
that final tree 2026-12-26.

| Check | Local result | CI on PR #192 (final head) |
|---|---|---|
| TypeScript (`npm run typecheck`) | **PASS** exit 0 | **PASS** (Typecheck · lint · schema parity · unit tests job, run `51961688703`) |
| ESLint (`npx eslint .`) | **PASS** 0 errors, 61 warnings (pre-existing; candidate introduces 0) | **PASS** (same job) |
| Unit tests (`npm run test:unit`) | **PASS 1755/1755, 173 files** (incl. fixed CSRF tests + new drift-checker tests) | **PASS** (same job). PR #191's 2 env-dependent CSRF failures are gone: tests stub `NEXT_PUBLIC_SITE_URL`. |
| Schema parity (`db:schema:check` + parity tests in unit scope) | **PASS** | **PASS** (same job) |
| Schema drift gate (structural, `scripts/check-schema-drift.mjs`) | **PASS SQLite** (203 tables, exit 0) / **NOT VERIFIED MariaDB** locally (no MariaDB in sandbox) | **PASS** — MariaDB job green on this PR (`schema.mysql.prisma` storage classes + indexes aligned, §6) |
| Production build (`npm run build`, standalone) | **PASS** exit 0 (needs `NODE_OPTIONS=--max-old-space-size=3072` in sandbox; production uses `.env.config`) | **PASS** (Production build & standalone smoke) |
| Offline integration & security suite | **PASS** locally 32 files / 169 tests (`test:integration:offline`) | **PASS** |
| Disposable API & security suite | **PASS** locally (`npm run test:disposable` exit 0) | **PASS** |
| Production dependency audit | (CI-only scope) | **PASS** |
| Playwright E2E | **NOT VERIFIED** locally (no browsers in sandbox; CDN/apt blocked — dead end, not retried) | **PASS 6m50s** on PR #192 (run `51961688703`, job `160657500303`). Getting there required: rewritten operating-model spec; gallery spec aligned to the six shipped photos; section-images spec aligned to sections that actually carry images; project-route 404-body comparison normalized for per-response CSP nonces; disposable-instance readiness gate fixed for production mode; `SUPER_ADMIN_MFA_ENFORCEMENT=warn` scoped to the disposable harness only; streaming annotation reporter + 20 min watchdog in `run-e2e.mjs`; and **`force-dynamic` on the eight higher-study detail pages** — without it they answered 500 in any build made without DB access (root layout `headers()` during on-demand generation), while sitemap-listed URLs must answer 200. |
| Gitleaks full-history (CI, supply-chain) | Triaged locally by pattern scan: **no real credential found** (fixtures, `<REPLACE_WITH_…>` placeholders, runtime generation, env expansions, archived-docs examples, public bot tokens). `.gitleaks.toml` narrow allowlists + rationale. | **PASS** (pinned v8.30.1 binary workflow step) |
| Dependency review (CI, supply-chain) | — | **PASS** (step is `continue-on-error`: the dependency-graph compare endpoint 403s on this private repo without GHAS — confirmed on PR #191. `npm audit` job remains the authoritative vulnerability gate. Remove `continue-on-error` if GHAS/dependency-graph is ever enabled.) |

Note: bare `npm test` (all vitest files incl. `tests/api`/live) is **not**
a CI scope — those files need CI-provisioned env and fail file-level in a
bare sandbox shell. The CI scopes above (`test:unit`,
`test:integration:offline`, `test:disposable`, build+smoke) are the
authoritative local equivalents and all pass.

Candidate runtime smoke (standalone build on `127.0.0.1:18089`, disposable
DB; server stopped afterwards; sandbox only; re-run PASS on final tree —
all listed pages 200, health ok, PDF 200, traversal 404, audit-logs 307):

| Area | Result | Evidence |
|---|---|---|
| Public pages | **PASS** | 200 for `/`, `/about`, `/projects`, `/higher-study`, `/higher-study/course-finder`, `/english-learning`, `/contact`, `/alamin-ai`, `/login`, `/legal/privacy`, `/sitemap.xml`, `/robots.txt`, `/api/health` on the candidate build |
| API health (candidate) | **PASS** | 200 `“Alaminn.info is operational.”` |
| Course Finder (public) | **PASS** | Signed-out 200 with Quick Finder (country/study-level/etc. fields rendered) |
| Advanced Finder authentication | **PASS both directions** | Signed-out → lock panel “Advanced Finder is for signed-in students” + `/login?next=%2Fhigher-study%2Fcourse-finder`. Signed-in (sandbox VIEWER fixture account, created for this test and deleted afterwards) → lock panel absent, “Advanced Finder — signed in as …” + advanced filters rendered. Gate is server-side (`getSessionUser()` in the page component; `mapUserRoleToStaffRole(VIEWER)` valid). NOT VERIFIED with a *real* MFA-enrolled production account (post-release check, §11). |
| Country selection | **PASS** | Country options render (30 destinations); `?country=uk` PDF path below. Full interactive selection is browser-level — **NOT VERIFIED** without a browser. |
| Guidelines PDF | **PASS** | `GET /api/v1/higher-study/guidelines?country=uk` (DB row with local `/sections/hero.jpg` fixture) → 200, `%PDF-1.7`, 108 KB, `attachment; filename="alaminn-guidelines-uk.pdf"`. Unknown slug → 404 JSON. Traversal slug (`../../etc/passwd`) → 404. Known slug with no DB row (`sweden`) → 200 honest-fallback PDF (4.8 KB, no fabricated figures — also 6 unit tests in `higher-study-guidelines.test.ts`). Final-tree re-smoke (migrations-only DB, no country row): `country=uk` → 200 `application/pdf` fallback (4.8 KB) as expected without seed data. |
| Country image security | **PASS** | PDF embeds only same-origin `public/` jpg/png (leading `/` required, `?#` stripped, extension allowlist, resolved-path prefix guard, 5 MB cap). Runtime proof: `canada` row with external `https://…evil.jpg` `imageUrl` → 200 fallback PDF (4.9 KB), no server fetch (zero `fetch()` in the new server files). Course-finder images use Next `<Image>` with repo `remotePatterns`; candidate adds no server-side fetches. |
| Saved-item synchronization | **PASS** | Anonymous: POST 200 → GET 200 (session-scoped, `authenticated:false`) → DELETE 200 → GET empty; no-caller GET/POST → 400 `caller_required`. Account (cookie + `Origin`): POST 200 bound to fixture `userId` → GET 200 `authenticated:true`. Cookie POST **without** `Origin` → 403 `csrf_rejected` (correct browser-normal CSRF posture). |
| Fixed internal links | **PASS** (candidate routes) | Diff fixes `/privacy` → `/legal/privacy` (target route exists, candidate 200) and `/admin/audit` → `/admin/audit-logs` (candidate: 307 → `/admin/login?next=%2Fadmin%2Faudit-logs`, target exists behind admin gate). Zero `href="#"`, zero TODO/FIXME introduced. Full browser crawl **NOT VERIFIED**. |
| Admin login / audit logs (candidate) | **PARTIAL** | `/admin/audit-logs` correctly redirects signed-out to `/admin/login?next=…`. Actual admin sign-in (MFA) **NOT VERIFIED** in sandbox — post-release only (§11). |
| Alamin AI (candidate) | **PARTIAL** | `/alamin-ai` page 200. AI functionality **NOT VERIFIED** (no provider keys in sandbox). |

## 8. Production compatibility — PASS with BLOCKED confirmations

- Runtime: Node pinned `22.22.3` (`.nvmrc`); candidate built/tested on it.
- Dependencies: one addition (`pdf-lib ^1.17.1`, locked). Server `npm ci`
  needs normal registry network at deploy time (standard for this repo).
- Env: zero new required variables; existing production `.env.config`
  carries forward unchanged (mode 600). Note production must already set
  `NEXT_PUBLIC_SITE_URL=https://alaminn.info` for the CSRF test issue in
  §7 to be purely a test bug — the runtime behaviour with that env set is
  the intended “configured public site URL” allowance in `csrf.ts`.
- Auth: no auth-model changes in candidate. Advanced Finder gate reuses
  existing `getSessionUser()`; privileged-role MFA fail-closed behaviour
  is pre-existing and untouched.
- DB: candidate itself zero schema/migration change (§6); follow-up adds
  one data-preserving SQLite type fix (`archived` INTEGER→BOOLEAN; MySQL
  already BOOLEAN). Both directions are runtime-safe (Prisma treats
  0/1 ≡ false/true), so deploy and rollback need no special DB handling.
- Nginx/Cloudflare: candidate needs **no** routing changes — the new
  route is a normal app path under the existing `/` → `127.0.0.1:3056`
  proxy. Repo Nginx config (reviewed): 443 http2, apex/www handling,
  HSTS preload, security headers, gzip, static caching, `/api/health`
  no-store. Live values **BLOCKED** (§2).

## 9. Risk assessment

| Risk | Level | Mitigation / note |
|---|---|---|
| CI gates red (unit-env, drift, Playwright, Gitleaks) | **Low-Medium** | All root-caused and fixed in-repo on this branch (CSRF env stub, structural drift checker + 1 migration, rewritten Playwright spec, triaged Gitleaks allowlist, dependency-review 403 documented + non-blocking). Residual risk is only **CI confirmation** of MariaDB drift / Playwright execution / Gitleaks binary, which cannot run in the sandbox (§12). Merge only on green CI. |
| Deploy by stale short SHA `d5e84d6` | Low | Deploy merged `main` SHA `626011f…` instead (tree-identical code, §1/§10). |
| `APP_DIR` path variance between scripts | Low | Defaults differ (`~/alaminn.info` vs `/home/alamin/alaminn`). Confirm real layout on server before release. |
| Server needs ≥1 previous release for rollback | Low | `releases/` normally accumulates; verify on server pre-release (§5). |
| MariaDB backup path unexercised here | Low | Code-reviewed, self-verifying; owner runs it pre-release via standard flow (§3/§4). |
| `npm ci` on server (new dep `pdf-lib`) | Low | Lockfile committed; confirm registry access on server. |
| Sandbox data ≠ production data | Info | Sandbox DB was migrations-only + fixtures. Production DB has real data (464 courses visible live). Candidate code paths were exercised against fixtures, not prod content. |
| No browser-level QA | Medium-low | Playwright/responsive/Lighthouse **NOT VERIFIED** locally (no browsers; spec now aligned to shipped markup). CI Playwright on the follow-up PR is authoritative; post-release smoke (§11) must include browser checks. |
| `gzip`/PDF size variance | Info | UK PDF embeds the DB `imageUrl` if it is a local jpg/png ≤5 MB; real prod imageUrls may be SVG/external → graceful fallback (no photo). Not a blocker. |

## 10. Deployment instructions (DO NOT EXECUTE without owner approval)

Preferred path per repo docs is Category A
(`scripts/verify-production.sh` + `docs/PRODUCTION-DEPLOYMENT-GUIDE.md`);
the guarded Category D helper below is acceptable and equivalent for the
safety gates. Deploy the **merged main SHA**:

```bash
# On the operator workstation (after written approval), either:
./deploy/deploy-release.sh 626011fa6b79f9a99524719e3a50bc7dc15a5f44
# which on the server: npm ci → copy .env.config (600) → env:check →
# db:generate → db:schema:check → build (3072 MB heap) →
# db:backup (pre-release, verified) → db:migrate:release (SQLite: applies
# the archived-BOOLEAN rebuild; MySQL: no-op) → symlink switch → pm2 reload
# → /api/health poll →
# auto-rollback on failure.
```

Pre-release owner confirmations on the server (§2/§3/§5 BLOCKED items):
current prod commit recorded, PM2 healthy, disk headroom, previous
release present, latest backup timestamp sane, cert expiry >30 days,
`APP_DIR` layout confirmed, MariaDB backup run (§4) exit 0.

If the follow-up CI-fix PR has merged by deploy time, deploy **its merge
SHA on `main`** instead (it contains `626011f…` plus the fixes above);
substitute that SHA in the command.

Manual rollback (if ever needed): `./deploy/rollback.sh` — symlink flip +
PM2 reload + health poll; **no DB action needed** (the SQLite BOOLEAN
rebuild is tolerated by the older code, §6).

## 11. Post-deployment smoke tests

Executed pre-release here (sandbox candidate, §7): health, homepage and
all listed public pages, course-finder (both tiers), country options,
guidelines PDF (UK / fallback / unknown / traversal / external-image),
saved-items cycle (anonymous + account), fixed-link targets,
sitemap/robots.

**Must run post-release on production** (owner/operator), in order:

- [ ] `GET /api/health` → 200; `pm2 logs` clean of new errors for 15 min
- [ ] `GET /` — new hero/CTAs visible; old operating-model diagram gone
- [ ] `/about`, `/projects`, `/higher-study`, `/english-learning`, `/contact`, `/alamin-ai` — 200, correct content (Alamin AI: exercise one real prompt)
- [ ] `/higher-study/course-finder` signed-out — Quick Finder open, Advanced Finder lock panel + sign-in link
- [ ] Country selection: pick a real production country → card/photo + last-verified render
- [ ] Guidelines PDF for that country → 200 PDF opens; photo embedded only if a local image is set; `…?country=uk` on prod now 200 (was 404/absent)
- [ ] `/login` with a real account → sign in → Advanced Finder panel visible with identity line
- [ ] Saved courses: save signed-in → reload → persists; sign in on second device/browser → synced; sign-out → anonymous save still works
- [ ] Admin login (real MFA) → dashboard loads; `/admin/audit-logs` reachable (fixed link target, no redirect loop)
- [ ] `/legal/privacy` 200 (fixed link target); `/sitemap.xml`, `/robots.txt` 200
- [ ] Responsive/browser spot-check 360 / 390 / 768 / 1280 / 1440 / 1920 (browser-only; also closes the Playwright NOT VERIFIED gap)

## 12. Remaining blockers

1. **Owner approval** — explicit written go-ahead required. This document
   is the stop point; nothing has been deployed.
2. **Server-side confirmations (§2/§3/§5 BLOCKED):** prod commit, PM2 app
   state, Node version, live listener on 3056, live Nginx, cert expiry,
   DB connectivity (`env:check`), recent PM2 errors, prod backup
   timestamp/location, uploads backup, disk headroom, previous-release
   presence, `APP_DIR` layout, MariaDB pre-release backup run.
3. **CI confirmation on the follow-up PR — DONE, ALL GREEN.** PR #192 at
   head `94bfc12` (+ this docs amend): all nine checks PASS — typecheck ·
   lint · schema parity · unit, production build & standalone smoke,
   offline integration, disposable suite, MariaDB migrations · drift ·
   runtime smoke, Playwright E2E (6m50s), dependency audit, Gitleaks,
   dependency review (non-blocking step, §7). The PR is mergeable.
   Getting Playwright green also fixed real app bugs (higher-study
   detail 500s, §7) — all included in the PR diff, nothing deployed.
4. **NOT VERIFIED:** browser QA suite (responsive/Lighthouse); signed-in
   rendering with a real MFA-enrolled production account; MariaDB backup
   execution; prod guidelines-endpoint status code pre-release; Alamin AI
   live functionality; live Nginx/cert/listener values.
5. **Known issue (pre-existing, not a release blocker):** unknown
   higher-study detail slugs (e.g. `/higher-study/research/<bogus>`)
   answer HTTP 200 with streamed not-found content instead of a real
   404 (only `/projects/<slug>` gets the proxy's hard 404). Observed
   locally during verification; sitemap-listed URLs are unaffected.
   Fix belongs in a follow-up (extend the proxy gate or segment-level
   `not-found` handling), not in this release.

---

**Preflight verdict: candidate + follow-up local verification PASS
(typecheck, lint, unit 1755/1755, offline integration, disposable suite,
SQLite structural drift, production build, standalone smoke) and PR
#192 CI ALL GREEN (9/9 checks incl. MariaDB drift + Playwright E2E);
production deployment BLOCKED pending owner approval and server
confirmations (§12.1–12.2).**

**STOP — awaiting explicit written production deployment approval from
the project owner. No deploy, PM2 restart, migration, or
Nginx/Cloudflare change was performed in this phase.**
