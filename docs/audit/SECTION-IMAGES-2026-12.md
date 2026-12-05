# Section images — one image in every homepage section

**Date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** implemented and verified on a local production preview; nothing
is pushed.

## 1. What the Owner asked

Edit the high-quality images from the uploads so that the person in them is
the Owner, and put an image in every section of the homepage.

## 2. What was done

- Eight images were generated or edited with the Owner's portrait
  (`public/brand/portrait.jpg`) as the reference, so the person in them is
  the Owner. They are in `public/sections/`.
- Five of the uploaded images that show no person were used as they are
  (one is cropped).
- The three sections that already had images (identity strip, gallery,
  profile) were left alone.
- Every other section got an image. The mapping is in
  `src/lib/section-images.ts`; changing a `src` there replaces the image and
  no section file needs to change.

| Section | Image | Source | Person |
| --- | --- | --- | --- |
| Hero | `/sections/hero.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Expertise | `/sections/expertise.jpg` | edited from the upload "profile with glasses" | Owner (AI-generated) |
| My Work | `/sections/my-work.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Work System | `/sections/work-system.jpg` | edited from the upload "world map": the Owner added | Owner (AI-generated) |
| Impact | `/sections/impact.jpg` | upload "orange interface", as it is | none |
| Project Ecosystem | `/sections/ecosystem.jpg` | upload "world map", as it is | none |
| Case Studies | `/sections/case-studies.jpg` | edited from the upload "phone and orb" | Owner (AI-generated) |
| Recommendations | `/gallery/event-colleagues-group.jpg` | the Owner's photograph | Owner with colleagues |
| ALO Labs | `/sections/alo-labs.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Audience Pathways | `/sections/audience-pathways.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Insights | `/sections/insights.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Latest Updates | `/gallery/workspace-university-desk.jpg` | the Owner's photograph | Owner |
| Resources | `/sections/resources.jpg` | upload "diagram", cropped to the head | none |
| FAQ | `/gallery/professional-lifestyle.jpg` | the Owner's photograph | Owner |
| Verification | `/sections/verification.jpg` | upload "glowing core", as it is | none |
| Work With Me | `/gallery/event-colleague-outdoor.jpg` | the Owner's photograph | Owner with a colleague |
| Social Hub | `/sections/social-hub.jpg` | upload "phone with app screens", as it is | none |
| Newsletter | `/gallery/event-photo.jpg` | the Owner's photograph | Owner |
| Contact | `/gallery/professional-portrait.jpg`, as a circle | the Owner's photograph | Owner |

## 3. What the Owner should know

- **The eight images with the Owner in them are AI-generated or edited.**
  They resemble him; they are not photographs of him in those places. Their
  alt text says "AI-generated", which screen readers announce. The Owner
  should look at each one before the site is published. The likeness was
  checked at screenshot size only.
- **Six sections are on the Owner's own photographs for now:**
  Recommendations, Latest Updates, FAQ, Work With Me, Newsletter and
  Contact. The image tool allows ten images per turn and the limit was
  reached before these six were generated. They can be replaced with
  generated images in the next turn; no code change is needed.
- **Two of those photographs show other people** (Recommendations, Work With
  Me). The permission to publish them is still unanswered.
- **The five images without a person are the Owner's uploads, unchanged.**
  Their alt text also says "AI-generated" because they look generated; say
  if that is wrong and it will be removed.
- **`/sections/verification.jpg` is small** (450 × 800). The box it fills is
  520 px wide on a desktop, so it is enlarged by about 16 %. It should be
  replaced with a larger image.
- **Some of the abstract uploads contain unreadable pseudo-text** (the
  orange interface, the phone screens). The Resources crop avoids it.
- **Uploads that were not used:** the two photographs with a child, the
  photograph of a child, the group photograph "Coffee & Friends", the
  control-room photograph and the holographic-desk photograph. Nothing
  showing a child was placed on the site.

## 4. Layout

- Sections that use the shared heading show the image beside the heading
  from 1024 px and under it below that.
- My Work, Latest Updates and Social Hub show a centred band under the
  heading. The FAQ shows it under the heading in its left column, and the
  newsletter in its left column.
- The hero shows the portrait above the operating model. At 1440 × 900 the
  hero is 915 px tall and the portrait sits 129–341 px from the top, so it is
  on the first screen. At 390 × 844 the portrait starts 767 px down, so only
  its top edge is on the first screen.
- The contact section shows a circular portrait above its heading.
- The hero clips its decorative background orbs, so its own content box is about
  125 px wider than the visible width. The page itself has no horizontal overflow at
  either width.

## 5. Verification

| Gate | Result |
| --- | --- |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors, 40 pre-existing warnings |
| `npm run test:unit` | 135 files, 1,380 tests passed |
| `npm run build` | 376 of 376 pages, build `pkPqROegW6PyV6aaNe7ih` |
| `npx playwright test` | 130 passed, 4 skipped |

- Every section's image loads at 1440 px and 390 px in Chromium, with no
  horizontal overflow.
- The new tests fail if a section loses its image, if an image fails to
  load, if an alt text is empty, or if a file in the mapping is missing from
  `public/`.
- The instance is a local preview; only Chromium was used.
