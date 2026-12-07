# Block 9 — test results

**Date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Build:** `ROzR5__Wbb0BZ3vA_IhdN` · **Result:** every gate passes on the
final source. Two inherited contrast deviations and one open question are
recorded in `BLOCK-9-IMPLEMENTATION-2026-12.md` §8.

## 1. What was tested

| Item | Value |
| --- | --- |
| Source | the Block 9 commit on top of `6f1b3ae`: four source files and two test files |
| Instance | production build served by `.next/standalone/server.js` on `http://127.0.0.1:3101` |
| Browser | headless Chromium through Playwright, device scale factor 1 unless a table says otherwise |
| Baseline | `778403b`, the last commit before the block, measured earlier in the session with the same scripts |

This is a local preview, not production. Only Chromium was used, touch is
emulation, and no assistive technology was involved.

## 2. Gates

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | 0 errors |
| Lint | `npm run lint` | 0 errors, 40 warnings, all pre-existing |
| Unit | `npm run test:unit` | 134 files, 1,376 tests, all pass |
| Build | `npm run build`, with the server stopped | 376 of 376 pages |
| End to end, this block | `npx playwright test tests/e2e/homepage-gallery.spec.ts` | 16 passed |
| End to end, all | `npx playwright test` | 128 passed, 4 skipped |

- `npx eslint` on the five Block 9 files: 0 errors. On `globals.css` it
  prints one warning, "File ignored because no matching configuration was
  supplied": CSS is not linted. The guard for `globals.css` is the unit test
  that parses it.
- The unit gate needs a clean shell. With the production environment file
  sourced first, three tests that read environment variables fail
  (`tests/lib/env.test.ts`, `tests/unit/database-url.test.ts`,
  `tests/unit/rss-feed.test.ts`). They have nothing to do with Block 9 and
  pass in a clean shell.
- The build was repeated on the final source and both Playwright suites were
  rerun on that build. §9 explains why.

## 3. Unit tests — 18

`tests/unit/block-9-proof.test.ts`.

| Group | Tests | What they check |
| --- | --- | --- |
| PhotoGallery | 6 | The seven photos appear once each; alt texts and captions are unchanged; the heading, its label and the five filters are unchanged; the section is complete without JavaScript; every card has a photo plane, a caption plane and a zoom hint; the component imports no client-side animation library |
| LinkedInRecommendations | 4 | Renders nothing without recommendations and without a profile; the recommendation text, its link and the consent notice are unchanged; the profile panel is kept when there are no recommendations; only class names changed |
| Block 9 depth language | 8 | The CSS uses perspective, `translateZ`, `rotateX`/`rotateY`, `backface-visibility`, `box-shadow` and pseudo-elements; every 3D transform is behind hover and motion; no `transform-style` or `backface-visibility` rule exists outside that query; every hover shadow composes Tailwind's ring variables; the caption backing is painted over the photo and under the glare; the caption shows without hover and is revealed on hover and on focus with a pointer; the reveal stops for reduced motion; no 3D or animation library was added |

## 4. End-to-end tests — 8 tests, 16 runs

`tests/e2e/homepage-gallery.spec.ts`, in the `desktop-1440` and `mobile-390`
projects.

| Test | What it asserts |
| --- | --- |
| shows the seven photos with their captions | Each card's alt text, category and caption; the heading text; `aria-labelledby="gallery-heading"` and the visible `#gallery-heading` |
| the filters narrow the grid | Five filters; each one leaves the expected number of cards and is the only one with `aria-pressed="true"` |
| the keyboard reaches a card, shows its caption and opens the viewer | Tab from the last filter focuses the first card; caption opacity 1; the ring's `0px 0px 0px 4px` shadow; the card stays flat; the backing reaches the screen; Enter opens the viewer, Escape closes it |
| hover lifts and turns the card when motion is allowed | At rest the card is `none` and the caption is 0; on hover the transform is a `matrix3d` ending `-8, 32, 1`, perspective `1600px`, `preserve-3d`, caption plane 20 px up, image scale 1.05, shadow `0px 28px 48px -20px`, and the backing reaches the screen |
| reduced motion leaves the card flat | Transform `none`, caption 1, and the backing reaches the screen |
| a touch device shows every caption without hover | Seven captions and seven backings, no 3D context, tap opens the viewer |
| nothing overflows at every width | At 360, 390, 768, 1024, 1280 and 1440 px: no horizontal overflow, seven cards, every card inside the viewport |
| without JavaScript | The section, the heading and the seven photos are visible with opacity 1, and nothing in the section carries an inline opacity or transform |

## 5. Layout and content, before and after

| Width | Section height, before and after | Horizontal overflow | Photos loaded | Elements in the section |
| --- | --- | --- | --- | --- |
| 360 | 1326 px | 0 | 7 of 7 | 104 |
| 390 | 1400 px | 0 | 7 of 7 | 104 |
| 768 | 1316 px | 0 | 7 of 7 | 104 |
| 1280 | 1331 px | 0 | 7 of 7 | 104 |
| 1440 | 1357 px | 0 | 7 of 7 | 104 |

- Dark theme at 390 and 1440 px: same heights, no overflow, 7 of 7 loaded,
  `html.dark`.
- Heading "Workspace, projects & moments" and filters All, Portrait,
  Workspace, Project, Event: identical before and after.
- Card sizes at 1440 px: four of 306 × 408, two of 306 × 306 and one of
  628 × 393, identical before and after.
- The only console error on every load is the pre-existing anonymous
  `401 /api/v1/auth/session`.

## 6. States

### 6.1 Gallery card

| State | Card transform | 3D context | Caption | Backing | Zoom hint |
| --- | --- | --- | --- | --- | --- |
| At rest, pointer device, motion allowed | `none` | `preserve-3d` | 0 | 0 | 0 |
| Hover, motion allowed | `matrix3d(…)` ending `0, -8, 32, 1` | `preserve-3d`, grid perspective `1600px` | 1 | 1 | 1 |
| Hover, reduced motion | `none` | `flat` | 1 | 1 | 1 |
| Keyboard focus, pointer device | `none` | `preserve-3d` | 1 | 1 | 1 |
| Touch, no hover | `none` | `flat` | 1 on 7 of 7 | 1 on 7 of 7 | 0.9 on 7 of 7 |

- Hover, in full: caption plane
  `matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 20, 1)`, image
  `matrix(1.05, 0, 0, 1.05, 0, 0)`, shadow
  `rgba(7, 17, 31, 0.45) 0px 28px 48px -20px`, glare opacity 1.
- Reduced motion: the card's transition duration is `1e-06s`.
- Keyboard focus: outline `solid 2px rgb(242, 97, 19)` with offset `2px`, and
  the ring `rgb(255, 255, 255) 0px 0px 0px 2px,
  lab(65.8147 50.783 67.5444 / 0.4) 0px 0px 0px 4px`. Enter opens the viewer
  at "1 / 7 Professional portrait".
- A card that is focused and hovered at the same time keeps the ring, gains
  the hover shadow and lifts.
- Touch: a tap opens the viewer. The measurement script counts the zoom hint
  as visible only above opacity 0.99, so it reports 0 of 7; the computed
  opacity is 0.9 on all seven cards.

### 6.2 The caption backing reaches the screen

The backing is painted a flat red for the probe and the share of the caption
strip that is red on screen is counted. "Old" is the first draft's stacking
order, re-injected for the comparison.

| State | Final stacking | Old stacking |
| --- | --- | --- |
| Touch, at rest | 0.919 | 0.01 |
| Desktop, hover, motion allowed | 0.895 | 0.003 |
| Desktop, keyboard focus, reduced motion | 0.955 | 0 |
| Desktop, hover, reduced motion | 0.941 | 0.002 |

The end-to-end test asserts a share above 0.3 in each state.

### 6.3 Recommendations, in a rendering fixture

The section has no data on this instance, so the fixture described in the
README is used. It is not published content.

| Context | Grid perspective | Card | Quote mark, avatar | Panel |
| --- | --- | --- | --- | --- |
| Desktop, motion allowed, at rest | `1600px` | `none`, `preserve-3d`, backface `hidden` | `none` | perspective `1000px`, `none` |
| Desktop, motion allowed, hover | `1600px` | `matrix3d(…)` ending `0, -6, 24, 1`; shadow `rgba(6, 22, 47, 0.3) 0px 24px 44px -20px` | `translateZ(32px)`, `translateZ(20px)` | `matrix(1, 0, 0, 1, 0, -4)`; shadow `rgba(6, 22, 47, 0.25) 0px 20px 40px -20px`; icon `translateZ(24px)` |
| Desktop, reduced motion | `none` | `none`, `flat`, backface `visible` | `none` | perspective `none`, `none` |
| Touch | `none` | `none`, `flat`, backface `visible` | `none` | perspective `none`, `none` |

### 6.4 Without JavaScript

The end-to-end test passes. The capture shows the eyebrow, heading,
description, the five filters and all seven photos, with no captions and no
zoom hints.

## 7. Contrast

### 7.1 Captions, as rendered

Method: device scale factor 2. For each caption line the glyph pixels are
located from a text-shown and a text-hidden pair of captures. The contrast
is computed between the text colour and the brightest pixel under the
glyphs, and again against the 95th percentile of those pixels. Lines whose
clip does not fit the viewport are skipped. The category label is 10 px
bold `rgb(255, 178, 126)`; the caption text is 12 px semibold
`rgb(255, 255, 255)`. Both need 4.5:1.

| State | Theme | Lines | Worst category label | Worst caption text | Worst against the 95th percentile |
| --- | --- | --- | --- | --- | --- |
| Touch, 390 px | light | 18 | 4.99 (card 4) | 10.65 (card 4) | 5.74 |
| Touch, 390 px | dark | 18 | 5.00 (card 4) | 10.77 (card 4) | 5.74 |
| Hover, 1440 px | light | 14 | 4.86 (card 0) | 7.75 (card 4) | 5.09 |
| Hover, 1440 px | dark | 14 | 4.86 (card 0) | 7.75 (card 4) | 5.09 |
| Hover, reduced motion, 1440 px | light | 14 | 7.24 (card 4) | 13.86 (card 4) | 7.47 |
| Hover, reduced motion, 1440 px | dark | 14 | 7.24 (card 4) | 13.86 (card 4) | 7.54 |
| Keyboard focus, reduced motion, 1440 px | light | 2 | 7.45 (card 0) | 14.10 (card 0) | 7.47 |
| Keyboard focus, reduced motion, 1440 px | dark | 2 | 7.45 (card 0) | 14.10 (card 0) | 7.54 |

| State | Category label, range | Label against the 95th percentile | Caption text, range |
| --- | --- | --- | --- |
| Touch, 390 px | 4.99 – 6.69 | 5.74 – 8.75 | 10.65 – 17.07 |
| Hover, 1440 px | 4.86 – 8.00 | 5.09 – 8.82 | 7.75 – 9.96 |
| Hover, reduced motion, 1440 px | 7.24 – 9.71 | 7.47 – 10.08 | 13.86 – 17.42 |

Every line meets 4.5:1 in both themes. The category label has the least
margin. No CSS change was made for contrast.

The hover state has the lowest figure because the hovered card raises its
caption 20 px toward the viewer while the backing stays on the photo plane:
with perspective the text sits higher on the gradient, where the backing is
lighter. With reduced motion the caption is flat at the bottom of the card,
where the backing is darkest.

### 7.2 The rest of the gallery

Measured at 1440 and 390 px in both themes; the values are the same at both
widths.

| Element | Light | Dark | Needs |
| --- | --- | --- | --- |
| Eyebrow "Photo Gallery" | 4.04 | 8.24 | 4.5 |
| Heading | 18.94 | 15.14 | 3 |
| Description | 4.97 | 7.54 | 4.5 |
| "FILTER" label | 4.97 | 7.54 | 4.5 |
| Active filter pill | 3.23 | 3.23 | 4.5 |
| Inactive filter pill | 7.69 | 6.27 | 4.5 |

The eyebrow and the active pill are inherited and unchanged; they are D1 and
D2 in the implementation record. The "FILTER" label was `text-ink-400`,
2.58:1 on white, and is now `text-ink-500 dark:text-ink-300`.

## 8. Page weight

Same-origin response bodies on `/` at 1440 px, after scrolling through the
gallery, on the final build:

| Type | Responses | Bytes |
| --- | --- | --- |
| HTML | 1 | 716,587 |
| CSS | 2 | 290,841 |
| JavaScript | 32 | 1,613,206 |
| Images | 8 | 115,233 |
| Other | 19 | 682,502 |
| Total | 62 | 3,418,369 |

No before-and-after delta is claimed. The baseline figure on record
(719,366 B) is the size of the saved document, not a network measurement.

## 9. Build notes

- Two consecutive builds of the final source produced byte-identical static
  files: 196 files, plus three build-ID files with the same bytes under a
  new directory name.
- The build used for the first full Playwright run of this block was made
  before the last edit to `globals.css`. Its CSS chunk was 80 bytes smaller
  (289,505 B against 289,585 B) and every other static file was identical.
  The cause was not determined. Both suites were rerun on the final build,
  and all nine "after" screenshots came out byte-identical between the two
  builds.

## 10. Not tested

- Production, other browsers, real phones, and assistive technology.
- The recommendations section with real data.
- Caption contrast without JavaScript: there are no captions in that state.
- Contrast for users who force colours or a larger text size.
