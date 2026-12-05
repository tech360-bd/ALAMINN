# Phase 4 — SEO / GSO / growth: implementation and evidence

Date: 2026-12-05 · Branch: `arena/17805a57-alaminn` · Base: `main` at `dd320dd`
Scope: the Phase 4 items of the master directive (remaining metadata, static-page
share cards, missing page titles, RSS, `llms-full.txt`, social-kit tools, key-free
AI-readiness audit). Nothing was pushed; production was not touched.

## 1. What existed before

From the Phase 0 audit (`docs/AUDIT-2026-12-05.md`, §9):

| Area                           | State before Phase 4                                                                                                                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Canonical, Open Graph, Twitter | Only on `/articles/[slug]`, `/case-studies/[slug]`, `/projects/[slug]` and the Higher Study / English Learning builders. 13 static pages and `/content/[slug]` had a title and description only. |
| Page titles                    | Six pages had none of their own (see §3).                                                                                                                                                        |
| RSS / Atom                     | None.                                                                                                                                                                                            |
| `llms.txt`                     | Present, live from the database. No `llms-full.txt`.                                                                                                                                             |
| Sitemap                        | 695 URLs; listed four routes that only redirect; stamped every hand-written route with the current time; listed destinations without a status filter.                                            |
| Social kit                     | Scheduler and publisher only. No hashtag generator, UTM builder, alt-text check or keyword check.                                                                                                |
| AI-readiness audit             | Existed but reported two invented numbers: `sitemapRouteCount = 167 + …` and `jsonLdPages: 6`. Not run.                                                                                          |
| Citation tracker               | Exists; needs `BRAVE_SEARCH_API_KEY`, which is not configured. Not run.                                                                                                                          |
| ASO                            | Not applicable (no native app or store listing).                                                                                                                                                 |

## 2. What changed

| Commit    | Change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ef67e26` | `withShareCard()` fills canonical, Open Graph and Twitter from a page's own title and description; 13 static pages and `/content/[slug]` use it. `/feed.xml` is advertised from the root layout and the metadata builders. Server layouts give `/higher-study/sop-builder`, `/higher-study/proposal-builder` and `/ecosystem/alo-education/directory` their own title and canonical; `/reports` gets a `noindex` layout. Sitemap: drops the four redirect helpers, adds the two builders, lists only published destinations, no `lastModified` on hand-written routes. |
| `ea5152b` | `src/lib/seo/rss-feed.ts` + `src/app/feed.xml/route.ts`: RSS 2.0 from published articles and published CMS posts, newest first, 50 items, escaped text, permalink guids, `atom:link` self; 503 on database failure.                                                                                                                                                                                                                                                                                                                                                    |
| `7c0a130` | `src/lib/aeo/llms-full.ts` + `src/app/llms-full.txt/route.ts`: the public content in one plain-text file with a 500,000-character budget and an explicit truncation notice; `llms.txt` now links to it.                                                                                                                                                                                                                                                                                                                                                                |
| `b8e6b27` | Key-free tools: `src/lib/social/hashtags.ts`, `src/lib/seo/utm-builder.ts`, `src/lib/seo/alt-text.ts`, `src/lib/seo/keyword-check.ts`; API routes `POST /api/v1/admin/social/hashtags`, `POST /api/v1/admin/seo/utm`, `GET`+`POST /api/v1/admin/seo/alt-text`, `POST /api/v1/admin/seo/keyword-check`; UI in `src/components/admin/kits/growth-tools.tsx`, mounted in the SEO and Social kits.                                                                                                                                                                         |
| `2793f26` | AI-readiness audit: sitemap count taken from the sitemap route, JSON-LD template count corrected to 34 and guarded by a source-scan test, new `llms-full.txt` check.                                                                                                                                                                                                                                                                                                                                                                                                   |
| `e65f9d9` | 5 titles and 26 meta descriptions brought inside the audited limits; second H1 on `/english-learning/eligibility-check` demoted to H2.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `2f5bd03` | End-to-end tests: `tests/e2e/seo-feeds.spec.ts`, `tests/e2e/admin-growth-tools.spec.ts`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `05fb821` | `src/app/sitemap.ts` and `src/lib/aeo/llms-txt.ts` returned to their previous layout: the Phase 4 edits had been re-wrapped by Prettier, which hid them in hundreds of formatting-only lines. Same code, same comments, same string literals.                                                                                                                                                                                                                                                                                                                          |

Database objects: none. No migration, no schema change, no new table or column.

## 3. The "six missing titles" finding, corrected

The Phase 0 audit listed six public pages without their own title. Checking each
route showed the finding was partly a false positive:

| Route                                                               | What it is                                                           | What was done                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- | --------------------------------------------------------------- |
| `/higher-study/courses`, `/universities`, `/research`, `/resources` | Redirect helpers (`redirect()`), no HTML body, so no title can exist | Removed from the sitemap                                        |
| `/reports`                                                          | Staff page behind the sign-in gate (307 to `/login`)                 | `noindex, nofollow` layout; not in the sitemap                  |
| `/ecosystem/alo-education/directory`                                | Public client page                                                   | Server layout with title, description, canonical and share card |

Two further pages were real defects the audit had not named: `/higher-study/sop-builder`
and `/higher-study/proposal-builder` inherited the section title **and** the section
canonical `https://alaminn.info/higher-study`. Both now have their own.

## 4. Verification

Types, lint and unit tests were re-run on the final tree. The production build and the
end-to-end run were made at `2f5bd03`; the only source change after that commit is the
formatting cleanup of two files in §2, which is the same code apart from whitespace
and trailing commas, so neither was repeated.

| Check            | Command               | Result                                                                                        |
| ---------------- | --------------------- | --------------------------------------------------------------------------------------------- |
| Types            | `npm run typecheck`   | exit 0                                                                                        |
| Lint             | `npm run lint`        | exit 0 — 0 errors, 40 warnings (same 40 `react-hooks/set-state-in-effect` warnings as before) |
| Unit tests       | `npm run test:unit`   | exit 0 — 133 files, 1,358 tests (was 130 / 1,299)                                             |
| Production build | `npm run build`       | exit 0 — 376/376 routes                                                                       |
| End-to-end       | `npx playwright test` | exit 0 — 112 passed, 4 skipped, both projects (was 68 / 4)                                    |

New unit tests: `rss-feed` 10, `llms-full` 7, `growth-tools` 33, `seo-metadata` 25
(was 18), `aeo-ecosystem` 13 (was 11).

## 5. Live evidence (sandbox preview, seeded database)

The preview was built with `NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3101` so that
self-referencing features reach the instance under test. Canonical, Open Graph and
JSON-LD URLs are unaffected: they are built from `https://alaminn.info`.

**Feeds and LLM files**

- `GET /feed.xml` → 200, `application/rss+xml; charset=utf-8`, `nosniff`, parsed
  with an XML parser: RSS 2.0, 6 items, self link, `lastBuildDate` present.
- `GET /llms-full.txt` → 200, `text/plain`, 297,828 bytes, 12 sections, no
  `lastVerifiedBy`, no truncation notice (under budget).
- `GET /llms.txt` → links to `/llms-full.txt`.
- Homepage → `<link rel="alternate" type="application/rss+xml" href="https://alaminn.info/feed.xml">`.

**Page metadata** — 16 routes checked with `curl`: each has its own
`<link rel="canonical">`, `og:title`, `og:url` and `twitter:card`
(`summary_large_image`). `/reports` without a session → 307; with an admin
session → 200 and `<meta name="robots" content="noindex, nofollow">`.

**Sitemap** — 693 URLs (695 − 4 redirect helpers + 2 builders), no duplicates,
none of the four helper URLs, `/about` has no `<lastmod>`.

**On-page audit** (run through the new keyword check, read-only). Three sweeps were taken; only the last is still on disk (`/tmp/p4-onpage-final.txt`).

| Sweep                   | Pages | Result                                                                                                                     |
| ----------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------- |
| 1 — before any fix      | 12    | 2 pages failed: `/higher-study` (title 81 characters, description 221) and `/english-learning` (title 74, description 177) |
| 2 — after the first fix | 40    | 10 all pass; 17 description failures (Higher Study subpages, 166–266 characters); 15 JSON-LD warnings                      |
| 3 — final               | 40    | 25 all pass; 0 title, description or H1 failures; 15 JSON-LD warnings                                                      |

To reach the final state `e65f9d9` rewrote 5 titles and 26 meta descriptions and demoted a second H1 on `/english-learning/eligibility-check` to H2. The three sweeps only cover public pages that the check could fetch; the edits were made in the page sources and verified by the final sweep.

The 15 JSON-LD warnings are `/about`, `/insights`, `/impact`, `/projects`,
`/work-with-me`, `/media`, `/community`, the four `/ecosystem*` pages, the two
legal pages and the two builders.

**Admin tools** (admin session; unauthenticated calls → 401, cross-origin mutation → 403):

- Hashtags: `{"title":"Higher Study in the UK","body":"Higher study planning for UK universities. Higher study needs early planning.","platform":"linkedin"}`
  → `#HigherStudy`, `#uk`, `#planning`. Unsupported platform → 422.
- UTM: `https://www.alaminn.info/higher-study?utm_source=old&ref=partner#courses`
  with source `LinkedIn`, medium `social`, campaign `Spring 2026`, content
  `carousel`, term `study abroad` →
  `https://www.alaminn.info/higher-study?ref=partner&utm_source=linkedin&utm_medium=social&utm_campaign=spring-2026&utm_content=carousel&utm_term=study-abroad#courses`.
  External host → 422.
- Alt text: `null` → fail; `portrait.jpg` → fail; `Image of Al Aminn at a desk`
  → warn; a plain description → pass; empty with `decorative: true` → pass.
  Media audit: 0 rows (the sandbox media library is empty).
- Keyword check `/higher-study`, phrase `higher study`: score 93/100, 13
  occurrences in 4,127 words (0.31 %, flagged as low), all six placement checks
  pass. `/admin/seo-dashboard` → rejected by `safeSitePath`; a missing page → 502.
- The same three tools were driven through the admin UI in a browser
  (`tests/e2e/admin-growth-tools.spec.ts`, 2 passed).

**AI-readiness audit** (`GET /api/v1/admin/aeo/readiness`, no API key): 89/100,
8 of 9 checks pass.

| Check                        | Status   | Evidence                                                                          |
| ---------------------------- | -------- | --------------------------------------------------------------------------------- |
| Published structured content | pass     | 100 universities, 464 courses, 8 scholarships                                     |
| Descriptive depth            | pass     | 100 % of universities have an overview; 100 % of courses have a description       |
| Freshness (< 30 days)        | pass     | 0 of 572 entities stale — **sandbox seed artefact**, not a production measurement |
| `llms.txt`                   | pass     | generated from live content (20,151 characters)                                   |
| `llms-full.txt`              | pass     | 296,603 characters, not truncated                                                 |
| JSON-LD coverage             | pass     | 34 public page templates (code count, guarded by a source-scan test)              |
| Sitemap coverage             | pass     | 693 routes, counted from the sitemap route                                        |
| FAQ / answer-shaped content  | **fail** | 0 FAQ-style resources published                                                   |
| Supporting authority content | pass     | 6 published articles                                                              |

## 6. Not done, and why

- **Citation tracker**: not run. It needs `BRAVE_SEARCH_API_KEY`, which is not
  configured; no citation data exists and none was invented.
- **Optifeed Radar**: evaluated earlier (MIT, `optifeed-radar@0.3.0`, registry
  entry in `1b33182`); not installed and not run against the site.
- **JSON-LD on the 15 static pages**: not added. It needs accurate page-level
  schema and the directive forbids duplicate or misleading structured data.
- **FAQ content**: the readiness audit's only failing check. Writing FAQ pages is
  content work that needs owner approval.
- **Tool reviews / ASO**: registry entries only; ASO is not applicable.
- **Production**: not reachable from the sandbox. Nothing was deployed, and
  `NEXT_PUBLIC_SITE_URL` in production still has to be confirmed as
  `https://alaminn.info` — the feed and `llms*.txt` links are built from it.

## 7. Open points for the owner

1. Review the 26 rewritten meta descriptions and 5 titles (copy edits; meaning
   kept, trailing clauses dropped).
2. Decide whether to add FAQ-style Higher Study resources.
3. Decide whether to add JSON-LD to the 15 static pages.
4. `/ecosystem/alo-education/directory` is public and indexable but linked only
   from the private dashboard and absent from the sitemap — keep, or `noindex`?
5. `/higher-study/sop-builder` and `/higher-study/proposal-builder` have no
   internal links from public pages; they are in the sitemap with their own
   canonical.
6. `/higher-study/destinations/[countrySlug]` serves a country whatever its
   `status`; the sitemap now lists only `published` ones. The page was not changed.
7. `llms-full.txt` includes entries whose verification status is `pending-review`
   (115 of 123 Priority-27 courses in the seed). They are labelled as such in the
   file, but decide whether unverified entries should be included at all.
8. The eight Phase 0 owner decisions remain open (see `docs/AUDIT-2026-12-05.md` §15),
   including authorisation to push the local commits.

## 8. How to reproduce

```bash
# unit tests, types, lint
npm run typecheck && npm run lint && npm run test:unit

# build and run an instance whose own site URL matches its origin
. /tmp/prod-env-quoted.sh
export NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3101
npm run build
PORT=3101 HOSTNAME=0.0.0.0 node server.js

# end-to-end (needs a Chromium binary and admin credentials in the sandbox)
PLAYWRIGHT_BASE_URL=http://127.0.0.1:3101 npx playwright test
```
