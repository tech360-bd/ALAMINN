# Block 4 — final acceptance audit

**Audit date:** 2026-12-05 (sandbox clock) · **Branch:** `arena/17805a57-alaminn` ·
**Result:** all mandatory criteria pass; two inherited light-theme contrast
deviations and three observations are recorded for the Owner's decision.
This document is a recommendation for Owner acceptance. It is not Owner
acceptance, and the instance measured is a local preview, not production.

## 1. What was audited

| Item | Value |
| --- | --- |
| Block | 4 — Method (Work System), `docs/HOMEPAGE-REDESIGN.md` §2 row 4 and §5 ledger |
| Block commit | `334237968377e931ded7a98c5d494e44d34f31a1` — "feat(homepage): work system as one eight-stage path"; 24 files, 907 insertions, 132 deletions |
| Re-verified at | `778403b`, the tip of the branch; working tree clean |
| Block 4 files changed after the block commit | none — `git log 3342379..HEAD` over `work-system.tsx`, `expertise.tsx`, `globals.css`, the two test files and `docs/screenshots/homepage/` is empty |
| Instance under test | production build served by `.next/standalone/server.js` on `http://127.0.0.1:3101` |

The audit is read-only. No Block 4 file was modified.

## 2. Acceptance criteria

### 2.1 Mandatory criteria

The mandatory criteria are the six verification gates of §4 and the
preservation rules of §3 that leave no room for judgement: content, claims,
backend, responsive behaviour and the accessibility basics.

| ID | Criterion | Source | Result |
| --- | --- | --- | --- |
| M1 | `npm run typecheck` reports no type error | §4 | Pass |
| M2 | `npm run lint` reports 0 errors | §4 | Pass — 0 errors, 40 pre-existing warnings |
| M3 | `npm run test:unit` passes | §4 | Pass — 133 files, 1,358 tests |
| M4 | `npm run build` completes | §4 | Pass — 376 of 376 pages |
| M5 | `npx playwright test` has no failure | §4 | Pass — 112 passed, 4 skipped |
| M6 | Screenshots are stored in `docs/screenshots/homepage/` | §4 | Pass for the block's sections — 17 PNGs; see D7 for the hero wording |
| M7 | Every "Kept" item of the ledger is present; no claim was added, removed or reworded; the four withdrawn claims are absent | §3.1, §3.2 | Pass |
| M8 | No API route, database, authentication or security file is in the block commit; no dependency changed | §3.9, §3.4 | Pass |
| M9 | No horizontal overflow at 360, 390, 768, 1024 and 1440 px | §3.8 | Pass — also at 1280 px |
| M10 | Keyboard-operable with visible focus; one H1; complete without JavaScript | §3.7 | Pass |

### 2.2 Conformance with the rules of §3

| Rule | Finding |
| --- | --- |
| 1 Content is preserved | Met — §4.4 |
| 2 Claims | Met — "Trusted Executive Platform", "8 nodes", "Signals Active" and "AI Governed" do not occur in `work-system.tsx`, `expertise.tsx` or `site-data.ts` |
| 3 One promise per screen | Met — one H1 on the page at every width, one H2 in the block, the hero is untouched |
| 4 3D is CSS-only | Met for the block's scene — depth is plain CSS, there is no client animation library, the section is complete without JavaScript, and it is flat for touch and for reduced motion. See D3 for the shared eyebrow dot |
| 5 Theme | Both themes render. 60 of 64 measured text/background pairs meet WCAG AA; the 4 that do not are in the light theme and are inherited from the pre-block markup — D1, D2 |
| 6 Identity | Met — existing tokens only; the block's CSS adds no design token; `rounded-2xl` cards and the shared shadows are used |
| 7 Accessibility | Controls, focus ring, skip link and the `<main>` landmark are verified. Partial — the two sections have no accessible name, so they are not landmarks — D6 |
| 8 Responsive | Met — M9 |
| 9 Backend | Met — M8 |

## 3. Files inspected

| File | What was checked |
| --- | --- |
| `docs/HOMEPAGE-REDESIGN.md` | §2 map, §3 rules, §4 gates, §5 Block 4 ledger, §6 progress |
| `docs/CLAIM_REGISTER.md` | rows 3, 7 and 58 — the withdrawn claims |
| `docs/screenshots/homepage/README.md` and 17 PNGs | which captures belong to Block 4, their viewports and themes |
| `src/components/site/sections/work-system.tsx` | read in full (251 lines) |
| `src/components/site/sections/expertise.tsx` | the block's 19-line diff and the card-title CSS |
| `src/components/site/sections/section-primitives.tsx` | `SectionWrap` and `SectionHeading` |
| `src/components/site/site-chrome.tsx` | skip link and floating controls |
| `src/lib/site-data.ts` | `WORK_STAGES` (8 stages) and `EXPERTISE_MODULES`; not touched by the block commit |
| `src/app/globals.css` | the `.ws*` rules, `.depth-grid`, the reduced-motion and no-JavaScript layers, and the block's CSS diff |
| `tests/unit/work-system.test.ts` | 89 lines, 7 tests |
| `tests/e2e/homepage-work-system.spec.ts` | 301 lines, 6 tests, one of them under `without JavaScript` |
| `package.json`, `package-lock.json` | dependency diff across the block range |
| Git history | `git show --stat 3342379`; `git log 3342379..HEAD -- <block paths>`; `git diff 15f3080^ 3342379 -- package.json package-lock.json`; the `27ac64c` versions of the two components for the content comparison |

## 4. Evidence

### 4.1 Gates re-run at `778403b`

| Gate | Command | Result |
| --- | --- | --- |
| Types | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0 — 0 errors, 40 warnings |
| Unit tests | `npm run test:unit` | exit 0 — 133 files, 1,358 tests |
| Unit tests, Block 4 file | `npx vitest run tests/unit/work-system.test.ts` | 7 passed |
| Production build | `npm run build`, no server running | exit 0 — 376 of 376 pages, BUILD_ID `sh1tJc2ZrAUKjgaZQc6gt` |
| End-to-end | `npx playwright test` | exit 0 — 112 passed, 4 skipped, 0 failed, 3.2 min |
| End-to-end, Block 4 file | `npx playwright test tests/e2e/homepage-work-system.spec.ts` | 12 passed — 6 tests in each of `desktop-1440` and `mobile-390` |

The ledger's own record at `3342379` is: typecheck clean; lint 0 errors and
40 warnings; 129 files and 1,281 unit tests; 376 of 376 pages; 68 end-to-end
tests passed and 4 skipped; all eight stages and panels visible without
JavaScript. The larger numbers at `778403b` come from tests that later
commits added; the Block 4 files are byte-identical to the block commit.

The build used `NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3101`, which is right
for a local instance and is not the production value.

### 4.2 Browser measurements

Headless Chromium against the production build, light theme, motion allowed,
Inter loaded. Fresh pages, one per width.

| Width | `#work-system` (w × h) | Overflow | Stages | Panels open / hidden | H1 |
| --- | --- | --- | --- | --- | --- |
| 1440 | 1440 × 776 | 0 | 8 | 1 / 7 | 1 |
| 1280 | 1280 × 772 | 0 | 8 | 1 / 7 | 1 |
| 1024 | 1024 × 925 | 0 | 8 | 1 / 7 | 1 |
| 768 | 768 × 1035 | 0 | 8 | 1 / 7 | 1 |
| 390 | 390 × 1562 | 0 | 8 | 1 / 7 | 1 |
| 360 | 360 × 1585 | 0 | 8 | 1 / 7 | 1 |

At every width:

- The open stage is "Understand" with `aria-expanded="true"` and
  `aria-controls="ws-panel-understand"`; the other seven panels carry `hidden`.
- Arrow Right moves to "Diagnose", End to "Scale", Home to "Understand";
  clicking the third stage opens "Structure".
- The focused stage button matches `:focus-visible` and shows
  `solid 2px rgb(242, 97, 19)` with a 2 px offset.
- `#expertise` has 8 cards; the first opens the modal "Operations & Business
  Systems", which closes with Escape.
- There is no page error. There is one console error, the 401 of D4.

Stage titles and stage outputs are on one line at every width from 360 to
1440 px. The single row of eight stages starts at 1280 px; 1024 px shows two
rows of four.

### 4.3 Motion

| Context | Open stage card | Idle stage card, hovered | Open stage number |
| --- | --- | --- | --- |
| 1440 px, motion allowed | `matrix3d(… 0, -8, 24, 1)` | `matrix3d(… 0, -4, 12, 1)` | `matrix3d(… 0, -4, 16, 1)` |
| 1440 px, reduced motion | `none` | `none` | `none` |
| 390 px, motion allowed | `none` | `none` | `none` |

### 4.4 Content preservation

- `src/lib/site-data.ts` is not in the block commit, so `WORK_STAGES` and
  `EXPERTISE_MODULES` are byte-identical.
- The published text of `work-system.tsx` and `expertise.tsx` was compared
  between `27ac64c` (before the block) and `3342379` with the TypeScript
  parser: every JSX text node and every string literal that is not a class
  name, import specifier or state value is identical. The differences are
  class strings, the `--ws-i` and `--ws-order` custom properties, the key
  names `Home` and `End`, the `is-active`, `is-done`, `leg-done` and
  `leg-current` state classes, and one inline gradient that the block replaced
  with CSS.
- The unit test asserts the eight stages, a panel per stage, every stage's
  six fields, the "Stage NN / 08" label, the four detail labels and the
  checkpoint label.

### 4.5 Contrast

Computed styles at 1440 and 390 px, light and dark. A gradient background is
evaluated at the measured position of the text inside the gradient box;
gradient text is reported as its worst stop. AA needs 4.5:1 for normal text
and 3:1 for large text.

| Element | Size / weight | AA needs | Light 1440 | Light 390 | Dark 1440 | Dark 390 |
| --- | --- | --- | --- | --- | --- | --- |
| `h2` | 34 px / 700 | 3:1 | 18.94:1 | 18.94:1 | 15.14:1 | 15.14:1 |
| `.ws-accent` (gradient text) | 34 px / 700 | 3:1 | 4.34:1 | 4.34:1 | 3.72:1 | 3.72:1 |
| description `p` | 16 px / 400 | 4.5:1 | 7.69:1 | 7.69:1 | 6.27:1 | 6.27:1 |
| `.ws-node.is-active .ws-node__title` | 13 px / 600 | 4.5:1 | **4.28:1** | **4.10:1** | 10.07:1 | 9.34:1 |
| `.ws-node:not(.is-active) .ws-node__title` | 13 px / 600 | 4.5:1 | 10.46:1 | 10.46:1 | 6.89:1 | 6.27:1 |
| `.ws-node__output` | 12 px / 400 | 4.5:1 | 4.97:1 | 4.76:1 | 8.29:1 | 7.69:1 |
| `.ws-node:not(.is-active) .ws-node__badge` | 16 px / 800 | 4.5:1 | 4.97:1 | 4.97:1 | 7.54:1 | 7.54:1 |
| `.ws-summary .eyebrow` | 11.52 px / 600 | 4.5:1 | 4.97:1 | 4.84:1 | 4.97:1 | 4.84:1 |
| `.ws-summary h3` | 30 px / 800 | 3:1 | 7.82:1 | 7.33:1 | 7.82:1 | 7.33:1 |
| `.ws-summary p` | 14 px / 400 | 4.5:1 | 5.99:1 | 5.35:1 | 5.99:1 | 5.35:1 |
| `.ws-summary .inline-flex` (checkpoint) | 12 px / 500 | 4.5:1 | 6.14:1 | 4.66:1 | 8.41:1 | 6.26:1 |
| `.ws-field dt span:last-child` (label) | 11 px / 600 | 4.5:1 | **2.58:1** | **2.58:1** | 7.54:1 | 7.54:1 |
| `.ws-field dd` | 16 px / 700 | 4.5:1 | 17.75:1 | 17.75:1 | 14.12:1 | 14.12:1 |
| `.ws-field dt span:first-child` (icon) | 16 px / 400 | 4.5:1 | 7.92:1 | 7.92:1 | 6.60:1 | 6.60:1 |
| `#expertise h2` | 34 px / 700 | 3:1 | 18.44:1 | 18.44:1 | 14.13:1 | 14.13:1 |
| `#expertise .x-card__title` | 16 px / 600 | 4.5:1 | 17.75:1 | 17.75:1 | 14.12:1 | 14.12:1 |

### 4.6 Without JavaScript

| Width | Stages visible | Panels visible | Heading visible | Expertise cards visible | Overflow |
| --- | --- | --- | --- | --- | --- |
| 1440 | 8 | 8 | 1 | 8 | 0 |
| 390 | 8 | 8 | 1 | 8 | 0 |

### 4.7 Screenshots

The block commit stores 8 `before/` and 9 `after/` PNGs: the work system at
1440, 820 and 390 px in light and dark, one 1440 px capture without
JavaScript, and the expertise grid at 1440 px light and 390 px dark. The
fresh captures of this audit are session files and are not committed; the
numbers they produced are in §4.2 to §4.6.

## 5. Defects and observations

**D1 — Light theme: the open stage's title is below WCAG AA.** `text-orange-700`
(#D84A06) on the white stage card measures 4.28:1 at 13 px and 4.10:1 at
14 px, against 4.5:1. The same class pair is in the pre-block file, so the
block inherited it. The dark theme passes at 10.07:1. Fix: `text-orange-800`
(#A53800), about 6.6:1 on white. Not applied — this audit does not modify
Block 4.

**D2 — Light theme: the four detail labels are below WCAG AA.** "Objective",
"Output", "Decision" and "Responsible role" use `text-ink-400` (#98A2B3) on
the white field card: 2.58:1 at 11 px, against 4.5:1. Also inherited from the
pre-block file. The dark theme passes at 7.54:1. Fix: `text-ink-500`
(#667085), 4.97:1 on white. Not applied.

**D3 — The shared eyebrow dot pulses without a pause control.** `.node-active`
in `SectionHeading` runs a 2.4 s infinite animation. It stops under
`prefers-reduced-motion`, but it has no pause control and does not pause
off-screen, which a literal reading of §3.4 asks of every animated scene. The
dot is an empty decorative span in a primitive that predates the redesign and
is used by several sections; the block's own scene has no continuous
animation. Owner decision.

**D4 — A 401 on every public page load.** `GET /api/v1/auth/session` answers
401 for anonymous visitors, which the browser logs as one console error. It
is site-wide and pre-existing; it is not a Block 4 defect.

**D5 — Expertise card titles wrap at some widths.** At 1440 px "University &
Institutional Partnerships" is on two lines, as the ledger records. It also
wraps at 360 px; at 1280 px four titles wrap and at 1024 px all eight do.
The two titles the block fixed are on one line at 1440 px.

**D6 — The sections are not landmarks.** `#work-system` and `#expertise` are
`<section>` elements without an accessible name: `SectionWrap` sets no
`aria-labelledby` and the `SectionHeading` h2 has no id. §3.7 is met at page
level — `<main id="main-content">` and the skip link — but not at section
level. The fix is in the shared primitive and touches every section. Owner
decision.

**D7 — Screenshot gate wording.** §4 asks for the hero viewport at 1440, 768
and 390 px, light and dark, after each block. The block stored section
captures instead; the hero captures from Block 1 are still in the folder and
the hero is unchanged by Block 4. `after/hero-light-1440.png` and
`after/block2-identity-strip-light-1440.png` were captured without the Inter
web font, a documentation defect in the Block 1 and 2 evidence that was
established earlier in this session. It is on the list of Owner decisions.

**D8 — Capture limitation without JavaScript.** The capture script cannot
hide the sticky header or the floating controls when scripting is off, so the
no-JavaScript screenshots of this audit show the static page header. The
counts in §4.6 are not affected. The unexplained bar over the third card in
the Block 3 package was not re-examined here.

## 6. Limitations

1. The instance is a local preview. Nothing in this audit is production
   verification, and a production build with the real
   `NEXT_PUBLIC_SITE_URL` has not been made.
2. Contrast was measured for 16 elements in four contexts. It is not a
   full-page audit: the expertise card body, the detail modal and every other
   section were not measured.
3. No assistive technology was available. ARIA state was read from the DOM.
4. Chromium only. Touch was emulated. No Firefox, Safari or physical device.
5. Logs and fresh screenshots are session files under `/tmp/r9/` and are not
   committed; their numbers are transcribed above.
6. Performance was not compared for Block 4; there is no pre-block baseline
   in this audit.

## 7. Recommendation

1. **All ten mandatory criteria pass.** Block 4 is technically ready for
   Owner acceptance in structure, content and behaviour.
2. **D1 and D2 are open.** They do not meet §3.5 as written, and both are
   inherited from the markup the block preserved. If the Owner treats §3.5
   as an acceptance condition, Block 4 should be accepted only together with
   the fix: two class tokens in `work-system.tsx`
   (`text-orange-700` → `text-orange-800` on the open stage's title,
   `text-ink-400` → `text-ink-500` on the four detail labels). The fix changes
   no layout, content or behaviour. This audit did not apply it because it is
   read-only and Block 4 was to be preserved.
3. **D3 and D6 are shared-primitive observations**, not Block 4 defects. They
   affect every section and need an Owner decision.
4. **The condition for starting Block 9 is met**: the mandatory criteria
   pass, and the Owner's approval is given in the execution prompt. D1 and
   D2 are in `work-system.tsx` and do not touch the Block 9 files.
