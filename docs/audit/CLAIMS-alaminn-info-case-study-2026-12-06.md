# Claim audit — Alaminn.info case-study draft

| | |
| --- | --- |
| **Draft** | `docs/case-studies/alaminn-info.json` |
| **Audited** | 2026-12-06 |
| **Method** | Every statement in the draft was traced to the repository and, where it is a number, recounted. Local test runs were used only for the test totals. |
| **Result** | The draft was corrected and re-applied to the local review database. It remains a draft: the owner approves the wording before anything is published. |
| **Status of every claim** | `awaiting_owner_approval` — evidence exists, wording not yet approved. |

No production system was checked. Nothing here is evidence about the live
site.

---

## 1. Corrections made

| # | Was | Now | Why |
| --- | --- | --- | --- |
| 1 | "meetings" among the private business records | "meeting requests" | The model is `MeetingRequest`; there is no `Meeting` model. |
| 2 | "SQLite for local work and MySQL for production" | "SQLite for local work and a mirrored MySQL schema … The repository does not record which engine a deployment runs." | `prisma/migrations/README.md` states that the committed schemas are not evidence of the active provider. |
| 3 | "every change is an additive migration for each engine" | "Migrations are additive except for one earlier SQLite migration that rebuilt a table, and the two engines carry different migration lists." | `20261102000000_integrated_feature_kits` drops and renames `SocialCampaign` in SQLite. SQLite has 26 migration directories, MySQL 23, with different names. |
| 4 | "Every admin API route checks a permission …" | "Every handler in the admin API folders (220 route files, 397 handlers) checks a permission …" | The count and the scope are now what was checked (section 3). |
| 5 | "the admin console … never ships private data to a public page" | "its data is read through authenticated routes, not by public pages" | The absolute wording was replaced by what the code shows. |
| 6 | Public site list included "resources" | The list ends with "the higher-study and English-learning tools with their resource libraries" | There is no `/resources` page. Resource libraries exist under `/higher-study/resources` and `/english-learning/resources`. |
| 7 | "87 pages in 15 workspaces" | "83 pages in the navigation of 15 workspaces … plus four pages outside the navigation: sign-in, forgotten password, password reset and the UCI console" | There are 87 page templates under `src/app/admin`; 83 are in the workspace navigation. |
| 8 | "structured data on the public pages" | "structured data on 38 of the 95 page templates outside the admin console" | Counted with the same scan as `tests/unit/aeo-ecosystem.test.ts`. |
| 9 | "upload rules (10 MB, image types only, no SVG)" | "upload rules (10 MB; images, PDF, TXT, DOCX and XLSX; no SVG)" | `ALLOWED_UPLOAD_MIME` in the uploads route also allows PDF, TXT, DOCX and XLSX. |
| 10 | "every admin page has its own assistant" | "each console page has its own assistant (84 in all)" | 84 agents on 84 routes: the 83 navigation pages and `/admin/uci`. |
| 11 | "workflow prompts draft a LinkedIn post, an article, a newsletter, a case study or a research proposal" | "14 workflow prompts draft a LinkedIn post, a newsletter, a case study, a statement of purpose and other short pieces" | `src/lib/agent/workflows.ts` lists 14 workflows; none is an article or a research-proposal workflow. |
| 12 | "a missing or private record answers 200 with the not-found page … This is still open." | "a missing article, case study, journal story or English-learning course answers 200 with the not-found page and a noindex tag. Project pages were corrected in December 2026 and now answer a real 404; the other record pages are still open." | Measured on the local build (section 4). |
| 13 | "The site is live at alaminn.info" | "The site is built to run at alaminn.info" | The repository cannot show that the live site is up. The owner may restore the statement. |
| 14 | "1,477 unit tests, 136 browser checks and a 122-check privacy harness all pass" | "1,488 unit tests pass, 149 browser checks pass (5 more were skipped), and a 122-check privacy harness passes" | Recounted on 2026-12-06 (section 5). |

The draft's note now records the audit date and says that the figures are a
snapshot.

---

## 2. Claims that were checked and kept

| Claim | Source |
| --- | --- |
| Public pages are React Server Components in the Next.js App Router; some are rendered on request, some cached | `src/app/**/page.tsx`; the build prerenders 375 pages, and the project and journal pages are dynamic |
| Data is stored through Prisma | `package.json`, `prisma/schema.prisma` |
| Both schemas declare the same models and fields | `tests/unit/mysql-schema-compatibility.test.ts`, `tests/unit/schema-parity.test.ts` |
| Sessions are a signed JWT in an httpOnly cookie | `src/lib/auth/jwt.ts` |
| An unsafe request with the session cookie must show same-origin evidence | `src/lib/security/csrf.ts` |
| Pictures live in a public folder and a private folder served only to an authenticated admin; a picture moves with the record; publishing a picture another private record uses is refused | `src/lib/upload-storage.ts`, `src/lib/journal/media.ts` |
| Technology list | `package.json` |
| 15 workspaces | `src/components/admin/workspaces.ts` |
| Inquiries, contacts, opportunities, meeting requests and tasks exist as records behind authenticated APIs | `prisma/schema.prisma`; the admin API routes for them |
| CMS pages, Journal, case studies and a media library with public and private storage | models `CmsEntry`, `Article`, `CaseStudy`, `MediaAsset` |
| Public, unlisted and private visibility on articles, case studies, CMS entries, family stories and media | `VISIBILITIES` in `src/lib/journal/visibility.ts` and the models |
| An assistant, a registry of agents, knowledge retrieval and a workflow executor | `src/lib/ai/dashboard-agents.ts`, `knowledge-retrieval.ts`, `workflow-executor.ts` |
| Sitemap, RSS feed, `llms.txt` and `llms-full.txt` | `src/app/sitemap.ts`, `src/app/feed.xml`, `src/app/llms.txt`, `src/app/llms-full.txt` |
| Role-based permissions, audit logs, a 10 MB upload limit, no SVG | `src/lib/rbac.ts`, `AuditLog`, the uploads route |
| An assistant can read counts and search records of the page it is on | `src/app/api/v1/admin/ai-agent/tools/route.ts` |
| A draft that needs approval waits in the approval queue | `src/lib/ai/workflow-executor.ts` (`awaiting-approval`) |
| A request falls back through free providers and then a local engine | `src/lib/ai/free-router.ts` |
| The privacy harness creates records at each visibility level, checks them and deletes what it created | the harness used for the Journal privacy checks |

---

## 3. Guard coverage — how it was checked

- **Scope:** every `route.ts` under `src/app/api` whose path contains
  `/admin/` — `/api/v1/admin`, `/api/v1/higher-study/admin`,
  `/api/v1/english-learning/admin`, `/api/v1/meetings/admin`,
  `/api/v1/whatsapp/admin` and `/api/uci/admin`.
- **Count:** 220 route files, 397 exported handlers.
- **Method:** each handler's body was scanned for a permission call. The
  four handlers without one in their own body were read: three call a helper
  in the same file that calls `requirePermission`, and one delegates to the
  guarded `PUT`.
- **Helpers:** `kitAction` and `kitRead` (`src/lib/kits/api.ts`) and the
  `make*Handler` factories (`src/lib/higher-study/admin-factory.ts`,
  `src/lib/english-learning/admin-factory.ts`) call `requirePermission`
  themselves.
- **Not covered by the sentence:** the staff and UCI routes outside the admin
  folders (`/api/staff`, `/api/settings`, `/api/uci/*`). They check a
  permission with `can(role, …)`; they are not part of the count.

This is a static reading of the code. It is not a penetration test.

---

## 4. Not-found answers — measured on the local build

| Address | Status |
| --- | --- |
| `/projects/<missing>` | 404 |
| `/articles/<missing>` | 200, not-found page, `noindex` |
| `/case-studies/<missing>` | 200, not-found page, `noindex` |
| `/journal/<missing>` | 200, not-found page, `noindex` |
| `/english-learning/courses/<missing>` | 200, not-found page, `noindex` |

The cause is the root loading boundary, which streams the page shell before
the page finds that the record is missing. Project pages are answered by a
narrow gate in `src/proxy.ts`.

---

## 5. Test totals — local runs on 2026-12-06

| Check | Result |
| --- | --- |
| Unit tests (`npm run test:unit`) | 146 files, 1,488 tests passed |
| Browser tests (Playwright, 1440 and 390) | 149 passed, 5 skipped |
| Journal privacy harness | 122 of 122 checks passed |

Four of the five skipped browser tests are command-center tests that belong
to the other screen size; the fifth is a layout check that needs a wide
screen. These are results from a local build; they say nothing about
production.

---

## 6. Still to verify before publication

- Whether the site is live at `alaminn.info` — the owner confirms.
- Whether the test totals have changed since 2026-12-06.
- Whether any figure has an expiry: counts of pages, workspaces, agents and
  templates change as the site grows.
