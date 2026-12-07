# Homepage screenshots

Evidence for the homepage redesign, one folder per block. Each block's
commit records which files belong to it.

## Block 1 — Hero

`before/` is the homepage at `3811dbc`, the last commit before the hero was
rebuilt. `after/` is the Block 1 commit. Both sets are the first viewport at
the top of the page, with no scrolling.

| File | Viewport | Theme |
| --- | --- | --- |
| `hero-light-1440.png` | 1440 × 900 | light |
| `hero-dark-1440.png` | 1440 × 900 | dark |
| `hero-light-768.png` | 768 × 844 | light |
| `hero-dark-768.png` | 768 × 844 | dark |
| `hero-light-390.png` | 390 × 844 | light |
| `hero-dark-390.png` | 390 × 844 | dark |

`after/hero-light-1440-no-javascript.png` is the same page loaded with
JavaScript disabled: the server-rendered hero and diagram are complete and
the floating controls, which need JavaScript, are not shown.

### What the "before" set shows

- **Dark theme:** the hero background stays light and the panel behind the
  copy is muddy grey. The wordmark and the navigation links are almost
  invisible against it.
- **1440:** the "Operating model" card overlaps the "Teams" label, and the
  floating search, theme and support controls cover the copy.
- **768:** the card overlaps the constellation; the search pill covers the
  card and the theme toggle covers the constellation.
- **390:** the search pill and the support launcher sit on the primary
  action, and an orange bar sits after "Intelligent".

### What the "after" set shows

- The hero fits a 1440 × 900 viewport, with the headline on three lines.
- The dark theme has its own hero background; text and controls keep their
  contrast.
- The diagram is a platform with a floating core and eight labelled domains.
  No label overlaps another.
- The floating controls are hidden while the hero's actions or diagram are
  in the bottom strip of the viewport, so they never cover the primary
  action on a phone.
- The blinking bar after "Intelligent" is gone.
- The claims the owner withdrew ("Trusted Executive Platform", "8 nodes",
  "Signals Active", "AI Governed") are not on the page.

The orange bar after the wordmark in the navigation is the navigation's own
accent and is unchanged.

### How they were taken

- Production build (`npm run build`), served by `server.js` on
  `http://127.0.0.1:3101`.
- Headless Chromium, `prefers-reduced-motion: reduce`, device scale factor 1,
  page clock fixed at 2026-12-03T12:00:00Z.
- Script: `shots.mjs` in the capture harness (not part of the repository).

## Block 2 — Identity strip

`before/` is the strip at `15f3080`; `after/` is the Block 2 commit. Each
image is the whole `#connect-profile` section, captured with the fixed page
chrome hidden.

| File | Viewport | Theme |
| --- | --- | --- |
| `block2-identity-strip-light-1440.png` | 1440 px wide | light |
| `block2-identity-strip-dark-390.png` | 390 px wide | dark |

### What the "before" set shows

- A "Verified Profile" badge in white text over the light part of the
  portrait, where it is hard to read, and a "WhatsApp · Verified" label.
- A trust line that asserts "Facebook & WhatsApp are verified".
- In the dark theme the outline action "Schedule a Meeting" has a dark
  border on a dark background.

### What the "after" set shows

- The statement is the block's heading and the name is no longer a heading.
- The verification wording is gone, in this strip and in the footer, until
  the owner approves it in the claim register (rows 59 and 60).
- The outline action has a visible border in the dark theme.
- The identity card is a base card with a raised portrait plane; the
  portrait lifts when the card is pointed at.

## Block 3 — Expertise

`before/` is the section at `27ac64c`; `after/` is the Block 3 commit. Each
image is the whole `#expertise` section, captured with the fixed page chrome
hidden.

| File | Viewport | Theme |
| --- | --- | --- |
| `block3-expertise-light-1440.png` | 1440 px wide | light |
| `block3-expertise-dark-390.png` | 390 px wide | dark |

### What the sets show

- The eight module cards, the four system pills, the title and the
  description are unchanged in content.
- In the "after" set the title is the section size and weight. Two card
  titles that fitted on one line at 16 px now wrap at the 17 px card-title
  size: "International Education Operations" and "AI Automation & Agentic
  Workflows".
- The card lift is a hover state and is not visible in a static capture. With
  the pointer on a card it rises 8 px and 28 px toward the viewer, its border
  turns blue, its icon turns to the orange gradient and the left signal line
  lights up.

## Block 4 — Work System

`before/` is the section at `1dfc80d`; `after/` is the Block 4 commit. Each
image is a whole section, captured with the fixed page chrome hidden.

| File | Section | Viewport | Theme |
| --- | --- | --- | --- |
| `block4-work-system-light-1440.png` | `#work-system` | 1440 px wide | light |
| `block4-work-system-dark-1440.png` | `#work-system` | 1440 px wide | dark |
| `block4-work-system-light-820.png` | `#work-system` | 820 px wide | light |
| `block4-work-system-dark-820.png` | `#work-system` | 820 px wide | dark |
| `block4-work-system-light-390.png` | `#work-system` | 390 px wide | light |
| `block4-work-system-dark-390.png` | `#work-system` | 390 px wide | dark |
| `block4-expertise-light-1440.png` | `#expertise` | 1440 px wide | light |
| `block4-expertise-dark-390.png` | `#expertise` | 390 px wide | dark |

`after/block4-work-system-light-1440-no-javascript.png` is the same section
loaded with JavaScript disabled: all eight stages and all eight panels are in
the server-rendered page.

### What the "before" set shows

- **1440:** a thin track with eight numbered tiles and the stage titles as
  small labels; the open tile is orange. One panel below it: a gradient
  summary on the left and four detail cells divided by hairlines on the
  right.
- **820 and 390:** the eight stages are pills that wrap (seven and one at
  820 px, three, three and two at 390 px) and the panel is a single column.
- **Dark theme:** the words "working systems" in the title start with the ink
  navy of the shared gradient and nearly vanish on the dark background.
- **Without JavaScript:** only the first stage's panel is in the page, and
  framer-motion renders it with `opacity: 0`, so the path has no detail.

### What the "after" set shows

- One path at every width: a row of eight stage cards from 1280 px, two rows
  of four from 768 px, and a vertical path below that. Every stage card shows
  its title and its output.
- The panel is a gradient summary slab with four cards layered over it:
  Objective, Output, Decision, Responsible role. The checkpoint stays in the
  slab.
- On a phone the open panel sits directly under its stage.
- In the dark theme the title's "working systems" uses the light blue ramp
  and is readable.
- Expertise: the two card titles that wrapped at 1440 px in Block 3
  ("International Education Operations" and "AI Automation & Agentic
  Workflows") are on one line. "University & Institutional Partnerships" is
  still on two lines.
- The depth is a state, so a static capture with reduced motion does not show
  it. With motion allowed, the open stage's card rises 8 px and 24 px toward
  the viewer and its number 4 px and 16 px; pointing at another card raises
  it 4 px and 12 px. The legs behind the open stage are blue and the leg from
  it to the next stage is orange.

### How they were taken

- Production build (`npm run build`), served by `server.js` on
  `http://127.0.0.1:3101`.
- Headless Chromium, `prefers-reduced-motion: reduce`, device scale factor 1.
- 1440 px: a 1440 × 1400 viewport with the whole section inside it. Chromium's
  beyond-viewport capture leaves the translucent section background unpainted
  below the viewport edge, which showed as a darker band at the bottom of the
  dark image.
- 820 and 390 px: an element screenshot of the section.
- Scripts: `tall-shots.mjs`, `section-shots.mjs` and `b4-nojs-shot.mjs` in
  the capture harness (not part of the repository).

## Block 9 — Gallery and recommendations

`before/` is the gallery at `778403b`, the last commit before the block.
`after/` is the Block 9 commit. The gallery captures are of `#gallery` with
the fixed page chrome hidden.

| File | State | Viewport | Theme | Pixels |
| --- | --- | --- | --- | --- |
| `block9-gallery-light-1440.png` | at rest, whole section | 1440 px wide | light | 1440 × 1356 |
| `block9-gallery-light-1440-no-javascript.png` | without JavaScript, whole section | 1440 px wide | light | 1440 × 1358 |
| `block9-gallery-hover-light-1440.png` | pointer on the second card | 1440 px wide | light | 390 × 501 |
| `block9-gallery-hover-dark-1440.png` | pointer on the second card | 1440 px wide | dark | 390 × 501 |
| `block9-gallery-focus-light-1440.png` | keyboard focus on the first card | 1440 px wide | light | 338 × 440 |
| `block9-gallery-touch-light-390-top.png` | phone, top of the section | 390 × 844 | light | 390 × 844 |
| `block9-gallery-touch-light-390-bottom.png` | phone, bottom of the section | 390 × 844 | light | 390 × 844 |
| `block9-gallery-touch-dark-390-top.png` | phone, top of the section | 390 × 844 | dark | 390 × 844 |
| `block9-recommendations-depth-fixture-light-1440.png` | pointer on the first card of a rendering fixture | 1440 px wide | light | 491 × 343 |

The "before" set has four files: `block9-gallery-light-1440.png`
(1440 × 1358), `block9-gallery-hover-light-1440.png` (386 × 488),
`block9-gallery-focus-light-1440.png` (338 × 440) and
`block9-gallery-touch-light-390.png` (390 × 1401).

### What the "before" set shows

- The caption, its gradient and the zoom hint are hidden on all seven
  cards, on a phone as well as on a desktop: nothing on a phone says what a
  photo is.
- The hover state shows the caption on a gradient over the photo with a
  larger shadow. There is no depth: the card's computed `transform` is
  `none` before and during the hover.
- Keyboard focus shows the orange ring and nothing else. The caption stays
  hidden.
- The "FILTER" label is light grey.

### What the "after" set shows

- At rest on a pointer device the photos, heading, description and filters
  are shown without captions: the caption is a hover and focus state.
- Hover: the second card is turned and lifted, its caption sits on its own
  plane above the photo, and a soft floor shadow shows under the card.
- Keyboard focus: the first card is flat, has the orange ring, and shows its
  caption, backing and zoom hint.
- Phone: all seven captions are shown with their backing and the zoom hint,
  with no hover. The two light captures cover the section from its top to its
  bottom.
- Without JavaScript: the heading, description, filters and all seven photos
  are in the page. No caption is shown.
- The "FILTER" label is darker.

### The recommendations fixture

`block9-recommendations-depth-fixture-light-1440.png` is not a screenshot of
the site's content. The recommendations section has no data on this
instance, so it is not rendered. The capture shows a fixture built from the
component's own class names and injected into the page for the check: a card
with the pointer on it, lifted and turned, with its quote mark raised off the
card. The fixture is not shipped and its text is not content.

### How they were taken

- Production build (`npm run build`), served by `server.js` on
  `http://127.0.0.1:3101`.
- Headless Chromium, device scale factor 1,
  `prefers-reduced-motion: no-preference`, so the hover capture shows the
  effect.
- At rest: the section's box clipped in a 1440 × 1400 viewport.
- Hover and focus: close-ups of one card in a 1440 × 1600 viewport, with
  40 px and 16 px of margin.
- Phone: `hasTouch` and `isMobile`, 390 × 844 viewport captures, not element
  captures. Chromium turns touch emulation off for a beyond-viewport capture,
  so a tall element capture shows the hover-capable state — captions hidden
  or fading — instead of the phone. The "before" phone capture is a tall
  element capture (390 × 1401); in that build the caption is hidden on touch
  as well, so it shows what a viewport capture would.
- Without JavaScript: the header and the floating controls are hidden by a
  style tag added to the served HTML, because a page with JavaScript
  disabled cannot have a style tag injected.
- Scripts: `block9-shots.cjs` and `rec-depth.cjs` in the capture harness
  (not part of the repository).

## Gridbox — the whole homepage (December 2026)

`before/` is the homepage and the seven link pages at `69ebd87`, the commit
before the link pages were reverted. `after/` is `d191683`, where the six
remaining homepage sections use the system. The measurements behind the set
are in `docs/audit/GRIDBOX-HOMEPAGE-2026-12.md`.

| File | What | Viewport | Theme |
| --- | --- | --- | --- |
| `gridbox-{alo-labs,social-hub,faq,verification,newsletter,contact}-light-1440.jpg` | the whole section | 1440 px wide | light |
| `gridbox-…-light-768.jpg` | the whole section | 768 px wide | light |
| `gridbox-…-light-390.jpg` | the whole section | 390 px wide | light |
| `gridbox-…-dark-1440.jpg` (after only) | the whole section | 1440 px wide | dark |
| `gridbox-…-dark-390.jpg` (after only) | the whole section | 390 px wide | dark |
| `gridbox-page-{impact,projects,insights,case-studies,work-with-me,ecosystem,about}-light-1440.jpg` | the whole page | 1440 px wide | light |

### What the "before" set shows

- **FAQ:** chips and the result count without a border, 12 px between the
  rows, 15 px questions.
- **Verification:** four status palettes (emerald, amber, blue, orange) on
  gradient tiles, gradient claim titles, and evidence, reviewer and date as
  icon rows.
- **Newsletter:** four edition cards in a flex row, the month in orange.
- **ALO Labs:** neutral pipeline steps, agent cards with the name beside the
  icon, and an amber status style that no agent uses.
- **Social Hub:** cards with the label beside the icon.
- **Contact:** 12 px between the tiles, 12 px radius on the tiles and the
  consent rows.
- **Link pages:** the seven pages carry the Gridbox boxes.

### What the "after" set shows

- **FAQ:** bordered chips and count, 16 px between the rows, 16 px questions,
  the card shadow on every row.
- **Verification:** one tone per status on plain tone tiles, plain ink claim
  titles, the evidence as a bit box and the reviewer and date as field rows
  in the footer; the rows of the three cards in a row start at the same
  height.
- **Newsletter:** the four editions as a four-column grid whose month, title,
  preview and action rows line up; below 1024 px the same horizontal strip.
- **ALO Labs:** blue tone steps with the orange human-approval gate, agent
  cards with the icon and status in the head row and the name and description
  below.
- **Social Hub:** the icon and badge in the head row, the label, handle and
  tagline below; the rows of the four cards in a row line up.
- **Contact:** 16 px between the tiles, 16 px radius, tone boxes on the tiles,
  chips, consent rows and the consent note.
- **Link pages:** the seven pages are back at their `978c757` source.

### How they were taken

- Production build (`npm run build`), served by `server.js` on
  `http://127.0.0.1:3101`. Before: build `7hpR3d5x3yzP83hyHqtow`; after: build
  `NJa3rKg4qvooCu1TIftRX`.
- Headless Chromium, device scale factor 1,
  `prefers-reduced-motion: no-preference`.
- Sections: element screenshots taken after scrolling the page once from top
  to bottom, so the in-view animations have run, with the fixed page chrome
  hidden.
- Link pages: full-page screenshots.
- Dark theme: `localStorage.theme` set to `dark` before load; `html.dark`
  confirmed on the page.
- JPEG, quality 90.
- Scripts: `gridbox-shots.cjs` and `gb-dark-shots.cjs` in the capture harness
  (not part of the repository).
