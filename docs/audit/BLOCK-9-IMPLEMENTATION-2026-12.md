# Block 9 — implementation record

**Date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Base:** `6f1b3ae` · **Status:** implemented and verified against a local
production preview. Nothing is pushed. This document records what was built;
`BLOCK-9-TEST-RESULTS-2026-12.md` records the measurements. Neither is Owner
acceptance.

## 1. Scope

Block 9 — "Proof — gallery and recommendations", `docs/HOMEPAGE-REDESIGN.md`
§2 row 9: section 9 `PhotoGallery` (`id="gallery"`) and section 10
`LinkedInRecommendations` (`id="recommendations"`).

The block gives the two sections one depth language. It does not change
their content, claims, URLs, ids, data sources, the lightbox or the backend.

## 2. Files

| File | Change |
| --- | --- |
| `src/components/site/sections/photo-gallery.tsx` | Rebuilt markup: `pg-*` class names, no framer-motion, the caption backing and the glare are CSS pseudo-elements |
| `src/components/site/lightbox.tsx` | `LightboxZoomHint` takes an optional `className`; the opacity class is no longer baked into it |
| `src/components/site/sections/linkedin-recommendations.tsx` | Class names only: `rec-grid`, `rec-card`, `rec-card__mark`, `rec-card__avatar`, `rec-panel`, `rec-panel__icon` |
| `src/app/globals.css` | The Block 9 depth language, before the no-JavaScript layer |
| `tests/unit/block-9-proof.test.ts` | New — 18 tests |
| `tests/e2e/homepage-gallery.spec.ts` | New — 8 tests, run in both Playwright projects |
| `docs/screenshots/homepage/` | 4 "before" and 9 "after" PNGs, and the README |
| `docs/HOMEPAGE-REDESIGN.md` | Ledger entry and progress table |
| `docs/audit/BLOCK-9-IMPLEMENTATION-2026-12.md`, `docs/audit/BLOCK-9-TEST-RESULTS-2026-12.md` | New |

No API route, database, authentication or security file is touched, and no
dependency changed.

## 3. Kept

Gallery:

- `id="gallery"`, the eyebrow "Photo Gallery", the heading "Workspace,
  projects & moments" and the description.
- The five filters (All, Portrait, Workspace, Project, Event) with
  `aria-pressed`, their order and their colours.
- `GALLERY_ITEMS` unchanged: seven photos, their alt texts, captions,
  categories and spans, and the `sizes` attribute.
- The lightbox: dialog, keyboard navigation, zoom and captions.
- The card's border, radius, background, `shadow-soft` and focus-ring
  classes.

Recommendations:

- Everything: the data source, the conditions (`if (!hasItems && !hasProfile)
  return null;`), every string, the consent notice and both link targets.

## 4. Changed

Gallery:

- **Reveal.** framer-motion `whileInView` is gone from the eyebrow, heading,
  description and cards. The first three use the site's `rise-in` class; the
  cards use `pg-rise`, which is the `hero-rise` keyframes for 700 ms with a
  stagger of 70 ms per column (it was 50 ms).
- **Hover.** `hover:-translate-y-1 hover:shadow-lg` (a flat lift) is replaced
  by the 3D hover of §5.
- **Caption backing.** It was a `<span>` with
  `bg-gradient-to-t from-ink-950/70`; it is now the photo plane's `::before`
  with four stops (0.92, 0.76, 0.32, 0 of `rgb(7 17 31)`).
- **Caption.** It was revealed by hover only. It is now also revealed by
  keyboard focus, and it is always shown where there is no hover (touch, pen).
- **Zoom hint.** Its opacity is owned by the card's CSS.
- **Clipping.** `overflow-hidden` moved from the card to the photo plane, so
  the card can raise its own layers.
- **Heading id.** `id="gallery-heading"` was missing: the section's
  `aria-labelledby="gallery-heading"` pointed at nothing. The heading now has
  the id.
- **Filter label.** "FILTER" was `text-ink-400`, 2.58:1 on the light
  background — the same ratio as the field labels in Block 4 (D2). It is now
  `text-ink-500 dark:text-ink-300`: 4.97:1 in the light theme, 7.54:1 in the
  dark theme. This is the fix proposed for D2, applied to this one label.

Recommendations:

- **Hover.** `hover:-translate-y-0.5 hover:shadow-card` is replaced by the 3D
  hover of §5. `overflow-hidden` is removed from the card so the quote mark
  and the avatar can rise off its plane.

## 5. The depth language

All of it is CSS in `src/app/globals.css`. Every 3D transform that takes effect, the
perspective and the 3D rendering context sit inside
`@media (hover: hover) and (prefers-reduced-motion: no-preference)`. Outside
that query nothing has depth. The one `translateZ` declared outside it, on
the gallery's floor shadow, is inert because the card is not a 3D context
there, and that shadow stays at `opacity: 0` and never appears.

| Element | Rest | Pointer over it, motion allowed |
| --- | --- | --- |
| Gallery grid | no perspective | `perspective: 1600px` |
| Gallery card | flat, 2D stacking context | `translate3d(0, -0.5rem, 2rem) rotateX(-2.5deg) rotateY(-4.5deg)`, `transform-style: preserve-3d` |
| Photo | scale 1 | scale 1.05 |
| Caption | on the photo plane | `translateZ(1.25rem)` |
| Glare | opacity 0 | a 112° white band sweeps across in 700 ms |
| Floor shadow | opacity 0 | `translateZ(-2.5rem)`, blurred, opacity 1 |
| Card shadow | `shadow-soft` | `0 1.75rem 3rem -1.25rem rgb(7 17 31 / 0.45)`; dark: `rgb(0 0 0 / 0.6)` |
| Recommendation grid | no perspective | `perspective: 1600px` |
| Recommendation card | flat | `translate3d(0, -0.375rem, 1.5rem) rotateX(-2deg) rotateY(-3.5deg)` |
| Quote mark, avatar | on the card plane | `translateZ(2rem)`, `translateZ(1.25rem)` |
| LinkedIn panel | flat | `translate3d(0, -0.25rem, 0)`, `perspective: 1000px`, icon `translateZ(1.5rem)` |

The hover shadow is composed with Tailwind's `--tw-ring-*` variables, so a
card that is both hovered and focused keeps its focus ring. Keyboard focus
itself never moves a card and never writes its `box-shadow`.

### Behaviour by input

| Input | Card | Caption, backing, zoom hint |
| --- | --- | --- |
| Touch or pen (no hover) | flat, no 3D context | always shown |
| Pointer, motion allowed, at rest | flat | hidden |
| Pointer, motion allowed, hover | lifts and turns | shown; caption 20 px above the photo |
| Pointer, reduced motion, hover | flat | shown |
| Keyboard focus, pointer device | flat, focus ring | shown |
| Keyboard focus, touch device | flat, focus ring | shown (always) |

## 6. Defect found and fixed while verifying

The first draft painted the caption backing **behind the photo**. The photo
is absolutely positioned and the backing's pseudo-element came before it in
tree order, so the white caption text had no backing in any state: on touch
it sat directly on the photograph.

It was found by painting the backing a flat colour and counting the pixels
that reached the screen: 0 to 1 % in the four states measured. The fix is an explicit order
inside the photo plane — the plane is its own stacking context
(`isolation: isolate`), the photo is `z-index: 0`, the backing `z-index: 1`
and the glare `z-index: 2`. After the fix the same probe covers 90–96 % of
the caption in all four states, and it covers 0–1 % when the old order is
re-injected. The end-to-end test now asserts this with pixels.

## 7. Accessibility

- The cards are buttons with their alt text, caption and category; the
  lightbox is unchanged.
- Keyboard: Tab reaches every card; the focused card shows its caption,
  backing and zoom hint, and stays flat. The ring is the global 2 px orange
  outline plus Tailwind's ring; it survives a hover.
- Contrast: the rendered contrast of every caption line against the
  brightest pixel under its glyphs is 4.86:1 or more in the light and dark
  themes, in the touch, hover, reduced-motion hover and focus states. The
  category label (10 px bold, orange) has the least margin; the caption
  text (white) is 7.75:1 or more.
- Reduced motion: no perspective, no 3D context, no reveal animation, no
  transform; the caption is still shown on hover and on focus.
- Without JavaScript: the heading, description, filters and all seven photos
  are in the server HTML; the reveal is a CSS animation.

## 8. Decisions and observations

| ID | Item | Status |
| --- | --- | --- |
| D1 | The eyebrow "Photo Gallery" is `text-orange-700` on `bg-orange-50`: 4.04:1 in the light theme (needs 4.5:1); 8.24:1 in the dark theme. Inherited, unchanged. `text-orange-800` gives 6.26:1 — the same fix as Block 4 D1. | Owner decision |
| D2 | The active filter pill is white on `bg-orange-600`: 3.23:1 in both themes (needs 4.5:1). Inherited, unchanged. `bg-orange-700` gives 4.28:1, which is still short; `bg-orange-800` gives 6.63:1 but changes the brand orange of the selected filter. | Owner decision |
| D3 | On a pointer device the caption is still hidden at rest and revealed by hover or focus. If "readable without hover" is meant literally for pointer devices too, the base rule becomes `opacity: 1` for the caption and its backing; the 3D hover is unaffected. | Owner decision |
| D4 | The recommendations section has no data on this instance, so it is not rendered. Its depth rules were checked in a browser with a rendering fixture (§9 of the test results); the fixture is not published content. | Recorded |
| D5 | A tall element screenshot in a touch context is not evidence of the touch rendering: Chromium turns touch emulation off for a beyond-viewport capture, so `(hover: hover)` matches during the capture and the captions are hidden or fading. Every touch capture in this block is a viewport capture. | Recorded |
| D6 | The gallery no longer imports framer-motion; the lightbox still does, so the library stays in the homepage's JavaScript. No before/after page-weight figure is claimed: the baseline number on record (719,366 B) is the size of the saved document, not a network measurement. | Recorded |

## 9. Limitations

- The instance measured is a local production preview on
  `http://127.0.0.1:3101`, not production.
- Chromium only, headless. No assistive technology was used; the keyboard
  checks are DOM and pixel checks.
- The recommendations section is not rendered on this instance; see D4.
- Logs, probe captures and the measurement scripts are session files under
  `/tmp/r9/` and are not in the repository. The numbers they produced are in
  `BLOCK-9-TEST-RESULTS-2026-12.md`.
- The work is on `arena/17805a57-alaminn`. The branch name
  `feature/homepage-block-9-3d-gallery` was requested for this block; this
  session can only work on its own branch, so the commit is on the session
  branch under the message
  `feat(homepage): add accessible CSS-only 3D gallery styling`.
