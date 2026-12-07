# HOMEPAGE REDESIGN — 22-section inventory and 15-block map

Working specification for the public homepage of `alaminn.info`.

| Field | Value |
| --- | --- |
| Approved structure | 15 blocks (owner approval, 2026-12-04) |
| Baseline | `3811dbc` — homepage with 22 sections |
| Branch | `arena/17805a57-alaminn` (feature branch; nothing is pushed, merged or deployed without the owner's approval) |
| Delivery | One block per commit |
| 3D approach | CSS-only 3D (perspective, layered depth, parallax). No new runtime dependency. |

The original brief's list of 15 blocks could not be found in Drive, Docs, Gmail,
the repository or GitHub. The owner approved the mapping below, which groups the
22 existing sections into 15 blocks and adds one new block that shows the
Command Center.

## 1. Original inventory (22 sections, in render order)

Source: `src/app/page.tsx` at `3811dbc`.

| # | Section | File (`src/components/site/sections/`) | `id` | Heading | Data | Interactions |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Hero | `hero.tsx` | `home` | H1 "Transforming Strategy Into Scalable Operations, Growth and Intelligent Systems" | `PROFILE.supporting`, `PROFILE.trustLine`, local `DIFFERENTIATORS`, `OperatingConstellation` (centre "Al Aminn" + 8 domains) | Links `#contact`, `#projects`; hover tooltips |
| 2 | ContactProfileSocial | `contact-profile-social.tsx` | `connect-profile` | "A senior operator building structured systems for growth." | `PROFILE`, `SOCIAL_LINKS`, `FACEBOOK_URL`, WhatsApp number, `/brand/portrait.jpg` | mailto, WhatsApp, Facebook, `/contact` |
| 3 | Expertise | `expertise.tsx` | `expertise` | "Eight systems that turn complexity into controlled growth." | `EXPERTISE_MODULES` (8) | Detail modal per module; `#contact` |
| 4 | MyWork | `my-work.tsx` | `my-work` | card titles | `MY_WORK_HIGHLIGHTS` | `#work-with-me` |
| 5 | WorkSystem | `work-system.tsx` | `work-system` | "How I turn complex goals into working systems." | `WORK_STAGES` (8) | none |
| 6 | Impact | `impact.tsx` | `impact` | "Evidence-controlled outcomes — no fabricated numbers." | DB `ImpactRecord` (6) | Detail modal; `#contact` |
| 7 | Ecosystem | `ecosystem.tsx` | `projects` | "One connected ecosystem — multiple specialised platforms." | `ECOSYSTEM` (7) + DB `Project` (public) | Node map; detail modal; `#contact` |
| 8 | CaseStudies | `case-studies.tsx` | `case-studies` | "Three verified stories of structure replacing chaos." | DB `CaseStudy` (featured, 3) | Detail modal; `#contact` |
| 9 | PhotoGallery | `photo-gallery.tsx` | `gallery` | captions | `GALLERY_ITEMS` | Lightbox |
| 10 | LinkedInRecommendations | `linkedin-recommendations.tsx` | `recommendations` | "Recommendations on LinkedIn" | DB endorsements (consent required) + profile URL | External profile link |
| 11 | AloLabs | `alo-labs.tsx` | `alo-labs` | "One central AI workforce. Multiple business ecosystems. Controlled by people." | `AI_WORKFLOW_STEPS` (8), `AI_AGENT_STATUSES` (6) | none |
| 12 | AudiencePathways | `audience-pathways.tsx` | `audiences` | "Four pathways into the ecosystem — each with a clear next step." | `AUDIENCE_PATHWAYS` (4) | `#contact` |
| 13 | Insights | `insights.tsx` | `insights` | "Approved insights on operations, growth and AI." | DB `Article` (published, 6) | Detail modal (markdown); `#contact` |
| 14 | LatestUpdates | `latest-updates.tsx` | `updates` | post titles | DB `Article` mapped to `LatestUpdate` | `#insights` |
| 15 | Resources | `resources.tsx` | `resources` | "Practical resources — checklists, templates and briefs." | DB `Resource` (published, 8) | Detail modal; `#contact` |
| 16 | Faq | `faq.tsx` | `faq` | "Answers before you ask the question." | local FAQ list | Search field; `#contact` |
| 17 | Verification | `verification.tsx` | `verification` | "Every claim on this site is verifiable." | `CLAIM_REGISTRY` (10) | Search field; `#contact` |
| 18 | Profile | `profile.tsx` | `profile` | "A senior operator building structured systems for growth." | `PROFILE`, `LEADERSHIP_PRINCIPLES`, timeline, 2 portraits | Social icons (no link), Profile button (placeholder) |
| 19 | WorkWithMe | `work-with-me.tsx` | `work-with-me` | "Eight engagement types — each with clear audience, output and prep." | local `ENGAGEMENTS` (8) | Detail modal; `#contact` |
| 20 | SocialHub | `social-hub.tsx` | `social` | link labels | `SOCIAL_LINKS` (8) | External links |
| 21 | Newsletter | `newsletter.tsx` | `newsletter` | "Stay Ahead With Executive Insights" | DB `NewsletterSubscriber` count | Form → `POST /api/v1/newsletter` |
| 22 | ContactFinale | `contact-finale.tsx` | `contact` | "Build the structure your next stage of growth requires." | `INQUIRY_TYPES` (14) | Inquiry form → `POST /api/v1/inquiries`; `alaminn:open-schedule-meeting`; `#home`, `#resources` |

Page-level pieces that are not sections and are not touched by the redesign:
`Navbar`, `Footer`, `JsonLd`, `CommandCenterBridge`, `ScrollUtilities`,
`AnalyticsInit`, and the metadata in `src/app/layout.tsx`.

## 2. Approved map (22 sections → 15 blocks)

| Block | Title | Sections merged | New content |
| --- | --- | --- | --- |
| 1 | Hero — one promise, 3D operating diagram, two actions | 1 | — |
| 2 | Identity strip — name, role, contact, social | 2 | — |
| 3 | Expertise — 8 modules | 3 | — |
| 4 | Method — 8 work stages | 5 | — |
| 5 | Selected work and case studies | 4, 8 | — |
| 6 | Impact — verified records | 6 | — |
| 7 | Ecosystem — platforms | 7 | — |
| 8 | Command Center preview — the product as proof | — | Built only from capabilities that exist in `/admin` |
| 9 | Proof — gallery and recommendations | 9, 10 | — |
| 10 | AloLabs | 11 | — |
| 11 | Audience pathways | 12 | — |
| 12 | Insights and latest updates | 13, 14 | — |
| 13 | Resources and FAQ | 15, 16 | — |
| 14 | Verification and profile | 17, 18 | — |
| 15 | Work with me — social, newsletter, contact | 19, 20, 21, 22 | — |

Every section appears in exactly one block. The render order of the blocks is
the order above; within a block the merged sections keep their current order.

## 3. Rules that apply to every block

1. **Content is preserved.** Text, images, links, anchors (`id`), data sources,
   forms, modals and events move into the new block unchanged unless the owner
   approves a change. Nothing is deleted silently; every removal is listed in
   the block's ledger below.
2. **Claims.** Only wording that is `approved`, `evidence_verified` or
   `not_required` in `docs/CLAIM_REGISTER.md` is published. The owner has
   forbidden four claims: "Trusted Executive Platform", "8 nodes",
   "Signals Active" and "AI Governed". They must not appear in any block.
3. **One promise per screen.** One H1 on the page (the hero), one subhead, at
   most two actions in the hero.
4. **3D.** CSS-only: perspective, layered depth and parallax. No new runtime
   dependency. Every animated scene renders a complete static diagram without
   JavaScript, stops for `prefers-reduced-motion`, pauses when off-screen and
   has a pause control.
5. **Theme.** Light and dark are both first-class. No light-only background,
   no contrast below WCAG AA in either theme.
6. **Identity.** The same tokens as `/admin`: brand ramps, semantic tokens,
   the `.type-*` scale, `rounded-2xl` cards and the shared shadows.
7. **Accessibility.** Semantic landmarks, a text alternative for every diagram,
   keyboard-operable controls with visible focus, and a skip link.
8. **Responsive.** No horizontal overflow at 360, 390, 768, 1024 and 1440 px.
9. **Backend.** No change to API routes, database access, authentication or
   security controls.

## 4. Verification gates

Run after each block, before its commit:

| Gate | Command |
| --- | --- |
| Types | `npm run typecheck` |
| Lint | `npm run lint` |
| Unit tests | `npm run test:unit` |
| Production build | `npm run build` (all servers stopped first) |
| End-to-end | `npx playwright test` against the production build |
| Screenshots | Hero viewport at 1440, 768 and 390 px, light and dark, stored in `docs/screenshots/homepage/` |

## 5. Block ledger

### Block 1 — Hero (done)

Files:

- `src/components/site/sections/hero.tsx` — rebuilt.
- `src/components/site/operating-model.tsx` — new; replaces
  `src/components/site/constellation.tsx`, which is deleted.
- `src/components/site/site-chrome.tsx`,
  `src/components/site/live-support-widget.tsx` — floating controls.
- `src/components/site/footer.tsx` — one withdrawn highlight removed.
- `src/app/globals.css` — hero, diagram and no-JavaScript rules.
- `src/app/layout.tsx`, `src/app/loading.tsx` — no-JavaScript support.
- `tests/unit/hero.test.ts`, `tests/e2e/homepage-hero.spec.ts` — new tests.
- `docs/CLAIM_REGISTER.md`, `docs/BRAND-DESIGN-SYSTEM.md`,
  `docs/screenshots/homepage/` — governance and evidence.

Kept:

- `id="home"`.
- Eyebrow "Executive Operations · Growth · AI Systems".
- H1 text "Transforming Strategy Into Scalable Operations, Growth and
  Intelligent Systems" (one H1 on the page; checked against `PROFILE.headline`
  by `tests/unit/hero.test.ts`).
- Supporting paragraph `PROFILE.supporting`.
- Differentiators "Bangladesh-based", "Global reach", "8 expertise modules".
- Primary action "Schedule a Strategic Conversation" → `#contact`; secondary
  action "Explore the Ecosystem" → `#projects`.
- Trust row: `PROFILE.trustLine` ("Verified operating context") and
  "Evidence-controlled publishing" ("No fabricated metrics").
- Caption "Operating model — Complexity → Clarity". The arrow is now an icon
  because the display font has no glyph for "→".
- The diagram's centre ("Al Aminn", "CENTER") and its eight domains:
  Operations, Sales, Education, Partnerships, AI, CRM, Marketing, Teams.
- Scroll indicator "Scroll to explore".

Removed by owner instruction (2026-12-04):

- Badge "Trusted Executive Platform".
- Indicator rows "Nodes 8", "Signals Active", "AI Governed".
- Differentiator "AI-governed".
- Footer highlight "6 AI-governed workflows" — the same forbidden wording, on
  the same page. It was never in the claim register; it is now row 58, rejected.

Changed, flagged for the owner:

- The 2D constellation is replaced by a CSS-3D operating model: a platform, a
  floating core, eight pillars with labels that face the viewer, and links.
- The diagram legend used the status words "active", "linked", "approved" and
  "ready". The new legend is structural — Core, Domain, Link — because the
  status words imply a live operational state the public site cannot evidence.
- The frosted panel behind the copy is gone; the copy sits on the hero
  background. In the dark theme the panel rendered muddy grey.
- The blinking cursor after "Intelligent" is gone; it read as a stray artefact.
- The hero now fits a 1440 × 900 viewport: the actions were below the fold.
- The floating search, theme and support controls hide while the hero's
  actions or diagram are in the bottom strip of the viewport, so they no longer
  cover the primary action on a phone.
- The floating search pill has dark-theme colours; it had none, so it stayed
  white against the dark hero.

Fixed while verifying the block:

- The headline's two lines were adjacent elements with no space between
  them, so assistive technology read "IntoScalable". They are separated by
  an explicit space now, and the unit test renders the headline the way a
  browser does so the mistake cannot come back.
- The primary action wrapped onto two lines at 360 px. On phones both
  actions are full width and never wrap.
- Without JavaScript the page stayed on the loading spinner for ever: the
  framework streams the page into a hidden container and swaps it in with a
  script. The server-rendered page is now shown when scripting is off, and
  the floating controls, which need JavaScript, are not shown.

Verification at this commit: `npm run typecheck` clean; `npm run lint` 0
errors (40 pre-existing warnings); `npm run test:unit` 126 files / 1,263
tests; `npm run build` 376/376 pages; `npx playwright test` 56 passed / 4
skipped (the 4 skips are Command Center tests that run in only one of the
two projects, desktop or mobile); screenshots in
`docs/screenshots/homepage/`.

Still awaiting owner approval (unchanged from the claim register):

- Row 2 — the H1 wording itself.
- Row 41 — the composite positioning title (not rendered in the hero).

### Block 2 — Identity strip (done)

Files: `src/components/site/sections/contact-profile-social.tsx` (rebuilt),
`src/components/site/footer.tsx`, `src/app/globals.css`,
`tests/unit/claims-published.test.ts`, `docs/CLAIM_REGISTER.md`,
`docs/screenshots/homepage/`.

Kept: `id="connect-profile"`, the portrait, the name and positioning, the meta
strip (Based in / Reach), the seven social links, the statement,
`PROFILE.promise`, `PROFILE.supporting`, the six focus areas, the email and
WhatsApp tiles, both actions (Facebook, `/contact`) and the trust line.

Changed:

- The statement is the block's heading (`<h2 id="cps-heading">`, `.type-section`);
  the name in the portrait card is no longer a heading.
- The identity card is a base card with a raised portrait plane: pointing at
  it tilts the card and lifts the portrait. Plain CSS; flat for touch and for
  reduced motion.
- The block is server-rendered and complete without JavaScript. Its reveal
  animations were framer-motion and left the content invisible until
  hydration.
- The social icons were hidden behind their own hover colour; the icon now
  sits above it.

Removed, pending owner approval (claim register rows 59 and 60):

- "Verified Profile" badge and "WhatsApp · Verified" label in this strip.
- "Verified hub" pill, "Facebook is the primary verified account" and the
  green check badges in the footer; the neutral wording "Primary hub" replaces
  them.

None of this was in the claim register, and the owner withdrew the hero's
"Verified" badge on 2026-12-04. Approving the register rows restores the
wording.

### Block 3 — Expertise (done)

Files: `src/components/site/sections/expertise.tsx` (rebuilt),
`src/components/site/sections/section-primitives.tsx` (rebuilt, shared),
`src/app/globals.css`, `tests/unit/section-primitives.test.ts`,
`docs/screenshots/homepage/`.

Kept: `id="expertise"`, the eyebrow, title and description, the four system
legend pills, all eight module cards (icon, title, challenge, solution, tags,
related project, Explore), the detail modal and its "Discuss this expertise"
action.

Changed:

- The eight cards sit on a plane: pointing at a card lifts it toward the
  viewer, turns its icon to the momentum gradient and lights the signal line.
  Plain CSS, flat for touch and for reduced motion.
- The cards are staggered on entry with a CSS reveal. They used framer-motion
  and were invisible until hydration.
- The card hover no longer depends on React state.
- The section heading and wrapper are plain markup with a CSS reveal, so every
  section that uses them is complete without JavaScript.
- The section heading uses `.type-section` and the card titles
  `.type-card-title`.
- `SectionWrap` no longer forces the display font on body text.

Side effect on Blocks 4–15: the 13 sections that still use the shared heading
and wrapper get the section heading size, Inter for body text, and are visible
without JavaScript from this commit. Each is rebuilt in its own block.

### Block 4 — Work System (done)

Files: `src/components/site/sections/work-system.tsx` (rebuilt),
`src/components/site/sections/expertise.tsx` (card title size),
`src/app/globals.css`, `tests/unit/work-system.test.ts`,
`tests/e2e/homepage-work-system.spec.ts`, `docs/screenshots/homepage/`.

Kept: `id="work-system"`, the eyebrow, title and description, all eight
stages of `WORK_STAGES` with their objective, output, decision, responsible
role and checkpoint, the "Stage NN / 08" label, the four detail labels
(Objective, Output, Decision, Responsible role) and the checkpoint label. No
claim was added, removed or reworded.

Changed:

- The path is one component at every width: a row of eight stage cards from
  1280 px, two rows of four from 768 px, and a vertical path below that,
  where the open panel sits directly under its stage. It was a horizontal
  path at 1024 px and wider and a wrap of pills below that.
- Every stage card shows its output under its title, so the path can be read
  without opening a stage.
- The open stage's card and number rise toward the viewer, and the legs of
  the path show progress: blue behind the open stage, orange from it to the
  next. Plain CSS, flat for touch and for reduced motion.
- The detail panel is a gradient summary slab with four cards layered over
  it. The panel and its cards settle in with a CSS reveal.
- Arrow keys, Home and End walk the path. The stage buttons report
  `aria-expanded` and `aria-controls` after hydration.
- The section no longer uses framer-motion. All eight panels are in the
  server HTML; without JavaScript the section is a list of the eight stages,
  each with its panel.
- In the dark theme the title's "working systems" uses the light blue ramp.
  The shared `.text-grad-intelligence` starts at the ink navy, which is
  almost invisible on the dark background. The other sections that use it
  are rebuilt in their own blocks.

Fixed while verifying the block:

- The leg of the path was painted through the stage number; the number is
  now above its leg.
- The track line was too faint in the light theme.
- At 1024 px an eight-column track squeezed the cards to 112–115 px and
  wrapped "System blueprint" and "Improvement log"; the single row starts at
  1280 px.
- Expertise: the two card titles that wrapped at 1440 px after Block 3
  ("International Education Operations" and "AI Automation & Agentic
  Workflows") are on one line. `.x-card` is a size container and
  `.depth-grid .x-card__title` scales between 16 px and the 17 px card-title
  size with the card's width, which is 16 px in the four-column grid.
  "University & Institutional Partnerships" is still on two lines at 1440 px.

Regression check: every other homepage section was captured before and after
the block at 1440 px light, 1440 px dark and 390 px dark and compared pixel
for pixel, with the offset of the sections after `#work-system` compensated.
Only `#work-system` and `#expertise` changed. The other differences were
1.16 % or less and come from the reveal timing of untouched sections: the
`profile` section, which still uses framer-motion, differs by up to 10.78 %
between two captures of the same build. The sections after `#work-system`
move down by 22.6 px at 1440 px and 334.25 px at 390 px because the section
is taller.

Verification at this commit: `npm run typecheck` clean; `npm run lint` 0
errors (40 pre-existing warnings); `npm run test:unit` 129 files / 1,281
tests; `npm run build` 376/376 pages; `npx playwright test` 68 passed / 4
skipped (the 4 skips are Command Center tests that run in only one of the
two projects, desktop or mobile); with JavaScript disabled all eight stages
and all eight panels are visible; screenshots in
`docs/screenshots/homepage/`.

### Block 9 — Gallery and recommendations (done, not yet accepted by the Owner)

Files: `src/components/site/sections/photo-gallery.tsx` (rebuilt),
`src/components/site/sections/linkedin-recommendations.tsx` (class names),
`src/components/site/lightbox.tsx` (zoom hint class),
`src/app/globals.css`, `tests/unit/block-9-proof.test.ts`,
`tests/e2e/homepage-gallery.spec.ts`, `docs/screenshots/homepage/`,
`docs/audit/BLOCK-9-IMPLEMENTATION-2026-12.md`,
`docs/audit/BLOCK-9-TEST-RESULTS-2026-12.md`.

Kept: `id="gallery"`, the eyebrow, heading and description, the five filters
with `aria-pressed`, `GALLERY_ITEMS` (seven photos, alt texts, captions,
categories and spans), the lightbox, and the card's border, radius,
background, shadow and focus ring. In the recommendations section everything
is kept: the data source, the conditions under which it renders, every
string, the consent notice and both link targets. No claim was added,
removed or reworded.

Changed:

- Both sections get one depth language, in plain CSS. A card lifts and turns
  on hover, its caption sits on its own plane above the photo, a glare
  crosses the photo and a floor shadow shows under the card. A
  recommendation card lifts and turns and its quote mark and avatar rise off
  its plane. Every 3D transform, the perspective and the 3D rendering
  context are inside
  `(hover: hover) and (prefers-reduced-motion: no-preference)`; keyboard
  focus never moves a card.
- The caption is revealed by keyboard focus as well as by hover, and is
  always shown where there is no hover (touch, pen). It was hover-only, so a
  phone showed no captions at all.
- The gallery's reveal no longer uses framer-motion. It is a CSS animation,
  so the heading, filters and seven photos are in the page without
  JavaScript.
- The heading has `id="gallery-heading"`, which the section's
  `aria-labelledby` already pointed at.
- The "FILTER" label is `text-ink-500 dark:text-ink-300`: 4.97:1 in the
  light theme and 7.54:1 in the dark theme. It was `text-ink-400`, 2.58:1.

Fixed while verifying the block:

- The caption backing was painted behind the photo, so the white caption had
  no backing in any state. The photo plane is now its own stacking context
  with an explicit order: photo, backing, glare.
- The 3D rendering context was set outside the hover-and-motion query, so
  touch and reduced-motion users still got `preserve-3d` and
  `backface-visibility: hidden`. Those declarations now exist only inside the
  query, and a unit test guards it.

Verification at this commit: `npm run typecheck` clean; `npm run lint` 0
errors (40 pre-existing warnings); `npm run test:unit` 134 files / 1,376
tests; `npm run build` 376/376 pages; `npx playwright test` 128 passed / 4
skipped; the Block 9 unit file 18 tests and the gallery spec 16 runs;
screenshots in `docs/screenshots/homepage/`; measurements in
`docs/audit/BLOCK-9-TEST-RESULTS-2026-12.md`.

Open for the Owner: the eyebrow and the active filter pill are below 4.5:1
in the light theme (4.04:1 and 3.23:1, both inherited and unchanged), and on
a pointer device the caption is still hidden at rest. See
`docs/audit/BLOCK-9-IMPLEMENTATION-2026-12.md` §8.

### Blocks 5–15

Not started.

## 6. Progress

| Block | Status |
| --- | --- |
| Inventory and map | done — `197ef4c` |
| 1 Hero | done |
| 2 Identity strip | done |
| 3 Expertise | done |
| 4 Work System | done |
| 5–8 | not started |
| 9 Gallery and recommendations | done — not yet accepted by the Owner |
| 10–15 | not started |
