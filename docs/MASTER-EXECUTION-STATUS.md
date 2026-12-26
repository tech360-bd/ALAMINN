# Master Execution — Status & Evidence

_Last updated: 2026-12-25 (sandbox session on branch `arena/f0068a6b-alaminn`,
base `1ae126f`). Production (`alaminn.info`, port 3056) has **not** been
deployed to or restarted in this session — release remains behind the
owner-approval gate (Phase 11)._

## Verified this session (local standalone build, HTTP-exercised)

| Area | Evidence |
|---|---|
| Homepage premium redesign | New hero copy/CTAs/trust bar, circular avatars + hero diagram removed, operating model as flat section, slate/blue system. Build + typecheck + lint PASS; `/` HTTP 200. |
| Course Finder — Public Quick Finder | Dark panel on `/higher-study/course-finder`: Courses, Universities, Subject, Study Level, Destination Country, optional Intake, Search. HTTP 200 signed-out. |
| Course Finder — Registered Advanced Finder | Full filter panel renders only with a server-verified session (`getSessionUser()`); signed-out visitors get a lock panel linking to `/login?next=…`. Gate is server-side, not CSS/client hiding. |
| Destination imagery | Selecting a country shows its verified photo (allowlisted hosts / local assets) or an honest flag placeholder, plus overview, student cities, last-verified date. |
| Guidelines PDF | `GET /api/v1/higher-study/guidelines?country=<slug>` renders a branded A4 PDF (pdf-lib) from the `HigherStudyCountry` record: overview, study levels, tuition/living-cost notes, scholarships, English requirements, application checklist, intakes/deadlines, official sources, ALO Education pathway, disclaimer. Unverified fields say so plainly — nothing invented. Cover embeds the destination photo when a same-origin local image is recorded. Unknown slug → clean 404 JSON. |
| Saved items server sync | Client now syncs to `/api/v1/higher-study/saved` (account scope when signed in, anonymous browser session otherwise) with backfill + deletion convergence. Verified over HTTP: POST → GET → DELETE by id → empty; no-caller → 400. Replaces a dead `data-authed` mechanism that never fired. |
| Broken-link sweep | All internal `href="/…"` targets resolved against the route table: fixed `/privacy` → `/legal/privacy` (2 files) and `/admin/audit` → `/admin/audit-logs`. Zero `href="#"`, zero TODO/FIXME in `src/app` + `src/components`. |

Gate results (local): `npm run typecheck` PASS · ESLint on changed files
0 errors · full unit suite **1746/1746 PASS** (172 files, incl. 14 new
guidelines/saved-sync tests) · `npm run build` PASS (193 static pages).

## Audit findings (Phase 0, read-only)

- 193 page routes, 425 API route files exist — including every required
  Higher Study, English Learning, Community, Journal, Media, Ecosystem
  and `/admin/*` surface. Nothing required a competing rebuild.
- CI (`.github/workflows/ci.yml`) already gates typecheck, lint,
  schema parity, env check and unit tests; a supply-chain workflow exists.
- Deploy assets present: PM2 (`127.0.0.1:3056`), Nginx/OpenLiteSpeed
  vhosts, backup/restore/rollback/healthcheck scripts under `deploy/`.
- **Auth model:** all accounts (staff, admins, community members) are
  admin-provisioned; `/api/auth/register` requires a staff administrator
  and `/community/sign-in` states provisioning explicitly. There is no
  public student self-registration anywhere in the platform — the
  Advanced Finder therefore gates on the existing signed-in account
  session, consistent with every other account feature.
- Meta integration surface is substantial and real (setup wizard lib,
  OAuth server, encrypted store, webhook routes, approval-gated
  publishing) — see Blockers for what E2E still needs.

## Blocked — needs owner / production inputs

1. **Production deploy & restart (Phase 11/12):** awaits owner approval
   after preflight (verified backup, migration review, rollback plan).
   Live `alaminn.info` still serves the previous design until released.
2. **Meta end-to-end (Phase 8):** requires live Meta app credentials and
   public HTTPS OAuth/webhook callbacks on the production domain —
   cannot be executed from this sandbox (outbound hosts are restricted
   and no real Meta app values may be handled here).
3. **Public student self-registration:** does not exist by platform
   design. If product wants self-signup for the Advanced Finder, that is
   a deliberate new identity decision (email verification, abuse control,
   role model) — not a silent addition.
4. **Destination photography in production data:** `HigherStudyCountry.imageUrl`
   is mostly null; UI/PDF fall back gracefully (flag
   placeholder / branded cover), but destination cards stay imageless
   until admins curate verified local assets or allowlisted URLs.
5. **Browser-level QA (Playwright e2e, responsive 360→1920, Lighthouse):**
   NOT VERIFIED — no browser binaries available offline in this sandbox.
   SSR HTML + unit/integration evidence only.

## Not verified this session (exist, deeper E2E pending)

Admin Command Center depth, Alamin AI memory/workspace flows, English
Learning journeys, compare flow, AI draft services (SOP/proposal/
supervisor/eligibility), JSON-LD coverage on every template, Core Web
Vitals. Existing routes/APIs for all of these were confirmed present;
no fake status is claimed for them.
