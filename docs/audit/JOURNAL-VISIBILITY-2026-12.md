# Journal, visibility and Content Studio — implementation report

**Date:** 2026-12-07 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** implemented and verified on a local preview; nothing is pushed,
no production migration has been run.

## 1. What the Owner asked for

A personal **Journal** that is also a digital magazine: Life Moments, Travel
Stories, Family Stories, posts curated from social accounts, Research notes,
plus the existing Articles and Case Studies — with **three levels of
visibility**, case-study covers, and a **Content Studio** in the admin console
from which he publishes everything himself. Saving must never publish.

## 2. The visibility rule

| Visibility | Can a visitor open it by its address? | Is it listed (hub, section, feed, sitemap, search)? |
| --- | --- | --- |
| `public` | yes, when Published | yes |
| `unlisted` | yes, when Published | **no** — the page carries `noindex` |
| `private` | **no** — the not-found page | no |

- **Status and visibility are separate.** A record is visible to visitors
  only when its status is `published` **and** its visibility is `public` or
  `unlisted`. Pressing *Publish* never changes the visibility; when a record
  is still private the console says so.
- **Family stories need one more thing: the Owner's approval.** A family
  story is reachable only when it is Published, Public or Unlisted **and**
  approved. Approval is its own button (`POST …/family/posts/[id]/approve`,
  roles `OWNER` and `SUPER_ADMIN` only) and is written to the audit log with
  who approved it and when. No create or update request can set it.
- **New records start private and unpublished.** A new article, journal
  story, case study, CMS entry and family story is a draft that only the
  admin console can see.
- **An update writes only what the request sent.** Saving a draft never
  changes the status or the visibility.

## 3. Pictures follow the record

Uploads live in two folders: `storage/uploads/public` (served to everyone at
`/uploads/<name>`) and `storage/uploads/private` (served only to a signed-in
admin at `/api/v1/admin/uploads/<name>`). An upload is private by default in
the console; the upload endpoint refuses an unknown visibility instead of
treating it as public.

Whenever a record with pictures is saved (`syncMediaForRecord` in
`src/lib/journal/media.ts`):

- the picture moves to the folder that matches the strictest visibility among
  **every** record that uses it;
- publishing a picture that another **private** record also uses is refused
  with `409 media_conflict` — the private record's picture is never exposed;
- a private save that would privatise a picture a **public** record shares
  keeps the picture public and returns a warning;
- the other records that use a moved picture have their addresses rewritten
  so they keep working (including CMS bodies, where a private address ends
  with the public address and must not be rewritten twice).

## 4. What exists now

| Part | Path |
| --- | --- |
| Rules | `src/lib/journal/{visibility,fields,media,content,admin}.ts` |
| Upload folders | `src/lib/upload-storage.ts` |
| Public pages | `src/app/journal/{page,[slug],life,travel,family,family/[id]}` |
| Components | `src/components/site/journal-{cover,card,nav,embed,story,listing}.tsx` |
| Admin console | `src/app/admin/journal/page.tsx` (Journal Studio), `src/app/admin/case-studies/page.tsx`, `src/app/admin/family/page.tsx`, `src/app/admin/cms/page.tsx` |
| Admin API | `…/admin/articles`, `…/admin/case-studies`, `…/admin/family/**`, `…/admin/journal/social-sources`, `…/admin/cms/entries/**`, `…/admin/uploads` |
| Schema | `prisma/schema.prisma`, `prisma/schema.mysql.prisma` (mirrored) |
| Migrations | `prisma/migrations/{sqlite,mysql}/20261207000000_journal_visibility_and_covers` (additive only) |
| Tests | `tests/unit/journal-{visibility,fields,admin,media}.test.ts` (52 tests) |

### Public pages

- `/journal` — the hub: Life, Travel, Family, Social, Research, Articles and
  Case Studies. `/journal/life`, `/journal/travel` and `/journal/family` are
  the section pages; `/journal/[slug]` is one story; `/journal/family/[id]`
  is one family story (never indexed).
- A story address is `/journal/<slug>`; a professional article keeps
  `/articles/<slug>`. `/journal/<article-slug>` redirects there.
- Covers have a description for screen readers, a focal point, an optional
  caption and one of six frames (16:10, 4:3, 1:1, 3:4, 9:16, 21:9). A story
  may carry a gallery of up to 24 pictures and an official embed (YouTube,
  Vimeo, Facebook, Instagram, LinkedIn, X — provider embed addresses only).
- The Journal is linked from the footer. JSON-LD: `CollectionPage` on the hub
  and the Life and Travel pages, `Article` on a story.

### Admin console

- **Journal Studio** (`/admin/journal`): tabs for Articles, Life Moments,
  Travel Stories, Social Stories and Research; columns for status and
  visibility; *Publish / Unpublish / Archive / Delete*; *Curate a social post*
  turns one of the site's own `SocialContent` rows into a **private draft**
  (nothing is fetched from a social network); an Edit/Preview dialog.
  `/admin/articles` now redirects to `/admin/journal?type=article`.
- **Case studies**: cover picture with description, focal point, caption and
  frame; status; visibility; preview.
- **Family**: the page text and picture, the members, and the family stories
  with cover, gallery, category, tags, status, visibility and the **Approve /
  Withdraw approval** button.
- **Website CMS**: a new entry is private; publishing asks for the visibility
  (Public, Unlisted or Private).

### Other surfaces that follow the rule

Sitemap, RSS feed (`/feed.xml`, which now also carries public journal
stories), `llms-full.txt`, `/api/v1/public/articles`, comments, `/insights`,
`/`, `/projects`, `/case-studies`, `/articles/[slug]`, `/content/[slug]`,
`/family` and the deep health check. The sitemap, `/case-studies` and
`/projects` are now rendered on every request, because a list frozen into the
build would keep showing a record that is no longer public and would miss the
ones the Owner publishes from the console.

Admin-only surfaces were adjusted so that nothing is presented as public when
it is not: the AEO readiness score and the Executive Overview count published
**public** articles; the AI assistant snapshot sends only public rows to a
model and reports the rest as a number; the SEO kit shows each article's
visibility.

## 5. Verification (final tree)

| Gate | Result |
| --- | --- |
| `node scripts/prisma-generate.mjs validate sqlite` / `mysql` | both valid |
| `npx tsc -p tsconfig.typecheck.json --noEmit` | 0 errors |
| `npm run lint` | 0 errors, 40 warnings (unchanged from before this work) |
| `npm run test:unit` | 140 files, 1,445 tests passed |
| `npm run build` | succeeded |
| `npx playwright test` (desktop 1440 + mobile 390) | 130 passed, 4 skipped |
| Functional privacy check against the running preview | 122 of 122 checks passed |

The functional check creates records through the admin API, verifies what an
anonymous visitor can and cannot see, and removes everything again:

- a private upload is refused without a session and served with one; an
  unknown upload visibility is refused;
- a new story is a private draft; its address shows the not-found page and
  never its title; it is absent from the section page and the sitemap;
- publishing a picture that another private record also uses is refused with
  409 and nothing changes;
- Published + Public: reachable, listed in the section, the hub, the sitemap
  and the feed; the picture is readable without a session;
- Unlisted: reachable, `noindex`, absent from the section, the hub, the
  sitemap and the feed;
- Private again: the not-found page, and the picture is back in the private
  folder (the old public address returns 404);
- a private record sharing a public picture gets a warning and the picture
  stays public;
- family story: unapproved is unreachable even when Published + Public; an
  update cannot approve it; the Owner's approval makes it reachable, lists
  it and moves the picture to the public folder; withdrawing approval
  reverses all three;
- case study and CMS entry follow the same rule;
- the admin pages load without errors and `/admin/articles` redirects to the
  Journal Studio;
- the four Journal pages have no horizontal overflow and no page errors at
  1440, 768 and 390 px.

## 6. Things the Owner should know

1. **The database migration has not been run anywhere but the sandbox.** It
   is additive. Existing articles, case studies, CMS entries and media stay
   `public`; existing case studies become `published`; existing family
   stories become `draft`, `private` and unapproved, so none of them is
   public until the Owner approves one. Run it on the server first, then
   deploy.
2. **Uploads move between two folders on disk.** `storage/uploads` must be a
   persistent volume (it already is for the existing upload endpoint);
   `UPLOAD_STORAGE_DIR` overrides the location.
3. **Not-found pages answer with status 200.** This is existing behaviour of
   the site for dynamic detail pages (the root `loading.tsx` streams the
   shell before the page decides). A private record and a record that does
   not exist answer identically and both carry `noindex`, so nothing is
   revealed, but search engines see a soft 404. Fixing it site-wide is a
   separate change. Project pages are the exception since `d3dd3d0`: a
   project a visitor may not see answers a real 404.
4. **The Pinterest references could not be opened** (all four addresses
   returned HTTP 403), so no design was taken from them. A
   reference-to-page mapping will be written once screenshots are available.
5. **Still open from earlier work:** JSON-LD on the remaining pages and the
   pending Owner decisions (Block 9 D1–D3, permission for photographs with
   colleagues, friends and children). The homepage layout defects and the
   six sitemap research-area 404s were fixed in the final check; see
   `docs/audit/FINAL-CHECK-2026-12.md`.
