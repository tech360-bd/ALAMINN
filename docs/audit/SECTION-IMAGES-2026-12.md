# Site images — one picture per topic, in a standard frame

**Date:** 2026-12-06 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Status:** implemented and verified on a local production preview; nothing
is pushed.

Supersedes the 2026-12-05 version of this note, which covered the homepage
only.

## 1. What the Owner asked

1. The pictures and the picture style he supplied are for **every section of
   the site**, not only the homepage.
2. Some pictures must be kept at their standard size and must not be
   arranged so that they look bad.
3. The first-page portrait: "Alamin put it in the middle of a circle and
   gave it a 3D-quality image shape so it looks good — think more about
   this."
4. Size and format depend on position and topic; "higher quality and more
   professional designer".

His answers to the clarifying questions: scope = all pages of the site
(admin excluded); pictures = a mix of his own photographs and AI images.

## 2. What was done

- **Six standard frames.** Every picture is shown in the frame that matches
  its own proportions, at one standard width:

  | Frame | Proportions | Standard width | Used for |
  | --- | --- | --- | --- |
  | `circle` | 1:1 | 20 rem | portraits only |
  | `landscape` | 16:10 | 48 rem | wide pictures |
  | `square` | 1:1 | 32.5 rem | square pictures |
  | `tall` | 3:4 | 26.25 rem | portrait pictures |
  | `story` | 9:16 | 18.75 rem | phone-shaped pictures |
  | `wide` | 21:9 | full column | hero banners (none in use) |

- **The first-page portrait is a raised disc inside a ring** (`.imgf-disc`
  in `src/app/globals.css`): a conic halo, a bevelled ring, an inner shadow
  and a gloss. The disc tilts in 3D as one piece when pointed at; it does
  not slide or change size, and touch and reduced-motion users get the same
  disc without the tilt. The same disc is used on `/about`, `/media` and in
  the contact section.
- **The other frames lift slightly on hover** (`.imgf`).
- **One mapping for the whole site.** `src/lib/section-images.ts` holds
  `SECTION_IMAGES` (the 19 homepage sections) and `PAGE_IMAGES` (the other
  public pages). A page reuses the picture of its topic, so the same topic
  looks the same wherever it appears. To replace a picture only its `src`
  (and `shape`) changes; no section or page file changes.
- **Pages that now show a picture:** `/about`, `/impact`, `/projects`,
  `/insights`, `/case-studies`, `/work-with-me`, `/ecosystem`,
  `/ecosystem/alo-education`, `/ecosystem/alo-labs`, `/ecosystem/tech360`,
  `/media`, `/higher-study`, `/english-learning`, `/community`.
- **Content pages show their own cover.** `/articles/[slug]` and
  `/projects/[slug]` show the record's `coverMedia` at its own proportions,
  full column width, with rounded corners — nothing is cropped or stretched
  (`src/components/site/cover-image.tsx`). A cover that is not set is not
  shown. Case studies have no cover field.
- **Nine of the Owner's own graphics are now section pictures**, at their
  own proportions: `public/sections/owner-*.jpg`. Four of his photographs
  are used: the studio portrait (hero, about, media, contact), the pool
  photograph (family page), the phone photograph (about, work with me) and
  the university desk (ALO Education).
- **Two new AI scenes:** `/sections/english-learning.jpg` (an open book
  with speech bubbles) and `/sections/tech360.jpg` (a laptop with a column
  of light).

## 3. What the Owner should know

- **Pictures that show him in a scene are AI-generated or edited.** They
  resemble him; they are not photographs of him in those places. Their alt
  text says "AI-generated". He should look at each one before the site is
  published.
- **The pictures with unreadable pseudo-text** are his own uploads (phone
  screens, control room, circuit city) and the new TECH360 scene, whose
  laptop screen shows generated code-like glyphs.
- **No photograph of another real person is used as a section picture.**
  The photographs that show colleagues or friends are used only in the
  photo gallery (Block 9), and permission to publish those is still an
  open question. Nothing showing a child is on the site.
- **The Owner's design reference links were not found.** The three files
  in his Drive are a competitor analysis, a school-site mockup for another
  brand and StudyIn copy; none contains reference links for alaminn.info.
  The frames above are therefore this agent's choice until he sends the
  links.
- **Uploads that are not used:** the two photographs with a child, the
  photograph of a child, "Coffee & Friends", the two-men photographs, the
  tenant infographic, the Cyrillic infographic and the orange HUD.

## 4. Layout

- Homepage sections that use the shared heading show the picture beside the
  heading from 1024 px and under it below that. My Work, Latest Updates
  and Social Hub show a centred band under the heading; FAQ and Newsletter
  show it in the left column.
- Page heroes put the copy on the left and the topic's picture on the right
  (`src/components/site/page-hero.tsx`). The same split header is used for
  page sections.
- The hero shows the portrait disc above the operating model.
- The hero clips its decorative background orbs, so its own content box is
  about 125 px wider than the visible width. The page itself has no
  horizontal overflow.

## 5. Verification

| Gate | Result |
| --- | --- |
| `npx tsc -p tsconfig.typecheck.json --noEmit` | 0 errors |
| `npm run lint` | 0 errors, 40 pre-existing warnings |
| `npm run test:unit` | 136 files, 1,393 tests passed |
| `npm run build` | build `dLW_PV0iVGVcDGFQOISdC` |
| `npx playwright test` | 130 passed, 4 skipped |

- All 16 public pages load every picture with alt text and no horizontal
  overflow at 1440, 768 and 390 px in Chromium (light mode); the hero,
  `/about`, Expertise, Audience Pathways and Contact were also checked in
  dark mode.
- `tests/unit/section-images.test.ts` reads every picture's real pixel size
  and fails when a frame would hide more than a quarter of it, when a file
  is missing, when an alt text is empty or does not say "AI-generated" for
  an AI picture, or when a circle is used for something that is not a
  portrait.
- The instance is a local preview; only Chromium was used.
