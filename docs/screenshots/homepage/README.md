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
