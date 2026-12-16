# ALAMINN.INFO — Smart Visual Redesign, Image-to-Content Audit & Responsive Card System

**Project:** ALAMINN.INFO  
**Repository:** `tech360-bd/ALAMINN`  
**Branch:** `arena/ada7ddda-alaminn`  
**Date:** 2026-12-13  
**Mode:** Planning / visual inspection / design specification (NO implementation)  
**Authorization:** Planning only. No application changes until separately approved.

---

## 1. Repository and branch details

| Item | Value |
|---|---|
| Repository (remote) | `origin https://github.com/tech360-bd/ALAMINN.git` |
| Branch | `arena/ada7ddda-alaminn` |
| HEAD | `b13498e2a51c110b54071899056c6d99c9105e87` ("Harden admin AI history, MFA rollout, and chat/rate-limit controls") |
| Working tree at start | Clean (no tracked/uncommitted changes) |
| Working tree note | `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` exists as an untracked planning report created in the prior audit step on this same branch; preserved untouched. This report is a new separate planning file. |
| Existing uncommitted work preserved | Yes. No reset/stash/clean/branch switch. |

## 2. Live website inspection evidence

### Evidence captured
- `https://alaminn.info/sitemap.xml` fetched via `fetch_page` tool (success). Sitemap lists static public routes plus higher-study/english-learning routes and dynamic DB-backed routes (projects/case-studies/articles/courses/etc.).
- `https://alaminn.info/` fetched via `fetch_page` (success, title "Al Aminn — Executive Operator | Growth, AI & Systems", 8 chunks total; chunk 0 inspected). Confirmed live homepage section text and image URLs match source mapping.
- `https://alaminn.info/about` fetched (success). Confirmed fake/AI image usage visible on live page (`owner-profile-tech.jpg`, `owner-laptop-icons.jpg`, `owner-world-map.jpg`, `event-photo.jpg`) and real portrait usage.
- `https://alaminn.info/projects` fetched (success). Confirmed project card covers and AI-generated case-studies orb header image.
- `https://alaminn.info/ecosystem` fetched (success). Confirmed ecosystem hero/control-room/tech360/network images and real ALO Education desk photo.

### Evidence NOT captured (limitation)
- **Real browser screenshots: NOT CAPTURED.** Sandbox has no browser automation tool (no Playwright/Chrome/Selenium tool exposed). Shell egress is restricted to `github.com`, `codeload.github.com`, `api.github.com`, `registry.npmjs.org`, `pypi.org`, `files.pythonhosted.org`; direct `curl` to `alaminn.info` returned `SSL_ERROR_SYSCALL`. `fetch_page` provided rendered markdown/content only, not browser screenshots.
- **Computed styles / rendered dimensions / actual layout measurements: NOT VERIFIED in browser.** Source-class inspection used instead.
- **Viewport visual tests (1440/1366/1280/1024/768/430/390/360): NOT VERIFIED by screenshot.** Responsive behavior assessed from source breakpoints/classes only (marked Not Verified where appropriate).
- **No fabricated screenshots, no fabricated computed-style measurements, no fabricated pass/fail visual claims.**

## 3. Browser screenshot inventory

| Requested capture | Status | Evidence |
|---|---|---|
| Homepage full page (all 8 viewports) | Not Verified | No browser automation available in sandbox |
| Navigation/dropdowns | Not Verified | No browser |
| Hero | Not Verified | No browser |
| Each homepage section | Not Verified | No browser |
| All public subpages | Not Verified | No browser |
| Card grids / gallery / FAQ / contact / footer | Not Verified | No browser |

**Screenshot inventory count:** 0 real browser screenshots (limitation disclosed). Live content evidence exists via `fetch_page` for `/`, `/about`, `/projects`, `/ecosystem`, `/sitemap.xml`.

## 4. Complete public route inventory

### Static/explicit public routes (from `src/app`)

| Route | File | Notes |
|---|---|---|
| `/` | `src/app/page.tsx` | Homepage (19 mapped sections + gallery/profile/social/contact/newsletter blocks) |
| `/about` | `src/app/about/page.tsx` | Profile/hero/focus/career/expertise/philosophy/ecosystem CTA |
| `/alamin-ai` | `src/app/alamin-ai/page.tsx` | Public AI page (no static marketing image mapping found) |
| `/articles` | `src/app/articles/page.tsx` | Redirect to `/insights` |
| `/articles/[slug]` | `src/app/articles/[slug]/page.tsx` | Dynamic article cover (DB) |
| `/case-studies` | `src/app/case-studies/page.tsx` | Hero + featured + list; mapped images |
| `/case-studies/[slug]` | `src/app/case-studies/[slug]/page.tsx` | Dynamic DB cover |
| `/community` | `src/app/community/page.tsx` | Mapped hero image |
| `/community/groups/[groupId]` | `src/app/community/groups/[groupId]/page.tsx` | Functional/community page |
| `/community/groups/[groupId]/moderation` | `.../moderation/page.tsx` | Functional |
| `/community/settings` | `src/app/community/settings/page.tsx` | Functional |
| `/community/sign-in` | `src/app/community/sign-in/page.tsx` | Functional |
| `/console` | `src/app/console/page.tsx` | Auth/functional console |
| `/contact` | `src/app/contact/page.tsx` | Redirect to `/work-with-me` |
| `/content/[slug]` | `src/app/content/[slug]/page.tsx` | CMS dynamic |
| `/dashboard` | `src/app/dashboard/page.tsx` | Functional |
| `/ecosystem` | `src/app/ecosystem/page.tsx` | Mapped images |
| `/ecosystem/alo-education` | `.../alo-education/page.tsx` | Real photos |
| `/ecosystem/alo-education/directory` | `.../directory/page.tsx` | Directory UI |
| `/ecosystem/alo-labs` | `.../alo-labs/page.tsx` | AI-generated images (sci-fi) |
| `/ecosystem/tech360` | `.../tech360/page.tsx` | AI-generated generic images |
| `/english-learning` | `.../page.tsx` | Mapped image |
| `/english-learning/*` | 11 subpages | Mostly gradient/text heroes; course hero/avatar DB-driven |
| `/expertise` | `src/app/expertise/page.tsx` | Redirect to `/about` |
| `/family` | `src/app/family/page.tsx` | Default hero image from `site-data/family` |
| `/higher-study` | `.../page.tsx` | Mapped campus hero image |
| `/higher-study/*` | 35+ subpages | Mostly gradient/text heroes; some DB images |
| `/impact` | `src/app/impact/page.tsx` | Mapped fake-person image |
| `/insights` | `src/app/insights/page.tsx` | Mapped images |
| `/intelligence` + 7 subpages | `src/app/intelligence/*` | No static marketing image mapping found |
| `/journal` | `src/app/journal/page.tsx` | Mapped fake-person hero |
| `/journal/family` / `[id]` | present | Dynamic content |
| `/journal/life` | present | No static mapped image |
| `/journal/travel` | present | No static mapped image |
| `/journal/[slug]` | present | Dynamic |
| `/journal/social` | **NO PAGE FILE** | Linked in sitemap/hub code; route file missing |
| `/journal/research` | **NO PAGE FILE** | Linked in sitemap/hub code; route file missing |
| `/legal/privacy`, `/legal/terms` | present | Legal text |
| `/login` | present | Functional |
| `/media` | `src/app/media/page.tsx` | Real hero + mismatched press-kit image |
| `/newsletter/unsubscribe` | present | Functional |
| `/projects` | `src/app/projects/page.tsx` | Mapped images + project cards |
| `/projects/[slug]` | present | DB cover/fallback project image |
| `/reports` | present | Functional |
| `/settings` | present | Functional |
| `/work-with-me` | `src/app/work-with-me/page.tsx` | Mapped images |

### Route/content gaps
- `/journal/social` and `/journal/research` are in sitemap and linked in Journal hub UI, but no `src/app/journal/social/page.tsx` or `src/app/journal/research/page.tsx` exists.

## 5. Complete image asset inventory

(Full table with inspected visual content in `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` §2.1; summarized here with measurements.)

| Asset | WxH | Ratio | Size | Class | Used |
|---|---:|---:|---:|---|---|
| `sections/owner-profile-tech.jpg` | 686x1200 | 0.57 | 135KB | AI fake person | Yes (2) |
| `sections/owner-laptop-icons.jpg` | 1024x1024 | 1.00 | 252KB | AI synthetic marketing | Yes (4) |
| `sections/owner-world-map.jpg` | 1024x1536 | 0.67 | 422KB | AI abstract | Yes (3) |
| `sections/impact.jpg` | 1376x768 | 1.79 | 122KB | AI fake person | Yes (2) |
| `sections/owner-circuit-city.jpg` | 900x1600 | 0.56 | 318KB | AI abstract | Yes (3) |
| `sections/owner-orb.jpg` | 450x800 | 0.56 | 68KB | AI abstract (small) | Yes (4) |
| `sections/recommendations.jpg` | 1024x1024 | 1.00 | 101KB | AI fake handshake | Yes (1) |
| `sections/owner-control-room.jpg` | 1280x1600 | 0.80 | 290KB | AI sci-fi/synthetic people | Yes (3) |
| `sections/owner-network.jpg` | 768x1376 | 0.56 | 235KB | AI collage | Yes (4) |
| `sections/insights.jpg` | 1264x848 | 1.49 | 117KB | AI fake person | Yes (3) |
| `sections/resources.jpg` | 1376x768 | 1.79 | 127KB | AI fake person | Yes (1) |
| `sections/faq.jpg` | 1376x768 | 1.79 | 87KB | AI fake person | Yes (1) |
| `sections/owner-scanner.jpg` | 900x1600 | 0.56 | 330KB | AI abstract | Yes (2) |
| `sections/owner-phone.jpg` | 900x1600 | 0.56 | 206KB | AI 3D render | Yes (2) |
| `sections/newsletter.jpg` | 1024x1024 | 1.00 | 107KB | AI fake person | Yes (1) |
| `sections/work-with-me.jpg` | 1376x768 | 1.79 | 109KB | AI fake meeting | Yes (1) |
| `sections/case-studies.jpg` | 1024x1024 | 1.00 | 242KB | AI fake person | Yes (1) |
| `sections/tech360.jpg` | 768x1024 | 0.75 | 147KB | AI abstract | Yes (1) |
| `sections/english-learning.jpg` | 1408x768 | 1.83 | 168KB | AI illustration (thematic) | Yes (1) |
| `sections/alo-labs.jpg` | 1264x848 | 1.49 | 146KB | AI fake person | Unused |
| `sections/audience-pathways.jpg` | 1264x848 | 1.49 | 100KB | AI fake person | Unused |
| `sections/ecosystem.jpg` | 1152x720 | 1.60 | 284KB | AI abstract | Unused |
| `sections/hero.jpg` | 1264x848 | 1.49 | 105KB | AI fake person portrait | Unused |
| `sections/latest-updates.jpg` | 1376x768 | 1.79 | 99KB | AI fake person | Unused |
| `sections/my-work.jpg` | 1264x848 | 1.49 | 129KB | AI fake person | Unused |
| `sections/social-hub.jpg` | 1080x1920 | 0.56 | 257KB | AI render (near-dup concept) | Unused |
| `sections/verification.jpg` | 1200x750 | 1.60 | 267KB | AI abstract (near-dup concept) | Unused |
| `sections/work-system.jpg` | 843x1264 | 0.67 | 265KB | AI fake person | Unused |
| `sections/expertise.jpg` | 784x1371 | 0.57 | 228KB | AI abstract | Unused |
| `gallery/professional-portrait.jpg` | 1280x1280 | 1.00 | 99KB | Genuine photo | Yes |
| `gallery/professional-lifestyle.jpg` | 960x960 | 1.00 | 213KB | Genuine photo (lifestyle) | Yes |
| `gallery/event-photo.jpg` | 722x960 | 0.75 | 106KB | Genuine photo (casual) | Yes (4) |
| `gallery/workspace-university-desk.jpg` | 960x1280 | 0.75 | 146KB | Genuine photo | Yes |
| `gallery/campus-hero.jpg` | 1376x768 | 1.79 | 290KB | Genuine photo | Yes |
| `gallery/event-colleague-outdoor.jpg` | 1536x2048 | 0.75 | 360KB | Genuine photo (other person) | Gallery only |
| `gallery/event-colleagues-group.jpg` | 1200x1600 | 0.75 | 323KB | Genuine photo (group/pool) | Gallery only |
| `gallery/dashboard.jpg` | 1800x1171 | 1.54 | 216KB | Real screenshot (cluttered desktop) | Gallery only |
| `brand/portrait.jpg` | 1280x1280 | 1.00 | 99KB | Genuine (duplicate of gallery portrait) | Yes |
| `brand/portrait-lifestyle.jpg` | 960x960 | 1.00 | 213KB | Genuine (duplicate) | Yes |
| `brand/portrait.{png,webp,avif}` | 1280x1280* | 1.00 | 54-101KB | Variants | No direct code ref |
| `brand/portrait-lifestyle.{webp,avif}` | 960x960* | 1.00 | 186-238KB | Variants | No direct code ref |
| `projects/alo-education-cover.jpg` | 1376x768 | 1.79 | 117KB | AI concept illustration | Fallback |
| `projects/alo-labs-agent-hub-cover.jpg` | 1376x768 | 1.79 | 158KB | AI concept illustration | Fallback |
| `projects/english-ai-cover.jpg` | 1376x768 | 1.79 | 221KB | AI concept illustration | Fallback |
| `projects/icla-global-academy-cover.jpg` | 1376x768 | 1.79 | 156KB | AI concept illustration | Fallback |
| `projects/tech360-cover.jpg` | 1376x768 | 1.79 | 162KB | AI concept illustration | Fallback |
| `projects/alaminn-info-cover.jpg` | 1440x900 | 1.60 | 122KB | Real site screenshot | Fallback |
| `projects/alaminn-info/demo-*.jpg` (3) | 1440x900 | 1.60 | 60-104KB | Real site screenshots | Unused |

\* AVIF dimensions not reliably parsed by crude script (parser limitation).

## 6. Image-to-content audit

### Summary
- **Matched (real + relevant):** home hero/contact finale/about hero/media hero/profile portraits (professional portrait); ALO Education desk photo + campus photo for ALO Education/Higher Study; alaminn.info project cover screenshot.
- **Real but mismatched context:** event-photo (phone call) used for Work With Me and About Career Journey; lifestyle pool portrait used for Media Press Kit and family default.
- **Real but problematic:** `gallery/dashboard.jpg` (personal desktop clutter) used in gallery.
- **Thematic but generic AI:** English-learning book/speech-bubbles (acceptable low-risk); tech360 laptop-beam (generic); owner-phone (generic social/mobile).
- **Mismatched AI/generic:** owner-laptop-icons (4 uses), owner-world-map (3), owner-circuit-city (3), owner-orb (4), owner-network (4), owner-scanner (2), owner-control-room (3) — all abstract/generic and reused across unrelated meanings.
- **Critical fake-person/fabricated-scene:** owner-profile-tech, impact, recommendations, insights, resources, faq, newsletter, case-studies.jpg, work-with-me.jpg (mapped) + 6 unused fake-person images.

Full section-by-section matrix: `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` §3.

## 7. Actual image dimensions and file sizes

- Inventory table in §5 includes actual WxH, ratio, and file size for all 53 raster assets.
- Measurements collected by Python header parsing (`struct` for JPEG/PNG/WebP/AVIF) in sandbox; no PIL.
- **Not Verified:** rendered pixel dimensions in browser, DPR/retina variants actually served, LCP image transfer size in browser, AVIF/WEBP negotiation.

### Recommended rendering dimensions (by use)

| Use | Current common asset | Current aspect | Recommended source | Recommended rendered max width | object-fit / position |
|---|---|---:|---:|---:|---|
| Home/section portrait disc (hero, about hero, media hero, contact finale) | 1280x1280 | 1:1 | 1200-1600px square | 320-420px (circle) | `cover`, focus `50% 22%` |
| Homepage non-circle section images (SectionHeading) | mixed 768-1408px wide | mixed | 1600x1200 (4:3) or 1600x1000 (16:10) depending section | 520px col / 100vw mobile | current code forces `native`; prefer controlled `cover` with declared ratio per section |
| Page hero images (PageHero) | mixed | mixed | 1600x1200 / 1200x1500 portrait | 40vw desktop / 100vw mobile | non-circle currently forced `native`; portrait circle kept |
| Project/case card cover | 1376x768 / 1440x900 | ~1.79 / 1.6 | 1280x800 (16:10) or 1200x675 (16:9) | card width | `cover`, focus 50% 50% |
| Gallery masonry | mixed 722-1800px wide | mixed | portrait 1200x1500, landscape 1600x1067 | 1/2/3-col width | `cover` in card; full image in lightbox |
| Press kit | 960x960 lifestyle | 1:1 | 1200x1500 professional portrait | 256-320px | `cover`, focus 50% 20% |
| OG/share image | 1280x1280 portrait | 1:1 | 1200x630 branded OG card or 1200x1200 portrait | N/A | dedicated social crop recommended |

## 8. Image rendering and cropping recommendations

| Component path | Current behavior (source) | Issue | Recommendation |
|---|---|---|---|
| `src/components/site/sections/section-primitives.tsx` `SectionImage` | Supports shape frames (`landscape/square/tall/story/wide/native/circle`); `native` uses `object-contain` max-h 30rem. | Mixed aspect ratios + `native` can create uneven whitespace and inconsistent rhythm. | Keep `native` only for true photography with unknown crop; for designed illustrations use explicit aspect-ratio containers (`16:10`/`4:3`/`4:5`) and `object-cover` with focal point. |
| `SectionHeading` / `PageHero` | Force non-circle to `native`. | Mapping `shape` is dead for most mapped assets. | Re-enable controlled shape selection per asset after replacements are designed with known safe crops. |
| `ProjectPicture` | `<img>` with `object-cover` and ratio class (`16:10` default) + focus. | Good. No Next optimization. | Keep ratio/focus; add width/height/srcset pipeline in implementation phase if desired. |
| `CoverImage` | plain `<img>` full-width auto height. | Good for article body; can be very tall. | Keep. |
| Gallery (`photo-gallery.tsx`) | CSS columns masonry + `object-cover` cards. | Good direction. Dashboard image contains private desktop content. | Keep layout; replace dashboard asset. |
| Profile/contact/social hardcoded portraits | Fixed/explicit crops. | Hardcoded paths bypass mapping. | Centralize later. |

## 9. Full grid/card audit

| Area | Source evidence | Assessment | Recommended change |
|---|---|---|---|
| Homepage Expertise | `StackDeck` component (not a card grid) in `expertise.tsx` | Not a traditional multi-card grid; uses deck interaction. Not visually verified. | Keep deck only if it reads well on mobile; otherwise provide 2x4/4x2 card fallback. |
| Homepage My Work | `gb-grid mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3` | Good responsive pattern (1/2/3). Card consistency not visually verified. | Standardize card media area (if images added) to 16:10; keep equal heading/CTA baseline. |
| Homepage Impact | `gb-grid mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3` | 1/2/3 cols. OK. | Keep. |
| Homepage Case Studies | `gb-grid mt-8 grid gap-5 md:grid-cols-3` (`case-studies.tsx` uses md=3) | Jumps 1 -> 3 at md; may feel cramped at tablet. Not Verified visually. | Use `sm:grid-cols-2 lg:grid-cols-3`. |
| Homepage Recommendations | `rec-grid mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3` | Good. Empty-state panel exists. | Good pattern. Remove fake-image dependency. |
| Homepage ALO Labs | uses section cards/stack patterns (source shows section component) | Not a standard 3-card grid; needs visual verification. | Verify spacing/CTA hierarchy. |
| Homepage Resources | `gb-grid mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3` (seen in section) | Good. | Keep. |
| Homepage FAQ | accordion + side image | Text-first; OK. | Remove fake-person image. |
| Homepage Verification | evidence rows/cards | Not a dense grid. | Keep text/evidence-first. |
| Homepage Work With Me cards | `gb-grid mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4` | 4-up on desktop may be dense. | Acceptable if content short; consider 2x4 tablet and 1 col mobile (already). |
| Homepage Social Hub | `grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4` | Good. | Keep. |
| Homepage Contact | max-width 3xl centered form (multi-step) | Not a grid issue. | Verify field density on 360px. |
| About focus areas | `grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4` | Dense 6-up on desktop. | OK for icon labels; ensure 44px touch targets. |
| About career journey | custom timeline/list (`flex`/`grid` mixed) | Not verified. | Check line alignment and image placement on mobile. |
| About expertise cards | `grid sm:grid-cols-2 lg:grid-cols-3 gap-6` | Good. | Keep. |
| Projects cards | `grid items-stretch gap-6 sm:grid-cols-2 lg:grid-cols-3` | Good. | Keep 16:10 covers; avoid mixed concept-art styles. |
| Case-studies cards | `grid gap-5 sm:grid-cols-2` on case-studies page/list sections | 2-col max, readable. | Good for long-form evidence cards. |
| Insights articles/resources | `grid sm:grid-cols-2 lg:grid-cols-3 gap-6` | Good. | Add consistent thumbnail policy if covers used. |
| Ecosystem platform cards | `grid lg:grid-cols-3 gap-6` (no sm/md 2-col) | Jumps 1 -> 3 at lg. | Change to `sm:grid-cols-2 lg:grid-cols-3`. |
| Ecosystem "All Projects" | `grid sm:grid-cols-2 lg:grid-cols-3 gap-4` | Good. | Keep. |
| Media cards | `grid lg:grid-cols-2 gap-6` | 1 -> 2 at lg. | Consider `md:grid-cols-2`. |
| Community groups | `grid gap-4 md:grid-cols-2 lg:grid-cols-3` | Good. | Keep. |
| English-learning cards | `sm:grid-cols-2 lg:grid-cols-3/4` (varies by section) | Mostly good. | Ensure 4-col sections collapse cleanly on 1024px. |
| Higher-study home | multiple grids; uses SectionImage + cards | Large page; not visually verified. | Needs browser QA for spacing rhythm. |

## 10. Desktop/tablet/mobile findings

| Viewport | Status | Source-based finding | Visual verification |
|---|---|---|---|
| 1440x1000 | Not Verified | Containers mostly `max-w-[1320px]` / `max-w-7xl`; comfortable width. | No screenshot |
| 1366x768 | Not Verified | Same. | No screenshot |
| 1280x800 | Not Verified | `xl`/`lg` breakpoints active; 4-col sections appear. | No screenshot |
| 1024x768 | Not Verified | Many `lg:grid-cols-*` trigger; some components jump 1->3 (ecosystem/media/case-studies-home) which may be tight. | No screenshot |
| 768x1024 | Not Verified | `sm/md` grids mostly 2-col. | No screenshot |
| 430x932 | Not Verified | Mostly single-column stacks. | No screenshot |
| 390x844 | Not Verified | Same. | No screenshot |
| 360x800 | Not Verified | Potential risks: 4-col Work With Me cards become 1-col (ok), 6-up About focus becomes 2-col (ok), dense nav/hero text needs check. | No screenshot |

**Actual responsive risks from source:** ecosystem page uses `lg:grid-cols-3` with no `sm/md` intermediate; media uses `lg:grid-cols-2`; case-studies homepage uses `md:grid-cols-3` directly. These should be visually checked at 768-1024px.

## 11. Design system recommendations

### Keep (already strong)
- Brand palette (ink/blue/orange) and tokenized CSS variables in `src/app/globals.css`.
- Manrope/Inter typography system and type scale tokens.
- Container width `max-w-[1320px]` / 7xl usage.
- Shadow/radius tokens (`--radius: 0.75rem`, card radius mostly rounded-2xl).
- Motion tokens and reduced-motion awareness in some components.

### Improve
- **Image system:** single rule for mapped section images: real portrait = circle/photo frame; concept illustration = explicit aspect ratio (16:10/4:3/4:5) with `object-cover` and focal point; no fake-person photos. Resolve `native` override inconsistency.
- **Card anatomy:** consistent structure = media (optional) -> eyebrow/category -> title -> body -> meta -> CTA. Same padding (`p-5/p-6`), same title clamp, same CTA treatment.
- **Grid policy:** default 1/2/3 except icon micro-cards. Avoid 1->3 jumps; prefer 1/2/3.
- **Section rhythm:** use 3-4 section patterns max (editorial split, card grid, process/diagram, CTA band) with consistent vertical spacing (`py-16 sm:py-20/24`).
- **CTA discipline:** one primary CTA per card/section, secondary as text link.
- **Visual tone:** reduce sci-fi AI glow; use editorial, documentary, systems-diagram language.

## 12. Page-by-page visual redesign plan

| Page | Primary visual issue | Planned redesign action |
|---|---|---|
| `/` | Fake-person AI images in 8 sections; generic abstract reuse; no browser QA | Replace/remove fake images per matrix; keep real hero portrait; create purpose-built diagrams/illustrations; verify grid rhythm at 360-1440. |
| `/about` | Fake-person focus image, casual career photo, generic laptop/world-map | Replace focus/career/expertise/philosophy/ecosystem visuals; keep real hero portrait/profile. |
| `/work-with-me` | Casual hero, fake meeting image, generic process/services images | Professional real hero, CB-18/CB-02/CB-03 visuals. |
| `/projects` | Generic hero, orb case-studies header; AI concept covers | Replace hero/header visuals; keep labeled concept covers until real screenshots available. |
| `/projects/[slug]` | Fallback concept covers may be generic | Prefer real screenshots; keep captioned concept fallback. |
| `/case-studies` | Orb hero + fake-person featured image | Remove/replace with evidence brief visual. |
| `/insights` | Fake-person hero; orb/network section headers | Replace hero with CB-10; remove header images or use small editorial visuals. |
| `/journal` | Fake-person hero | Replace with editorial/journal visual (non-person). |
| `/ecosystem` | Generic circuit-city/network; sci-fi labs card | CB-05 ecosystem map; CB-08 labs; keep real ALO Education/campus. |
| `/ecosystem/alo-education` | Good real photos | Keep; minor crop QA. |
| `/ecosystem/alo-labs` | Sci-fi control room + scanner | Replace with CB-08/CB-13. |
| `/ecosystem/tech360` | Generic tech/phone images | Keep tech360 temporarily; replace delivery visual with CB-21 or screenshot. |
| `/media` | Press kit uses lifestyle pool photo | Use real professional portrait/press headshot. |
| `/higher-study` | Good campus image | Keep. |
| `/english-learning` | Thematic AI illustration (acceptable) | Keep. |
| `/community` | Generic network collage | CB-22 or consented real group photo. |
| `/family` | Lifestyle portrait default | Owner-approved family-appropriate real photo or neutral illustration. |
| `/alamin-ai` | No static image issue found | Visual QA only. |
| `/intelligence/*` | No static image issue found | Visual QA only. |
| `/journal/life|travel|family` | No static mapped image | QA covers/cards. |
| `/journal/social|research` | Missing route files | Fix route/content gap (separate implementation task). |

## 13. Existing asset reuse matrix

| Asset | Reuse? | Where | Caution |
|---|---|---|---|
| `gallery/professional-portrait.jpg` | Yes | Hero/About/Media/Contact/Profile defaults | Repeated but authentic. |
| `gallery/workspace-university-desk.jpg` | Yes | ALO Education | Good context. |
| `gallery/campus-hero.jpg` | Yes | Higher Study / ALO Education campus | Good. |
| `gallery/event-photo.jpg` | Limited | Gallery only | Not for work-with-me hero/career. |
| `gallery/professional-lifestyle.jpg` | Limited | "Beyond desk"/gallery only | Not for press kit/family default. |
| `gallery/event-colleague-outdoor.jpg` | Conditional | Career/partnership only if confirmed | Consent/context confirmation needed. |
| `gallery/event-colleagues-group.jpg` | Conditional | Gallery/community only if consented | Identifiable others + pool context. |
| `gallery/dashboard.jpg` | No (as-is) | Replace | Personal desktop clutter. |
| `projects/alaminn-info-cover.jpg` | Yes | Alaminn.info project cover | Refresh after redesign. |

## 14. New image creative briefs

CB-01 to CB-22 are fully defined in `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` §6 (purpose, composition, ratio, crop, text, authenticity constraints). Additional required real captures: professional press-kit portrait, professional work-with-me portrait/workspace photo, clean product screenshots for ALO Education/ALO Labs/TECH360, clean dashboard screenshot replacement.

## 15. Accessibility findings

| Finding | Status | Evidence |
|---|---|---|
| Alt text exists for mapped images | Pass (source) | `section-images.ts` provides alt for all mapped entries. |
| Alt text reinforces fabricated fake scenes | Fail | Alts describe fake "Al Aminn" actions ("shaking hands", "pointing at...", "writing...", "typing..."). |
| Gallery alt/captions factual | Mostly pass | `site-data.ts` gallery items descriptive. |
| Decorative handling / aria | Not fully verified | Needs browser/DOM audit. |
| Keyboard/focus states | Partial pass (source) | Focus-visible classes present in some components. Full tab-order not browser-verified. |
| Touch targets | Not verified | No browser measurement. |
| Contrast | Not verified | No computed-contrast measurement. |
| Image width/height attributes | Mixed | `next/image` used in many places; project/cover components use plain `<img>` without dimensions. |

## 16. Performance findings

| Finding | Status | Evidence |
|---|---|---|
| `next/image` used for most mapped/section images | Pass | `section-primitives.tsx`, `page-hero.tsx`, gallery/profile use Next Image. |
| `priority` set on some hero images | Pass | `PageHero`, about hero, ALO Education/ALO Labs/Tech360 hero images set priority. |
| Project/case-study/cover DB images use plain `<img>` | Risk | `ProjectPicture`/`CoverImage` no responsive srcset/size attrs. |
| Large assets | Risk | `owner-world-map.jpg` 422KB, `owner-scanner.jpg` 330KB, `owner-circuit-city.jpg` 318KB, `event-colleague-outdoor.jpg` 360KB. |
| Unused images in public | Risk | 10+ unused section images and 3 orphaned demos still shipped in repo. |
| LCP/CLS | Not Verified | No browser lab/field test. |

## 17. Visual QA scorecard

Scores are **source-evidence estimates only** where browser verification is unavailable. Unverified dimensions are marked Not Verified.

| Page | Desktop | Tablet | Mobile | Overall (est.) | Critical defects | Recommended improvements |
|---|---:|---:|---:|---:|---|---|
| `/` | 58 | Not Verified | Not Verified | 52 | Fake-person images in key sections; generic AI reuse; fake handshake/metrics scenes; no browser QA | Replace/remove fake assets, standardize image ratios, run 8-viewport QA |
| `/about` | 60 | Not Verified | Not Verified | 54 | Fake-person focus image; casual career photo; generic reused visuals | Replace section images, keep real portrait, QA timeline/cards |
| `/work-with-me` | 55 | Not Verified | Not Verified | 50 | Fake meeting image; casual hero; generic process/services images | Professional hero + CB-18/02/03 |
| `/projects` | 68 | Not Verified | Not Verified | 62 | Generic hero/orb; concept covers mixed with real screenshots | Real screenshots, remove orb header |
| `/case-studies` | 62 | Not Verified | Not Verified | 57 | Fake-person featured image; orb hero | Evidence-first visuals or no image |
| `/insights` | 60 | Not Verified | Not Verified | 55 | Fake-person hero; orb/network headers | Editorial visual, remove redundant headers |
| `/journal` | 60 | Not Verified | Not Verified | 55 | Fake-person hero; missing /journal/social,/research routes | Editorial visual; route fix |
| `/ecosystem` | 63 | Not Verified | Not Verified | 58 | Sci-fi/generic AI images; 1->3 grid jump | CB-05/08; fix grid breakpoints |
| `/ecosystem/alo-education` | 78 | Not Verified | Not Verified | 74 | Minor crop QA needed | Keep real photos |
| `/ecosystem/alo-labs` | 55 | Not Verified | Not Verified | 50 | Sci-fi spaceship/scanner | CB-08/13 |
| `/ecosystem/tech360` | 66 | Not Verified | Not Verified | 61 | Generic tech/phone visuals | CB-21 or screenshot |
| `/media` | 72 | Not Verified | Not Verified | 66 | Press-kit lifestyle mismatch | Professional press photo |
| `/higher-study` | 76 | Not Verified | Not Verified | 71 | Large page; no visual QA | Browser QA only |
| `/english-learning` | 76 | Not Verified | Not Verified | 71 | AI illustration mildly generic | Keep/optional refresh |
| `/community` | 68 | Not Verified | Not Verified | 63 | Generic network image | CB-22 or consented real photo |
| `/family` | 65 | Not Verified | Not Verified | 60 | Lifestyle default may not fit family context | Owner-provided family-appropriate image |
| `/alamin-ai` | Not Verified | Not Verified | Not Verified | Not Verified | No screenshot/DOM QA | Browser QA |
| `/intelligence/*` | Not Verified | Not Verified | Not Verified | Not Verified | No screenshot/DOM QA | Browser QA |
| higher-study/english-learning subpages | Not Verified | Not Verified | Not Verified | Not Verified | No screenshot/DOM QA | Sampled browser QA |

## 18. Exact future source files to change

**Mapping/data (likely):** `src/lib/section-images.ts`, `src/lib/project-images.ts`, `src/lib/site-data.ts` (gallery/dashboard item), possibly `src/lib/family/content.ts`, SEO/share image refs (`src/lib/seo/page-metadata.ts`, `src/lib/higher-study/seo.ts`, `src/lib/english-learning/seo.ts`, `src/app/layout.tsx`) only if asset paths change.

**Components/pages (conditional):** `src/components/site/sections/section-primitives.tsx` (shape/native policy), `src/components/site/page-hero.tsx` (shape/native policy), `src/components/site/sections/faq.tsx` (remove image block if decided), `src/components/site/sections/linkedin-recommendations.tsx` (if image removed), `src/components/site/sections/newsletter.tsx` (if image removed), `src/app/insights/page.tsx` (header image removal), `src/app/projects/page.tsx` (header image removal), `src/app/ecosystem/page.tsx` (grid breakpoint/image header), `src/app/media/page.tsx` (grid breakpoint), `src/components/site/sections/profile.tsx` and `contact-profile-social.tsx` (centralize hardcoded path only if desired).

**Assets (future):** `public/sections/*` replacements/additions; possible `public/gallery/*` real replacements; possible `public/projects/*` real screenshots; remove/archive unused demo/fake assets.

**Tests (future):** `tests/unit/section-images.test.ts`, `tests/unit/project-images.test.ts`.

**No other files should be changed for this visual plan.**

## 19. Prioritized implementation roadmap

| Phase | Goal | Exact files/areas | Acceptance criteria | Risks |
|---|---|---|---|---|
| 1. Trust and authenticity | Remove fake-person/misleading visuals | `section-images.ts`, `faq.tsx`, `newsletter.tsx`, `linkedin-recommendations.tsx`, `case-studies` hero/featured usage, `work-with-me` page mapping, `insights`/`journal` mappings | No fake Al Aminn depictions remain in mapped public sections; no fake handshake/meeting/metrics scene | Visual gaps until replacements added; test updates |
| 2. Image-content alignment | Replace generic/weak images with purpose visuals/real screenshots | `section-images.ts`, `project-images.ts`, `site-data.ts`, `public/sections/*`, `public/gallery/*`, `public/projects/*` | Every homepage section image has a documented content match | Asset production delay; owner-provided photo dependency |
| 3. Smart grid/card redesign | Fix 1->3 jumps and card anatomy consistency | `ecosystem/page.tsx`, `case-studies.tsx` (home), `media/page.tsx`, shared card classes | Grids use 1/2/3 pattern where appropriate; cards align at 360/768/1024/1440 | Small layout regressions |
| 4. Premium design refinement | Unify visual rhythm/tokens | `section-primitives.tsx`, `page-hero.tsx`, `globals.css` (only if needed) | Consistent section spacing/type/image framing; no dead shape mapping | Wide visual ripple |
| 5. Responsive/technical QA | Verify real behavior | no source changes except fixes; test files | 8-viewpoint browser screenshots, axe/lighthouse checks, no broken images, section/project image tests pass | Needs browser/device access |

## 20. Outstanding questions requiring owner approval

1. Approve removal vs replacement for **FAQ**, **Recommendations**, **Newsletter**, **Case Studies header** (remove image preferred).
2. Confirm consent/caption for reuse of `gallery/event-colleague-outdoor.jpg` and `gallery/event-colleagues-group.jpg`.
3. Provide/approve professional real replacement for Work With Me/Career Journey (or allow temporary portrait reuse).
4. Provide clean press-kit portrait (or allow existing headshot reuse).
5. Provide clean real product screenshots for ALO Education/ALO Labs/TECH360 (if available).
6. Provide clean replacement for `gallery/dashboard.jpg` (no personal desktop clutter).
7. Confirm whether `/journal/social` and `/journal/research` should exist as real pages or be removed from sitemap/hub.
8. Approve whether to keep concept-illustration project covers until real screenshots exist.
9. Approve design direction: editorial/diagram-led, no fake-person imagery, no sci-fi spaceship/orb visuals.

---

**Change control statement (this task):** No application code, no image mappings, no assets, no config, no DB, no migrations, no dependencies, no services, no commits/push/deploy changed by this plan. Only this planning document was created (`docs/ALAMINN-SMART-VISUAL-REDESIGN-PLAN.md`), alongside the previously created untracked planning document `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` preserved.
