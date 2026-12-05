# Section images — one image in every homepage section

**Date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** implemented and verified on a local production preview; nothing
is pushed.

## 1. What the Owner asked

Edit the high-quality images from the uploads so that the person in them is
the Owner, and put an image in every section of the homepage.

## 2. What was done

- Every section has an image. The mapping is in `src/lib/section-images.ts`;
  changing a `src` there replaces the image and no section file needs to
  change.
- Fifteen images were generated or edited with the Owner's portrait
  (`public/brand/portrait.jpg`) as the reference, so the person in them is
  the Owner. They are in `public/sections/`.
- Three images show no person; they are the Owner's own uploads, two of them
  cropped to the 16:10 frame.
- The contact section keeps the Owner's own photograph as a circle.
- In the second pass nine images were replaced: Impact, Project Ecosystem,
  Recommendations, Latest Updates, Resources, FAQ, Verification, Work With Me
  and Newsletter. Five of the six sections that were still on the Owner's
  photographs now have a generated image; the sixth, Contact, keeps the real
  portrait.

| Section | Image | Source | Person |
| --- | --- | --- | --- |
| Hero | `/sections/hero.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Expertise | `/sections/expertise.jpg` | edited from the upload "profile with glasses" | Owner (AI-generated) |
| My Work | `/sections/my-work.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Work System | `/sections/work-system.jpg` | edited from the upload "world map": the Owner added | Owner (AI-generated) |
| Impact | `/sections/impact.jpg` | replaced: generated with the portrait as reference | Owner (AI-generated) |
| Project Ecosystem | `/sections/ecosystem.jpg` | replaced: the upload "circuit-board city", cropped to 16:10 | none |
| Case Studies | `/sections/case-studies.jpg` | edited from the upload "phone and orb" | Owner (AI-generated) |
| Recommendations | `/sections/recommendations.jpg` | replaced: generated with the portrait as reference | Owner with a client (AI-generated) |
| ALO Labs | `/sections/alo-labs.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Audience Pathways | `/sections/audience-pathways.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Insights | `/sections/insights.jpg` | generated with the portrait as reference | Owner (AI-generated) |
| Latest Updates | `/sections/latest-updates.jpg` | replaced: generated with the portrait as reference | Owner (AI-generated) |
| Resources | `/sections/resources.jpg` | replaced: generated with the portrait as reference | Owner (AI-generated) |
| FAQ | `/sections/faq.jpg` | replaced: generated with the portrait as reference | Owner (AI-generated) |
| Verification | `/sections/verification.jpg` | replaced: the upload "circular scanner", cropped to 16:10 | none |
| Work With Me | `/sections/work-with-me.jpg` | replaced: generated with the portrait as reference | Owner with a client (AI-generated) |
| Social Hub | `/sections/social-hub.jpg` | upload "phone with app screens", as it is | none |
| Newsletter | `/sections/newsletter.jpg` | replaced: generated with the portrait as reference | Owner (AI-generated) |
| Contact | `/gallery/professional-portrait.jpg`, as a circle | the Owner's photograph | Owner |

## 3. What the Owner should know

- **The fifteen images with the Owner in them are AI-generated or edited.**
  They resemble him; they are not photographs of him in those places. Their
  alt text says "AI-generated", which screen readers announce. The Owner
  should look at each one before the site is published. The likeness was
  checked at screenshot size only.
- **The subjects of the five replaced sections are this agent's choice.** The
  question about what the six photo-based sections should show was not
  answered, so each image was made to match its section: a man writing an
  article (Latest Updates), a neon question mark (FAQ), a flowchart on a
  whiteboard (Work With Me), an envelope icon (Newsletter) and a handshake
  (Recommendations). Say what you want instead and only `section-images.ts`
  changes.
- **No photograph of another real person is used as a section image.** The
  second person in Recommendations and Work With Me is seen from behind and
  is generated; two blurred figures stand in the background of Resources.
  The Owner's photographs that show colleagues are no longer used as section
  images. The photo gallery (Block 9) still shows them; the permission to
  publish those is a separate, unanswered question.
- **Nothing showing a child was placed on the site.**
- **The three images without a person are the Owner's uploads.** Their alt
  text says "AI-generated" because they look generated; say if that is wrong
  and it will be removed.
- **Some of the abstract uploads contain unreadable pseudo-text** (the phone
  screens in Social Hub). The two new crops avoid it.
- **The chart in the Impact image carries no numbers or labels**, so it
  cannot be read as a claim.
- **Three images are square** (`case-studies`, `newsletter`,
  `recommendations`, 1024 × 1024) and are cropped by the 16:10 frame. The
  crop is set per image with `focus`.
- **Uploads that were not used:** the two photographs with a child, the
  photograph of a child, the group photograph "Coffee & Friends", the
  control-room photograph and the holographic-desk photograph.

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
| `npx tsc --noEmit` | 0 errors |
| `npm run lint` | 0 errors, 40 pre-existing warnings |
| `npm run test:unit` | 136 files, 1,387 tests passed |
| `npm run build` | 376 of 376 pages, build `7hpR3d5x3yzP83hyHqtow` |
| `npx playwright test` | 130 passed, 4 skipped |

- Every section's image loads at 1440 px and 390 px in Chromium, with no
  horizontal overflow.
- The new tests fail if a section loses its image, if an image fails to
  load, if an alt text is empty, or if a file in the mapping is missing from
  `public/`.
- The instance is a local preview; only Chromium was used.
