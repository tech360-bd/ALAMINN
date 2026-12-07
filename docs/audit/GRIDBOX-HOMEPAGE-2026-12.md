# Gridbox on the whole homepage

**Date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Result:** the Gridbox system is on the 11 homepage sections that already had
it and on the 6 remaining ones, and on no other page. Nothing is pushed, merged or deployed; the instance measured is a local
preview, not production.

## 1. What the Owner asked for

"Use the new Gridbox system across the complete Homepage only."

1. Keep the Gridbox changes on the 11 homepage sections that already had it.
2. Revert the Gridbox changes on the 7 link pages.
3. Apply the same system to FAQ, Verification, Newsletter, ALO Labs, Social Hub
   and Contact.
4. Preserve the 15-block homepage, its content, links, functionality, SEO
   metadata and responsive behaviour.
5. Keep card spacing, typography, radius, grid proportions, visual hierarchy
   and responsive behaviour consistent across the homepage.
6. Do not redesign the 7 link pages beyond the revert.

## 2. Commits

| Commit | What | Files |
| --- | --- | --- |
| `dd52ac9` | `revert(gridbox)`: the 7 link pages back at their `978c757` source | 7 |
| `d191683` | `feat(gridbox)`: the 6 remaining homepage sections, the dark-surface tones, `gb-card--2`, the unit test | 9 |
| `ce6060c` | `docs(gridbox)`: 62 before/after screenshots, this document, the screenshots README | 64 |

Both code commits are local. The earlier Gridbox commit `a3991d5` (the system
and the first 11 sections) is unchanged.

## 3. The link pages

`/impact`, `/projects`, `/insights`, `/case-studies`, `/work-with-me`,
`/ecosystem` and `/about` are byte-identical to `978c757`:
`git diff 978c757 -- src/app` over the seven files is empty. Only `a3991d5`
touched them. The CSS added since `978c757` is scoped to `.gb-*` classes,
which these pages no longer use, and to the dark-theme gradient heading, so
their light-theme rendering is the `978c757` rendering.

A unit test now guards the scope: no `.tsx` file under `src/app` may import
`gridbox`.

## 4. What changed in the six sections

The system is the one in `src/components/site/gridbox.tsx`: four tones
(challenge orange, solution blue, outcome emerald, meta ink), one label style,
16 px between cards, 16 px card radius, and `.gb-card--N` sharing the card's
rows with the grid so the rows of cards in a row start at the same height.

| Section | Change |
| --- | --- |
| FAQ | Category chips, result-count badge, icon tiles and the trust strip use the system. Rows use the 16 px gap, the card shadow and the 16 px card-title size. |
| Verification | One tone per status replaces four ad-hoc palettes; pending moves from amber to the neutral meta tone, its icon and label keep it distinct. The summary tiles are tone boxes. The evidence is a bit box; reviewer and date are field rows in the card footer. The claim title is plain ink, like every other card title. |
| Newsletter | The four editions are a four-column grid whose month, title, preview and action rows line up; below 1024 px it is the same horizontal strip as before. |
| ALO Labs | The eight pipeline steps and the six agent cards use the tone boxes; agent cards use the head / title / body rows. |
| Social Hub | The eight link cards use the head / title / body rows and the outcome pill for the verified badge. |
| Contact | Inquiry tiles, channel chips, consent rows, the consent note and the reference panel use the tone boxes. |

`gridbox.tsx` gained the same four tones for a surface that is dark in both
themes (ALO Labs, Social Hub, Newsletter, Contact), where the `dark:`
variants do not apply in the light theme, and a `surface` prop on `BitBox`
and `FieldRow`. `globals.css` gained `gb-card--2` for a two-row card.

## 5. What did not change

A static comparison of every `href`, `id`, `aria-*`, `data-*` and form
attribute and of every JSX text node, before and after, is identical for all
six files. The three labels that moved from a prop into JSX text (Evidence,
Reviewer, Verified) are the same words.

Checked in the browser: the Verification JSON-LD `ItemList` has its 10
entries; the FAQ search, category chips, single-open accordion, Enter key and
`/` shortcut work; both forms post the same fields to the same endpoints; all
eight Social Hub links and their `rel` are unchanged.

## 6. Measurements

Instance: production build `NJa3rKg4qvooCu1TIftRX` served by
`.next/standalone/server.js` on `http://127.0.0.1:3101`. Headless Chromium
159.0.8154.6, device scale factor 1, `prefers-reduced-motion: no-preference`.

### 6.1 Alignment

For every `.gb-grid` on `/`, the difference between the tops of the n-th row
of the cards in a row of cards, and the difference between the card heights:

| Viewport | Rows of 2+ cards | Rows with drift | Largest row drift | Largest card-height difference |
| --- | --- | --- | --- | --- |
| 1440 × 900 | 30 | 0 | 0 px | 0 px |
| 768 × 1024 | 42 | 0 | 0 px | 0 px |
| 390 × 844 | 15 | 0 | 0 px | 0 px |

### 6.2 Overflow

Horizontal overflow of the document is 0 px at 1440, 768 and 390 on `/` and at
1440 on each of the 7 link pages, in both themes on `/`.

### 6.3 Functionality

40 checks per viewport, 120 of 120 pass: 9 FAQ, 8 Verification, 2 Newsletter,
10 Contact, 4 ALO Labs, 5 Social Hub, and no page error or horizontal overflow.
The two form posts were intercepted, so nothing was stored.

### 6.4 Contrast of the new colour pairs

Lowest ratio per section, WCAG 2.x, measured against the rendered page.

| Section | Light | Dark | Requirement |
| --- | --- | --- | --- |
| Verification | 4.75:1 | 5.49:1 | 4.5:1 |
| FAQ | 4.97:1 | 6.60:1 | 4.5:1 |
| ALO Labs | 8.30:1 | 10.62:1 | 4.5:1 |
| Social Hub | 8.18:1 | 8.18:1 | 4.5:1 |
| Newsletter | 8.15:1 | 8.15:1 | 4.5:1 |
| Contact | 9.90:1 | 9.90:1 | 4.5:1 |

Social Hub was measured by pixel sampling, because its navy panel is an
absolutely positioned sibling that a computed-style walk cannot see. The
Contact states that need a click (selected tile, consent rows) were
pixel-sampled too: 9.31:1 or higher.

One item fails and was not changed: the active filter chip of FAQ and
Verification is white on `orange-600`, 3.23:1. It is the site's existing
active-pill colour and the same open question as Block 9 item D2.

### 6.5 Gates at `d191683`

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | 0 errors |
| `npm run lint` | 0 errors, 40 pre-existing `react-hooks/set-state-in-effect` warnings |
| `npm run test:unit` | 136 files, 1,390 tests pass |
| `npm run build` | 376 of 376 pages |
| `npx playwright test` | 130 passed, 4 skipped |

## 7. Open items, not changed

- **Case Studies, card 03:** at 1440 the "ROLE" label sat 20 px lower than in
  cards 01 and 02, because its challenge text wraps to four lines and the five
  field rows inside the card were a plain stack, not a subgrid. **Fixed in the
  final check:** every field is its own row of the card's subgrid
  (`gb-card--9`, `gb-card--10` with a cover picture), so the five labels start
  at the same height in all three cards.
- **Active filter chip:** 3.23:1, see §6.4. Owner decision, unchanged.
- **Dark `#expertise`:** a translucent rectangle behind the navigation action
  in the dark theme; cause unknown. **Explained in the final check:** it is the
  sticky header, which a section capture taken at the top of the section
  includes. With the header hidden the section shows no rectangle.

Fixed in the final check as well: the ALO Labs pipeline connectors were the
text "→", which the font on the page does not have, so they drew an empty box
between the step cards. They are icons now.

## 8. Screenshots

`docs/screenshots/homepage/before/gridbox-*.jpg` (25 files) is the homepage
and the 7 link pages at `69ebd87`, the commit before the revert.
`docs/screenshots/homepage/after/gridbox-*.jpg` (37 files) is `d191683`. The
README in that folder lists the files and how they were taken.
