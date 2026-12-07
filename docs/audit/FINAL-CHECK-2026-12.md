# Final check — every request in this session

**Date:** 2026-12-06 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** every request is delivered or, where it needs the Owner, listed in
section 4. Nothing is pushed, merged or deployed; no production migration has
been run.

---

## 1. Requests and where they stand

| # | Request | Status | Record |
| --- | --- | --- | --- |
| 1 | Remediate the review findings: security hardening, reliability, tests, CI | Done — twelve commit groups, PR #134 open as a draft | PR #134 body; `a0989f4` … `8d738bf` |
| 2 | Fix the code-scanning alert (backup status read race) | Done | `ada64ed` |
| 3 | Remove the n8n workflows | Done — no reference left under `src`, `.github`, `prisma` or `package.json` | checked in this pass |
| 4 | Phase 0 audit and the plan for the master directive | Done | `docs/AUDIT-2026-12-05.md` |
| 5 | Phase 4 SEO / GSO | Done | `docs/PHASE-4-SEO-GSO-2026-12-05.md` |
| 6 | Homepage redesign: 22-section inventory, 15-block map, one block per commit | Blocks 1–4 and 9 done. **Blocks 5–8 and 10–15 not started** | `docs/HOMEPAGE-REDESIGN.md` |
| 7 | Gridbox on the complete homepage only | Done | `docs/audit/GRIDBOX-HOMEPAGE-2026-12.md` |
| 8 | One picture per topic in a standard frame; the Owner's photographs; the portrait disc | Done | `docs/audit/SECTION-IMAGES-2026-12.md` |
| 9 | A public family page the Owner edits himself | Done | `docs/audit/FAMILY-PAGE-2026-12.md` |
| 10 | Journal, three visibility levels, Content Studio; saving never publishes | Done | `docs/audit/JOURNAL-VISIBILITY-2026-12.md` |
| 11 | Premium project case studies with pictures, the projects console, six covers | Done | `docs/audit/PREMIUM-VISUAL-2026-12.md` |
| 12 | A real 404 for a project a visitor may not see | Done | `d3dd3d0` |
| 13 | Migration safety for the case-study fields | Done | `docs/audit/MIGRATION-20261208-project-case-study-fields.md` |
| 14 | Corrected Alaminn.info draft after a claim audit | Done — the wording awaits the Owner's approval | `docs/audit/CLAIMS-alaminn-info-case-study-2026-12-06.md` |
| 15 | Drafts for the five other projects and the draft script | Done | `docs/case-studies/`, `scripts/case-studies/draft.ts` |
| 16 | Delivery report and this final check | Done | this document |

Two things that could not be done from here: the four Pinterest references
answered HTTP 403, so no design was taken from them; and "the site is live at
`alaminn.info`" was not checked, because there is no access to production.

The Bengali summary of the picture and family work was given in the
conversation. It is not a file in the repository.

---

## 2. Fixed in this final check

| What was wrong | Fix | Guard |
| --- | --- | --- |
| The sitemap listed six research-**area** addresses that answered 404, and none of the six research-**project** pages | `src/app/sitemap.ts` lists the published research projects; the route is the project page | Browser test: every research address in the sitemap answers 200 |
| A case study's "All case studies" and "More case studies" links went to `/projects` | Both go to `/case-studies` | `tests/e2e/case-study-detail.spec.ts` |
| Contact stepper: "INQUIRY TYPE" wrapped onto two lines at 390 px | Each label keeps one line; the connecting lines share the width that is left | `tests/e2e/homepage-alignment.spec.ts`; measured at 360 and 390 |
| ALO Labs: the connectors between the step cards drew an empty box — the font on the page has no glyph for "→" | The connectors are icons | `tests/e2e/homepage-alignment.spec.ts` |
| Case-study cards: the "ROLE" label sat 20 px lower in card 03, because its challenge text wraps to four lines | Every field is its own row of the card's subgrid (`gb-card--9`) | `tests/e2e/homepage-alignment.spec.ts`; `tests/unit/gridbox-system.test.ts` |
| A cover picture on a case-study card broke the card's row structure, and a mix of cards with and without a cover could not line up | A card with a cover spans ten rows (`gb-card--10`); when only some cards have a cover, the header of the others takes the first two rows | `tests/unit/gridbox-system.test.ts`; measured with 0, 1, 2 and 3 covers at 1440 and 1024 — the five field labels and the footers start at the same height in every case |
| `public/gallery/dashboard.png` was 3.6 MB | Replaced by `public/gallery/dashboard.jpg`, 1800 × 1171, 212 KB | — |
| The placeholder browser test depended on scroll timing and failed once on the narrow viewport | Each frame is brought into view before it is checked | `782a086` |

The Alaminn.info draft was refreshed for the same reason: its test totals are
now 1,488 unit tests, 149 browser checks (5 skipped) and 122 privacy checks,
and its roadmap no longer says the sitemap lists research-area addresses.

---

## 3. Checked, no change needed

- **Two dark covers at 768 px on `/projects`.** The covers are dark by
  design. In the full-page capture the two bottom covers had not been painted
  yet (lazy pictures). Scrolled into view, both show normally.
- **Claim register row 20, "6 platforms".** `ECOSYSTEM` is the centre plus
  six platforms, and the projects table has six rows. The row is right.
- **"Dark rectangle behind `#expertise`."** It is the sticky header, which a
  capture taken at the top of a section includes. With the header hidden the
  section shows no rectangle.
- **"ALO Labs step 01 wraps."** At 1440 px six of the eight titles are on two
  lines and at 1024 px all are; the cards keep the same height. Not a defect.
- **Impact cards have no date footer.** `ImpactRecord.date` is the date the
  record was created, not the date of the outcome. Showing it would be a new
  claim, so it is left for the Owner.
- **Leftover test rows** in the sandbox database: none.

---

## 4. Open — the Owner's decision

- **The 15-block homepage.** Blocks 5–8 and 10–15 were never started. Each
  block was built on the Owner's go-ahead, and later requests changed the
  sections those blocks cover, so they were not built unasked.
- **Approve the Alaminn.info case-study wording.** Every claim is
  `awaiting_owner_approval`.
- **Write or approve the five other case studies.** Their drafts hold only
  the text the database already had.
- **Block 9 D1–D3** (eyebrow 4.04:1, active filter chip 3.23:1, caption hidden
  at rest on a pointer device) and **Block 4 D1–D2** (two class tokens in
  `work-system.tsx`; the fix changes no layout, content or behaviour).
- **Permission** for photographs with colleagues, friends and children, and
  for AI-generated likenesses.
- **The decorative picture beside the "Projects" heading** was removed; say if
  you want it back.
- **A date on the impact cards** (section 3).
- **The two production migrations** (`20261207000000_journal_visibility_and_covers`,
  `20261208000000_project_case_study_fields`), after a backup.
- **Whether the site is live at `alaminn.info`.**

---

## 5. Open — technical, not requested

- A missing article, case study, journal story or English-learning course
  still answers HTTP 200 with the not-found page. Project pages answer a real
  404; extending that to the other sections is a separate change.
- Structured data is on 38 of the 95 non-admin page templates.
- `GET /api/v1/auth/session` answers 401 for a visitor, which the browser
  logs as one console error on every public page. Pre-existing.

---

## 6. Verification on the final build

| Check | Result |
| --- | --- |
| Type check | 0 errors |
| Lint | 0 errors, 40 warnings |
| Unit tests | 146 files, 1,488 passed |
| Production build | 375 of 375 pages |
| Browser tests (Playwright, 1440 and 390) | 149 passed, 5 skipped |
| Sitemap crawl | 698 addresses, 0 not 200 |
| Journal privacy harness | 122 of 122 |
| Tablet widths (1024 and 768) | 16 page/width pairs, 0 problems |
| Picture loading | 126 pictures on 12 pages × 2 widths, none failed |
| Broken picture | placeholder shown, 0 broken images |

These are results from a local build. They say nothing about production.
