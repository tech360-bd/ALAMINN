# Phase 11 — Production Release Preflight (READ-ONLY)

_Prepared 2026-12-25 from the sandbox. **No production state was changed:**
no deploy, no PM2 restart, no migrations, no Nginx/Cloudflare edits.
Items marked BLOCKED require access to `alo-server-lap` / production and
list the exact owner commands to close them. **Awaiting explicit written
owner approval before any release action.**_

## 1. Candidate commit — PASS

| Item | Evidence |
|---|---|
| Repository / remote | `origin = https://github.com/tech360-bd/ALAMINN.git` |
| Branch | `arena/f0068a6b-alaminn` |
| HEAD (full SHA) | `d5e84d627a616a9bfa156de7db5bd16a402017c1` |
| Remote ref | `git ls-remote origin arena/f0068a6b-alaminn` = same SHA (pushed) |
| Base | `1ae126f004de6540e015223fa3ba71fe4d007681` (main) |
| Commits in release | `133cb0e` redesign + Course Finder/Guidelines → `7a8aa20` saved-sync + status doc → `d5e84d6` doc fix |
| Working tree | clean (`git status --short` empty); no uncommitted work |
| Diff size | 50 files, +2105 / −1485 vs base |
| Schema changes | **none** — `git diff base..HEAD -- prisma/` is empty |
| Dependency changes | `package.json`: only `+ pdf-lib ^1.17.1` (lockfile updated) |
| New API routes | exactly 1: `GET /api/v1/higher-study/guidelines` |
| New env requirements | **none** (only pre-existing optional `HIGHER_STUDY_REFERRAL_SECRET` referenced) |

## 2. Current production baseline

| Item | Status | Evidence / owner command |
|---|---|---|
| Live site HTTP | PASS | `https://alaminn.info/` fetched 2026-12-25: serving the **previous** design (old headline/CTAs, portrait + operating-model diagram). Candidate is **not** deployed; baseline intact. |
| Current production commit | **BLOCKED** | Not derivable from sandbox. On server: `cd ~/alaminn.info && readlink -f current && git -C "$(readlink -f current)" rev-parse HEAD` |
| PM2 app identity/status | **BLOCKED** | Expected `alaminn-info` on `127.0.0.1:3056` (repo PM2 config). On server: `pm2 list && pm2 describe alaminn-info` |
| Node.js version (prod) | **BLOCKED** | Pinned by `.nvmrc` = 22.22.3 (sandbox matches). On server: `node -v` inside the app dir |
| Production port | PASS (config) | Nginx repo config proxies `127.0.0.1:3056` (line 95); PM2 config defaults 3056. Live listener: **BLOCKED** — `ss -ltnp \| grep 3056` on server |
| Nginx routing (live) | **BLOCKED** | Repo config reviewed: 443 http2, `server_name alaminn.info www.alaminn.info`, `/` → 3056. Live: `nginx -t && nginx -T \| grep -A2 server_name` on server |
| HTTPS certificate | **BLOCKED** | Repo config: Let's Encrypt `/etc/letsencrypt/live/alaminn.info/fullchain.pem`. Expiry on server: `certbot certificates` (or `openssl x509 -enddate`) |
| Database connectivity (prod) | **BLOCKED** | Production provider per `.env.example` comments: MariaDB (`mysql://…`, `DATABASE_PROVIDER` enforced). On server: `npm run env:check` (validates, prints no secrets) |
| App health endpoint | PASS (candidate) | `GET /api/health` → 200 `"Alaminn.info is operational."` on candidate build; same route exists on prod (rollback script exercises it) |
| Recent production errors | **BLOCKED** | On server: `pm2 logs alaminn-info --lines 100 --nostream` |

## 3. Backup verification

| Item | Status | Evidence |
|---|---|---|
| Production database backup tool | PASS (reviewed) | `scripts/release-backup.mjs` (`npm run db:backup`): SQLite via `node:sqlite` `.backup` or MariaDB dump; requires explicit `--approved` for production/network DBs; credential-sanitized errors; **independently reopens/restores to verify**; output mode 600. `deploy/release` flow runs it automatically pre-release (`deploy-release.sh`). |
| SQLite shell scripts | PASS (reviewed) | `deploy/backup-sqlite.sh` uses sqlite3 `.backup` (never file copy); `restore-sqlite.sh` refuses without `--confirm-destructive`, takes pre-restore backup, integrity-checks both sides, auto-recovers; `verify-backup.sh` integrity-checks an isolated copy. Note: shell path needs the `sqlite3` CLI on server; the `.mjs` path does not. `verify-backup.sh`'s hard-coded required-table list (`user session …`) predates this schema — warning only, integrity check is authoritative. |
| Restore drill (isolated) | **PASS** | Sandbox copy of `db/custom.db` → `release-backup.mjs` produced `pre-release.sqlite` (3,842,048 B, sha256 `ca982632…`, mode 600) → restored to a fresh path: `integrity_check = ok` both sides, **203 tables, identical per-table row counts**, seeded country row intact. Procedure verified; this was the sandbox SQLite path, **not** a production backup. |
| MariaDB backup path | NOT VERIFIED | No MariaDB in sandbox. Code reviewed (dump + `BACKUP_VERIFY_DATABASE_URL` restore-verify). Owner: run `npm run db:backup -- <prefix> --approved` on server pre-release and confirm exit 0. |
| App config / env recovery | PASS (procedure) | `deploy-release.sh` copies `.env.config` release→release with mode 600, never prints it. Candidate adds **no** new env vars (§1). |
| Uploads / user files | **BLOCKED** | `release-backup.mjs` scope is the database. Server-side uploads backup must be confirmed on the host (e.g. `public/uploads`, storage dirs) — not exercised here. |
| Backup timestamp/location (prod) | **BLOCKED** | On server: `ls -lt storage/backups/ deploy/backups/ 2>/dev/null \| head` |
| Disk space (prod) | **BLOCKED** | Sandbox: 17 GB free / 21 GB. On server: `df -h ~/alaminn.info` — confirm headroom for a new release dir + `npm ci` + backup. |

**Pre-release backup creation on production: BLOCKED in this session**
(no server access; sandbox drill only). `deploy-release.sh` performs it
automatically before migrations/switch — see §10.

## 4. Rollback readiness — PASS (procedure) / server state NOT VERIFIED

- `deploy/rollback.sh`: resolves active release via `readlink -f current`,
  flips symlink to most recent non-current release (never deletes current),
  `pm2 reload`, then polls `127.0.0.1:3056/api/health` up to 15×.
  Refuses to run without a previous release. Reviewed line-by-line.
- `deploy-release.sh` auto-rollbacks identically if its health check fails.
- Previous app config preserved: `.env.config` carried forward mode-600 (§3).
- **Database compatibility: PASS.** Candidate contains **zero schema
  changes and zero migrations** (§1, §6) — the existing production DB works
  unchanged under both old and candidate code, so rollback is a symlink
  flip + PM2 reload with **no DB rollback step required**.
- Server-side prerequisites NOT VERIFIED from sandbox (owner confirms at
  release): `releases/` contains ≥1 previous release; `APP_DIR` paths in
  scripts (`~/alaminn.info` defaults; PM2 repo config references
  `/home/alamin/alaminn/current`) match the real layout.

## 5. Candidate verification (independently re-run 2026-12-25)

| Check | Result | Evidence |
|---|---|---|
| TypeScript | PASS | `npm run typecheck` exit 0 |
| ESLint (full repo) | PASS | 0 errors, 61 pre-existing warnings (candidate changes introduce 0; touched files lint-clean apart from pre-existing warnings on untouched lines) |
| Unit tests (full) | PASS | **1746/1746** (172 files) |
| Production build | PASS | `npm run build` exit 0, 193 static pages, standalone output |
| DB schema compatibility | PASS | Zero prisma diff; guidelines route reads 21 fields — all exist on `HigherStudyCountry` (script-checked); typecheck against generated client also green |
| Migration review | PASS | No migrations added/changed in candidate; release `db:migrate:release` will be a no-op for this candidate |
| New API endpoint | PASS | `GET /api/v1/higher-study/guidelines`: UK → 200, 296,596 B `%PDF-1.7`, `attachment; filename="alaminn-guidelines-uk.pdf"`; unknown slug → 404 JSON; no-DB-row country (sweden) → 200 honest-fallback PDF (4,829 B) |
| Course Finder (public) | PASS | Signed-out HTTP 200: dark Quick Finder (Courses/Universities/Subject/Study Level/Country/Intake/Search) + Download-the-Guidelines present |
| Advanced Finder auth | PASS (both directions) | Signed-out → lock panel + `/login?next=…`. Signed-in (sandbox VIEWER test account, since removed) → lock panel absent, identity line + advanced filters rendered. Gate is server-side (`getSessionUser()` in page). Fail-closed extras verified: OWNER without MFA → 403 `mfa_enrollment_required`; invalid role → 403 `role_invalid` |
| Country image security | PASS | PDF embeds only same-origin `public/` jpg/png (path-prefix traversal guard, 5 MB cap); course-finder `<Image>` allowlist = local paths + repo `remotePatterns` hosts; candidate diff adds **zero** server-side `fetch()` calls. Runtime: UK photo embedded (PDF 296 KB) |
| PDF generation | PASS | See endpoint row; 6 unit tests incl. no-fabricated-figures assertions |
| Saved-item sync | PASS | Anonymous: POST/GET/DELETE cycle 200, no-caller → 400. Account: POST (cookie+Origin) → 200 bound to `userId`; GET → `authenticated:true`; DELETE → 200. Cookie mutations without Origin correctly → 403 `csrf_rejected` (browser-normal CSRF posture) |
| Fixed internal links | PASS | `/legal/privacy` 200; `/admin/audit-logs` → 307 `/admin/login?next=…` (target exists, gated); prior full-app href sweep: 2 broken found & fixed, 0 `href="#"`, 0 TODO/FIXME |

## 6. Database migration assessment — PASS (none required)

Candidate diff touches no Prisma schema, no migrations, no seed data.
Production MariaDB needs **no migration step** for this release
(`db:migrate:release` remains in the standard flow and will no-op).
No data backfill required; optional future admin curation of
`HigherStudyCountry.imageUrl` improves imagery but is not a release gate
(UI/PDF fall back gracefully).

## 7. Build & test results (sandbox, this preflight)

- `npm run typecheck` — **PASS**
- `npx eslint .` — **PASS** (0 errors / 61 warnings pre-existing)
- `npm run test:unit` — **PASS 1746/1746**
- `npm run build` — **PASS** (standalone; needs
  `NODE_OPTIONS=--max-old-space-size=3072` + absolute sqlite `DATABASE_URL` in sandbox only — production uses its `.env.config` MariaDB URL via the standard flow)
- HTTP battery against candidate standalone — **PASS** (§5)
- Restore drill — **PASS** (§3)

## 8. Production compatibility — PASS with BLOCKED confirmations

- Runtime: Node pinned 22.22.3 (`.nvmrc`); candidate built/tested on it.
- Dependencies: one addition (`pdf-lib`) fully locked; server `npm ci`
  needs normal registry network at deploy time (standard for this repo's flow).
- Env: zero new required variables; existing production `.env.config`
  carries forward unchanged.
- Auth: no auth-model changes. (Owner accounts already MFA-enrolled in
  prod are unaffected; the 403 observed was for a fresh sandbox account.)
- Nginx/Cloudflare: candidate needs **no** routing changes — new route is
  a normal app path proxied by the existing `/` → 3056 rule.

## 9. Risk assessment

| Risk | Level | Mitigation / note |
|---|---|---|
| Deploy fetches candidate by SHA from feature branch | Low | `d5e84d6` is a pushed branch tip on origin (fetchable by SHA). Cleaner: merge `arena/f0068a6b-alaminn` → `main` after approval, then deploy main tip. `deploy-release.sh` hard-codes `BRANCH=main` (fetch is by SHA; branch var is informational) — owner picks one path explicitly. |
| `APP_DIR` path variance between scripts | Low | Defaults differ (`~/alaminn.info` vs `/home/alamin/alaminn`). Confirm real layout on server before running (§2 commands). |
| Server needs ≥1 previous release for rollback | Low | `releases/` normally accumulates; verify on server pre-release (§4). |
| MariaDB backup path unexercised here | Low | Code-reviewed; script restore-verifies itself; owner runs it pre-release via the standard flow (§3). |
| `npm ci` on server (new dep) | Low | Lockfile committed; standard registry access assumed — confirm on server. |
| Sandbox ≠ production data | Info | Local DB is an empty-schema dev copy + 1 seeded country. Production DB content (real countries/courses) untouched and unobserved in this session. |
| No browser-level QA | Medium-low | Playwright/responsive/Lighthouse NOT VERIFIED (no browsers offline in sandbox). Post-release smoke (§11) covers it manually. |

**No FAILs found. No check was skipped silently — see BLOCKED/NOT VERIFIED.**

## 10. Deployment instructions (DO NOT EXECUTE without owner approval)

Preferred (Category A per repo docs): `scripts/verify-production.sh` +
`docs/PRODUCTION-DEPLOYMENT-GUIDE.md`. Equivalent guarded path shipped in repo:

```bash
# On the operator workstation (after written approval):
./deploy/deploy-release.sh d5e84d627a616a9bfa156de7db5bd16a402017c1
# …which on the server: npm ci → copy .env.config (600) → env:check →
# db:generate → db:schema:check → build → db:backup (pre-release) →
# db:migrate:release (no-op for this candidate) → symlink switch →
# pm2 reload → /api/health poll → auto-rollback on failure.
```

Pre-release owner confirmations on server (§2/§3/§4 BLOCKED items):
current prod commit recorded, PM2 healthy, disk headroom, previous
release present, latest backup timestamp sane, cert expiry > 30 days.

Manual rollback (if ever needed): `./deploy/rollback.sh` (symlink flip;
no DB action needed for this candidate).

## 11. Post-deployment smoke tests

Executed pre-release here (sandbox): health, homepage, course-finder
(both tiers), country selection, guidelines PDF (3 paths), saved cycle
(both scopes), fixed links, sitemap/robots presence.

**Must run post-release on production** (owner/operator):

- [ ] `GET /` — new hero/CTAs visible; no old diagram/discs
- [ ] `/about`, `/projects`, `/higher-study`, `/english-learning`, `/contact`, `/alamin-ai` — 200, correct content
- [ ] `/higher-study/course-finder` signed-out — Quick Finder + lock panel
- [ ] Select a real country → photo/card + last-verified renders
- [ ] Download Guidelines PDF for that country → opens, photo embedded if set
- [ ] `/login` real account → sign in → Advanced Finder panel visible
- [ ] Save a course signed-in → reload → persists; sign out/in on second device → synced
- [ ] `/admin` login (MFA) → dashboard loads; `/admin/audit-logs` reachable (fixed link target)
- [ ] `/sitemap.xml`, `/robots.txt` 200
- [ ] `GET /api/health` 200; `pm2 logs` clean of new errors for 15 min
- [ ] Responsive spot-check 360 / 390 / 768 / 1280 / 1440 / 1920 (browser-only check)

## 12. Remaining blockers

1. **Owner approval** — explicit written go-ahead required (this doc is the stop point).
2. **Server-side confirmations (§2/§3/§4 BLOCKED):** prod commit, PM2/Node/cert/disk state, previous-release presence, latest backup timestamp, MariaDB backup run.
3. **Deploy-path choice:** merge-to-main then deploy, or deploy SHA `d5e84d6` directly (§9).
4. **NOT VERIFIED:** browser QA suite (Playwright/responsive/Lighthouse); signed-in rendering with a *real* MFA-enrolled account on production (sandbox VIEWER session substituted — same `getSessionUser()` path); MariaDB-specific backup execution.

---

**Preflight verdict: PASS with BLOCKED/NOT VERIFIED items enumerated above.
STOP — awaiting explicit written production deployment approval.**
