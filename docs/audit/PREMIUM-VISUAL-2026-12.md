# Premium visual experience and project storytelling — implementation report

**Date:** 6 December 2026
**Branch:** `arena/17805a57-alaminn` (local, unpushed)
**Scope:** project case studies, project pictures, the projects console, the
homepage project panel. Nothing was merged, deployed or run against a
production database.

---

## 1. What the directive asked for, and what was done

| Asked | Done |
| --- | --- |
| Audit the existing project first; reuse storage, components and content models | Section 2. The existing admin console, media storage, journal picture rules and design tokens were reused; no new system was built. |
| Cohesive premium visual direction; every picture serves its section | Section 3 and 4. Five concept covers and three real screenshots were added; no existing picture was replaced. |
| Intelligent composition: ratio, focal point, mobile variant, alt text, loading | Section 4. Each picture carries its own frame, focal point, description, caption, credit and optional phone version. |
| Homepage storytelling | Section 5. The homepage already carried the story in 23 sections; the project panel now shows the project's picture and links to its case study. |
| Project case studies with twelve parts | Section 6. Every project page now follows the twelve parts; unwritten parts are named, never invented. |
| Manage pictures and content in the existing admin | Section 7. The projects console gained picture, gallery and case-study fields. |
| Quality: devices, loading, crops, alt text, reduced motion, navigation, console | Section 9. |
| Delivery: inventory, routes, pictures, screenshots, examples, limits, migration plan | This document; screenshots in `tool-results/`. |

## 2. Audit

**What already existed and was kept**

- A homepage of 23 sections with 19 section pictures (`src/lib/section-images.ts`),
  including the owner's portrait in the hero and owner-supplied AI pictures.
  None was replaced.
- A `Project` model with the text of a case study (problem, solution,
  architecture, technologies, workflows, outputs, outcomes, role,
  responsibilities) and a comma-separated `gallery`, but no picture
  description, focal point, frame, objectives, modules, challenges or roadmap.
- A project page that showed only a subset of those fields.
- A projects console with eleven fields and no picture fields.
- The Journal's picture rules (`cleanCover`, focal points, frames, gallery
  JSON) and the `ImageField` / `GalleryField` admin controls.

**What was missing**

- Project covers, heroes, alt text, focal points, captions and frames.
- A gallery with per-picture description, caption, credit, phone version and
  placement.
- Objectives, modules, challenges and roadmap.
- A case-study layout; a link from the homepage panel to the project page.
- A default picture for a project that has none.

**Sandbox data at the start:** six public projects, all `evidenceStatus:
unverified`, none with a cover, logo or gallery.

## 3. How the references were used

The fourteen reference pictures were saved to
`tool-results/pinterest-references/` with a contact sheet. They were read as
mood, not as layouts.

| Reference | What was taken | Where |
| --- | --- | --- |
| Holographic control room; spacecraft ring (ref-01, ref-06) | A single glowing core with orbiting nodes as the image of a governed AI hub | `alo-labs-agent-hub-cover.jpg` |
| Dark interface and gear graphics (ref-05) | Layered translucent panels over a circuit board | `tech360-cover.jpg` |
| Dark analytics dashboard (ref-11) | Abstract charts with no readable text | `tech360-cover.jpg` |
| Robots in a classroom (ref-04) | Education as a subject; no robots and no people were generated | `alo-education-cover.jpg`, `icla-global-academy-cover.jpg` |
| Profile with circuitry; hand with icons; phone with cards; network of icons (ref-07 to ref-10) | Already present as owner-supplied pictures | `owner-profile-tech.jpg`, `owner-laptop-icons.jpg`, `owner-phone.jpg`, `owner-network.jpg` — unchanged |
| Text-heavy infographics (ref-12, ref-13) | Not used | Steps and lists are real text (numbered workflow steps), never baked into a picture |

Rules followed for every new picture: dark navy ground, blue and orange light,
glass and brushed metal, one clear subject, no people, no text, no logos.

## 4. Pictures

### 4.1 Inventory

| File | Size | Source | Used for |
| --- | --- | --- | --- |
| `public/projects/alo-education-cover.jpg` | 1376×768 | AI-generated concept illustration | ALO Education cover and hero |
| `public/projects/alo-labs-agent-hub-cover.jpg` | 1376×768 | AI-generated concept illustration | ALO Labs Agent Hub cover and hero |
| `public/projects/english-ai-cover.jpg` | 1376×768 | AI-generated concept illustration | English AI cover and hero |
| `public/projects/icla-global-academy-cover.jpg` | 1376×768 | AI-generated concept illustration | ICLA Global Academy cover and hero |
| `public/projects/tech360-cover.jpg` | 1376×768 | AI-generated concept illustration | TECH360 cover and hero |
| `public/projects/alaminn-info-cover.jpg` | 1440×900 | Screenshot of the live homepage | Alaminn.info cover and hero |
| `public/projects/alaminn-info/demo-projects.jpg` | 1440×900 | Screenshot of `/projects` | Alaminn.info screenshots part |
| `public/projects/alaminn-info/demo-journal.jpg` | 1440×900 | Screenshot of `/journal` | Alaminn.info screenshots part |
| `public/projects/alaminn-info/demo-case-study.jpg` | 1440×900 | Screenshot of a case study page | Alaminn.info screenshots part |

The five concept illustrations are labelled as such in their alt text
("… (AI-generated image)") and carry the caption "Concept illustration — not a
screenshot of the product." The Alaminn.info pictures are real screenshots of
this site. No generated person is presented as the owner; the owner's portrait
is the existing photograph.

### 4.2 Composition rules

- **Frame:** each picture has its own frame (`16:10`, `4:3`, `1:1`, `3:4`,
  `9:16`, `21:9`), chosen by the record or by the default entry. Nothing is
  stretched; a frame may not hide more than a quarter of a default picture
  (checked by a test).
- **Focal point:** a CSS `object-position` such as `50% 20%`; faces, interface
  and main subject stay in view.
- **Phone version:** a hero or gallery picture may name a separate composition
  used under 640 px when a crop would cut the subject.
- **Loading:** the hero loads eagerly with high priority; everything else is
  lazy and decoded asynchronously.
- **Failure:** a picture that cannot load leaves a quiet placeholder in the
  same frame — never a broken-image icon, and no layout jump. A picture that
  fails before the page's JavaScript runs is detected too.
- **Description:** every picture has alt text; captions and credits are
  optional and shown under the picture.

### 4.3 Where the defaults live

`src/lib/project-images.ts` holds the default picture of each project. A
project's own cover and hero, set in the console, always win; the defaults only
fill a gap. A project with neither shows a plain initials frame.

## 5. Homepage

The homepage already told the story the directive lists: hero with the owner's
portrait, introduction, expertise, work, impact, the project ecosystem, case
studies, AI (ALO Labs), insights, resources, profile, ways to work together and
contact. Two things were added to the project panel:

- the active project's picture at the top of the panel;
- a "Read the case study" link to `/projects/<slug>`, beside the existing
  "View full brief" dialog, which still works.

No homepage picture was replaced and no section was removed.

## 6. Project case studies

Every project page (`/projects/<slug>`) now has the twelve parts:

1. Hero — breadcrumb, category, status, title, subtitle, lead, role, status
   note, timeline, live address, and the project's picture.
2. Overview.
3. Problem, objectives and solution.
4. Architecture and system design.
5. Technology stack.
6. Modules and features.
7. AI integrations and workflows.
8. Role and contribution.
9. Screenshots and demos.
10. Challenges and solutions.
11. Outcomes and current status (status, evidence, confidentiality).
12. Roadmap.

A sidebar lists the published parts, says how many of the eleven body parts
are published, and explains how to read the page.

**Stage tags.** A line in modules, workflows, responsibilities, outputs,
challenges or roadmap may start with `[implemented]`, `[tested]`,
`[in-testing]`, `[planned]` or `[experimental]`; the page shows it as a
coloured tag. A short title before ` — ` or `: ` becomes the card title.

**Nothing is invented.** A part with no content is not shown; the page lists
the missing parts once under "Not published yet". The status and evidence
panel is always shown, with the plain meaning of each value.

**Components** (`src/components/site/project/`): `project-case-study.tsx`
(page body, hero, sidebar), `project-card.tsx` (listing card),
`project-picture.tsx` (framed picture with phone variant and failure
handling), `project-badges.tsx` (status badge and stage tag). The same card
and picture are used on the listing and on the project page, so each project
can have its own composition.

## 7. Projects console

`/admin/projects` now has three groups in the create/edit dialog.

- **Basics** — name, slug, category, subtitle, short and full description,
  status, visibility, featured, approved live address, start and end date.
- **Pictures** — cover (address, alt text, focal point, caption, frame), hero
  (same), phone version of the hero (address, alt text), and the gallery:
  per picture alt text, focal point, caption, credit, phone version, the part
  of the page it belongs to, order, and remove.
- **Case study** — problem, objectives, solution, architecture, technologies,
  modules, workflows, role, responsibilities, challenges, outcomes, outputs,
  roadmap, evidence status, confidentiality.

Uploads use the existing upload endpoint and follow the record's visibility.

**API.** `POST /api/v1/admin/projects` and `PUT /api/v1/admin/projects/[id]`
validate through `src/lib/projects/admin.ts`. A create needs name, slug,
category and short description and keeps the console's defaults (planned,
public, not featured, unverified, public). An update writes only the keys the
request sent; an empty update answers 400 "Nothing to change."; a duplicate
slug answers 409; an unknown status, visibility, category, evidence status,
confidentiality, frame, focal point or address answers 400 with the field
names.

**Shared control fix.** A select in the shared resource dialog had no `id`, so
its label did not name it. The trigger now carries the field's id; this
improves every console dialog that uses a select.

## 8. Data model and migration

Sixteen nullable columns were added to `Project` in both schemas:
`objectives`, `modules`, `challenges`, `roadmap`, `coverAlt`, `coverFocus`,
`coverCaption`, `coverRatio`, `heroImage`, `heroAlt`, `heroFocus`,
`heroCaption`, `heroRatio`, `heroMobileImage`, `heroMobileAlt`,
`galleryItems`.

- Migration `20261208000000_project_case_study_fields` for SQLite and for
  MySQL. Additive only: no table, row or existing column is dropped, renamed
  or rewritten. The legacy comma-separated `gallery` column is untouched.
- Applied to the sandbox database only. **Not applied to production.**
- Rollback: the new columns are nullable and unused by old code, so rolling
  the code back needs no database change. To remove them later, drop the
  sixteen columns in a separate, authorised migration; no data is lost that
  the old code reads.
- The schema contract test now pins the new migration as the latest for both
  engines.

## 9. Tests

Run against the local build on 6 December 2026.

| Check | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`) | 0 errors |
| ESLint | 0 errors, 40 warnings (unchanged) |
| Prisma schema validation, both engines | valid |
| Unit tests | 144 files, 1,477 passed |
| Browser tests (1440 and 390, reduced motion) | 136 passed, 4 skipped |
| Journal privacy harness | 122 of 122 |
| Production build | succeeded |

New tests:

- `tests/unit/project-fields.test.ts` — gallery, picture and date rules.
- `tests/unit/project-admin.test.ts` — create and update writers.
- `tests/unit/project-content.test.ts` — lines, tags, pictures, sections.
- `tests/unit/project-images.test.ts` — default pictures exist, are labelled,
  and are not cropped by more than a quarter.
- `tests/e2e/project-case-studies.spec.ts` — every card opens a case study;
  parts add up to eleven; pictures have alt text and load; no overflow; no
  page errors; the homepage panel links to the case study.
- `tests/e2e/admin-projects-editor.spec.ts` — create a project with a cover,
  a gallery picture and tagged lines, see it published, change it, delete it.

Manual checks: every project picture loaded at 1440, 768, 1024 and 390; no
horizontal overflow on the listing, two project pages and the homepage at
those widths; a blocked picture shows the placeholder and no broken icon on
desktop and phone, including when it fails before the page's JavaScript runs.
The browser tests run with reduced motion; the project pages have no motion
of their own.

## 10. Changed files

**New**

- `src/lib/projects/{fields,admin,content}.ts`
- `src/lib/project-images.ts`
- `src/components/site/project/{project-case-study,project-card,project-picture,project-badges}.tsx`
- `src/components/admin/project-gallery-field.tsx`
- `prisma/migrations/{sqlite,mysql}/20261208000000_project_case_study_fields/migration.sql`
- `public/projects/*` (nine pictures)
- `docs/case-studies/alaminn-info.json`
- six test files

**Changed**

- `prisma/schema.prisma`, `prisma/schema.mysql.prisma`
- `src/app/projects/page.tsx`, `src/app/projects/[slug]/page.tsx`
- `src/app/admin/projects/page.tsx`
- `src/app/api/v1/admin/projects/route.ts`,
  `src/app/api/v1/admin/projects/[id]/route.ts`
- `src/components/admin/resource-dialog.tsx`
- `src/components/site/sections/ecosystem.tsx`
- `tests/unit/service-review-schema-contract.test.ts`

**Routes:** no route was added or removed. `/projects` and
`/projects/<slug>` were rebuilt; the homepage project panel links to the
project page.

## 11. Case-study example

`docs/case-studies/alaminn-info.json` is a complete draft for the
Alaminn.info project, written from the repository. It is applied to the
sandbox database so the preview shows a full case study; it is **not** in the
repository's seed and is not published anywhere else. The owner approves,
edits or discards it in the projects console.

The other five projects show only what the database already held. Their
architecture, modules, workflows, challenges and roadmap are listed as not
published.

## 12. Limitations and open items

- Five of the six covers are concept illustrations, because the products are
  external or planned and no real screenshot exists. They say so.
- The Alaminn.info draft contains counts (87 console pages, 15 workspaces,
  test totals) that will drift; they are dated and need a refresh before
  publication.
- A missing or private **project** now answers a real 404 (commit `d3dd3d0`).
  A missing article, case study, journal story or English-learning course
  still answers HTTP 200 with the not-found page (the root loading boundary
  streams first).
- The decorative picture beside the "Projects" heading on `/projects` was
  removed because the six cards below now carry their own pictures. The
  picture beside "Case Studies" was kept. Say if you want it back.
- Homepage layout defects noted earlier, after the final check: the
  inquiry-type label no longer wraps at 390; the ALO Labs connectors are
  icons (as text the arrow drew an empty box); the case-study cards line
  their field labels up. "ALO Labs step 01 wraps" could not be reproduced as
  a defect, and the "dark rectangle" behind `#expertise` was the sticky
  header in the capture. See `docs/audit/FINAL-CHECK-2026-12.md`.
- The homepage has no separate "education and research" section; the
  expertise, insights and resources sections cover it and the research
  material lives under `/higher-study`.
- Open from before: structured data on the remaining pages, and the owner
  decisions listed in the earlier audits. The six sitemap research-area
  addresses that answered 404 were fixed in the final check.

## 13. Screenshots

In `tool-results/` (not committed):

- `projects-listing-desktop.jpg`, `projects-listing-mobile.jpg`
- `project-case-study-alaminn-info-desktop.jpg`,
  `project-case-study-alaminn-info-mobile.jpg`
- `project-case-study-english-ai-desktop.jpg`
- `homepage-projects-panel-desktop.jpg`, `homepage-projects-panel-mobile.jpg`
- `project-covers-contact-sheet.jpg`
