# ALO Image Audit & Replacement Plan

**Status:** Planning only — no code, mappings, assets, content, configuration, or database were changed.  
**Date:** 2026-12-13 (audit performed in workspace)  
**Site:** `https://alaminn.info`  
**Repository:** `tech360-bd/ALAMINN` (`https://github.com/tech360-bd/ALAMINN.git`)  
**Branch / HEAD:** `arena/ada7ddda-alaminn` @ `b13498e2a51c110b54071899056c6d99c9105e87` ("Harden admin AI history, MFA rollout, and chat/rate-limit controls")  
**Working tree at audit start/end:** clean (`git status --short` empty; no uncommitted changes).  
**Audit type:** Source-level static audit + actual image-content inspection of repository assets. No production access, no deployment, no image generation/download/replacement.

---

## 1. Scope and audit methodology

### What was inspected
- Full image-mapping implementation: `src/lib/section-images.ts` (all `SECTION_IMAGES` and `PAGE_IMAGES` entries), `src/lib/project-images.ts`, `src/lib/site-data.ts` (`GALLERY_ITEMS`), `src/lib/blur-placeholders.ts`.
- Every consuming public page/component for the mapped images (homepage sections, About, Work With Me, Projects, Case Studies, Insights, Journal, Ecosystem + 3 platform pages, Media, Higher Study home, English Learning home, Community).
- All other public routes discovered from `src/app/**/page.tsx` and `src/app/sitemap.ts` (higher-study/english-learning subpages, alamin-ai, intelligence/*, journal subpages, community subpages, content/legal/login/dashboard/settings/reports/newsletter-unsubscribe/contact/articles/expertise redirects).
- Direct image references outside mapping files (`rg` across `src/` for `/sections/`, `/gallery/`, `/brand/`, `/projects/`, `next/image`, `<img`, `background-image`, `url(`).
- Actual visual content of every image in `public/sections/` (29), `public/gallery/` (8), `public/brand/` (7), `public/projects/` (6) and `public/projects/alaminn-info/` (3) — 53 image files total — inspected via image reads.
- Dimensions/file sizes for all raster assets via a Python header parser (`PIL` not installed in sandbox; AVIF width parsed as 0 by the crude parser — parser limitation, not an asset defect). SHA-256 hashes used to confirm exact duplicates.
- Existing tests related to image mappings: `tests/unit/section-images.test.ts`, `tests/unit/project-images.test.ts`.

### What was NOT done (explicit limitations)
- **No live browser screenshot/visual QA.** Sandbox shell `curl` to `https://alaminn.info` returned `SSL_ERROR_SYSCALL`; page content was fetchable earlier via web fetch but not rendered. I could not verify rendered cropping, spacing, contrast, LCP, CLS, or mobile/desktop layout in a real browser. **Visual QA is not passed.**
- **No production/runtime inspection.** No server, PM2, Nginx, Docker, DB, or env access.
- **No image edits/replacements/generation/downloads.**
- **No code/config/content/schema changes.**
- DB-managed runtime images (project/case-study/article covers, journal/family covers, higher-study destination/story/event images, English-learning course hero/tutor avatar) were traced to code fields but their current DB values could not be inspected (no DB access).

---

## 2. Complete image inventory

### 2.1 Static assets (repository)

| Path | Type | Dimensions (WxH) | Ratio | Size (bytes) | Actual content (inspected) | Used by mapping/code? |
|---|---|---:|---:|---:|---|---|
| `public/sections/owner-profile-tech.jpg` | JPEG | 686x1200 | 0.572 (tall) | 135,124 | AI-generated stylized person in profile with glasses, face merged with glowing blue circuit-board/digital elements. Synthetic "tech portrait", not a real photo. | YES — `SECTION_IMAGES.expertise`, `PAGE_IMAGES.aboutFocus` |
| `public/sections/owner-laptop-icons.jpg` | JPEG | 1024x1024 | 1.0 | 251,728 | AI-generated/synthetic marketing illustration: suited person typing on laptop with colorful floating app/marketing icons (charts, mail, globe, gears, target). Generic, no real person identity. | YES — `SECTION_IMAGES.myWork`, `PAGE_IMAGES.aboutExpertise`, `PAGE_IMAGES.projectsHero`, `PAGE_IMAGES.workWithMeServices` |
| `public/sections/owner-world-map.jpg` | JPEG | 1024x1536 | 0.667 (tall) | 422,203 | AI-generated world map over glowing city skyline with network lines, planes, chart/building icons. No person. Generic "global tech/data" visual. | YES — `SECTION_IMAGES.workSystem`, `PAGE_IMAGES.aboutPhilosophy`, `PAGE_IMAGES.workWithMeProcess` |
| `public/sections/impact.jpg` | JPEG | 1376x768 | 1.792 | 121,898 | AI-generated fake depiction of a man presented as Al Aminn pointing at rising bar-chart screen in boardroom with seated audience. Fabricated business-presentation scene. | YES — `SECTION_IMAGES.impact`, `PAGE_IMAGES.impactHero` |
| `public/sections/owner-circuit-city.jpg` | JPEG | 900x1600 | 0.562 (story) | 317,512 | AI-generated miniature city built on a circuit board (PCB) with neon lights/antennas. No person. Abstract tech ecosystem metaphor. | YES — `SECTION_IMAGES.ecosystem`, `PAGE_IMAGES.aboutEcosystem`, `PAGE_IMAGES.ecosystemHero` |
| `public/sections/owner-orb.jpg` | JPEG | 450x800 | 0.562 (story) | 68,043 | AI-generated sci-fi UI graphic: glowing orange core/orb surrounded by holographic panels, hexagons, rings, gibberish UI text. No person. Abstract/futuristic. | YES — `SECTION_IMAGES.caseStudies`, `PAGE_IMAGES.projectsCaseStudies`, `PAGE_IMAGES.insightsArticles`, `PAGE_IMAGES.caseStudiesHero` |
| `public/sections/recommendations.jpg` | JPEG | 1024x1024 | 1.0 | 101,384 | AI-generated fake depiction of "Al Aminn" shaking hands with another man in office lobby. Fabricated handshake/endorsement scene. | YES — `SECTION_IMAGES.recommendations` |
| `public/sections/owner-control-room.jpg` | JPEG | 1280x1600 | 0.8 (tall) | 289,834 | AI-generated sci-fi control room: two synthetic people looking at holographic spaceship/wireframe and dashboard screens. Not Al Aminn; fabricated scene. | YES — `SECTION_IMAGES.aloLabs`, `PAGE_IMAGES.projectsList`, `PAGE_IMAGES.aloLabs` |
| `public/sections/owner-network.jpg` | JPEG | 768x1376 | 0.558 (story) | 234,772 | AI-generated busy collage: network lines connecting people, dashboard screens, emoji/social icons, clocks, "SEND"/"15 Ideas" labels. No real person. Generic marketing-automation/network visual. | YES — `SECTION_IMAGES.audiencePathways`, `PAGE_IMAGES.insightsResources`, `PAGE_IMAGES.ecosystemProjects`, `PAGE_IMAGES.communityHero` |
| `public/sections/insights.jpg` | JPEG | 1264x848 | 1.491 | 116,692 | AI-generated fake depiction of "Al Aminn" writing in notebook at desk with laptop/books. Fabricated "thought leader" scene. | YES — `SECTION_IMAGES.insights`, `PAGE_IMAGES.insightsHero`, `PAGE_IMAGES.journalHero` |
| `public/sections/resources.jpg` | JPEG | 1376x768 | 1.792 | 126,542 | AI-generated fake depiction of "Al Aminn" reviewing printed checklist at desk with laptop/papers. Fabricated office scene. | YES — `SECTION_IMAGES.resources` |
| `public/sections/faq.jpg` | JPEG | 1376x768 | 1.792 | 86,899 | AI-generated fake depiction of "Al Aminn" in suit at table with large glowing blue question mark behind him. Cheesy literal FAQ visual. | YES — `SECTION_IMAGES.faq` |
| `public/sections/owner-scanner.jpg` | JPEG | 900x1600 | 0.562 (story) | 329,640 | AI-generated sci-fi circular scanner/tunnel with glowing blue core and mechanical rings. No person. Abstract. | YES — `SECTION_IMAGES.verification`, `PAGE_IMAGES.aloLabsGovernance` |
| `public/sections/owner-phone.jpg` | JPEG | 900x1600 | 0.562 (story) | 205,645 | AI-generated 3D render: smartphone with colorful floating app/image tiles around it. No person. Generic mobile/social visual. | YES — `SECTION_IMAGES.socialHub`, `PAGE_IMAGES.tech360Delivery` |
| `public/sections/newsletter.jpg` | JPEG | 1024x1024 | 1.0 | 107,124 | AI-generated fake depiction of "Al Aminn" typing on laptop with glowing envelope icon overlay. Fabricated scene. | YES — `SECTION_IMAGES.newsletter` |
| `public/sections/work-with-me.jpg` | JPEG | 1376x768 | 1.792 | 109,060 | AI-generated fake depiction of "Al Aminn" pointing at flowchart on whiteboard while another synthetic man watches. Fabricated consulting/training scene. | YES — `PAGE_IMAGES.workWithMeEngagements` |
| `public/sections/case-studies.jpg` | JPEG | 1024x1024 | 1.0 | 241,884 | AI-generated fake depiction of "Al Aminn" at laptop with glowing blue orb and floating app icons. Fabricated scene. | YES — `PAGE_IMAGES.caseStudiesFeatured` |
| `public/sections/tech360.jpg` | JPEG | 768x1024 | 0.75 (tall) | 147,212 | AI-generated abstract tech illustration: laptop with vertical light beam rising from screen, connected nodes/circuit elements. No person. Generic tech-platform visual. | YES — `PAGE_IMAGES.tech360` |
| `public/sections/english-learning.jpg` | JPEG | 1408x768 | 1.833 | 168,165 | AI-generated illustration: open book with glowing blue/orange speech bubbles rising from pages. No person. Thematic match to English learning. | YES — `PAGE_IMAGES.englishLearning` |
| `public/sections/alo-labs.jpg` | JPEG | 1264x848 | 1.491 | 146,210 | AI-generated fake depiction of "Al Aminn" standing in front of dashboard/chart wall screens. Fabricated "command center" scene. | NO mapping reference found. Unused static asset. |
| `public/sections/audience-pathways.jpg` | JPEG | 1264x848 | 1.491 | 100,003 | AI-generated fake depiction of "Al Aminn" holding tablet with charts in office; synthetic woman in background. Fabricated scene. | NO mapping reference found. Unused static asset. |
| `public/sections/ecosystem.jpg` | JPEG | 1152x720 | 1.6 | 283,531 | AI-generated miniature circuit-board city (similar concept to `owner-circuit-city.jpg`, different composition/size). No person. | NO mapping reference found. Unused static asset (near-duplicate concept). |
| `public/sections/hero.jpg` | JPEG | 1264x848 | 1.491 | 104,937 | AI-generated fake "executive portrait" of a man presented as Al Aminn in navy suit with blurred city-night bokeh. Synthetic person. | NO mapping reference found. Unused static asset. |
| `public/sections/latest-updates.jpg` | JPEG | 1376x768 | 1.792 | 99,033 | AI-generated fake depiction of "Al Aminn" at desk with laptop (similar to insights/resources). Fabricated scene. | NO mapping reference found. Unused static asset. |
| `public/sections/my-work.jpg` | JPEG | 1264x848 | 1.491 | 128,688 | AI-generated fake depiction of "Al Aminn" at laptop in office with blurred colleagues. Fabricated scene. | NO mapping reference found. Unused static asset. |
| `public/sections/social-hub.jpg` | JPEG | 1080x1920 | 0.562 | 256,572 | AI-generated 3D render of smartphone with floating app/image tiles. Same concept as `owner-phone.jpg`, different dimensions/file. | NO mapping reference found. Unused static asset (near-duplicate concept). |
| `public/sections/verification.jpg` | JPEG | 1200x750 | 1.6 | 267,348 | AI-generated sci-fi circular scanner/core image. Same concept as `owner-scanner.jpg`, different dimensions/aspect. | NO mapping reference found. Unused static asset (near-duplicate concept). |
| `public/sections/work-system.jpg` | JPEG | 843x1264 | 0.667 | 265,402 | AI-generated fake depiction of "Al Aminn" looking down at holographic world-map/city model. Fake person + similar concept to `owner-world-map.jpg`. | NO mapping reference found. Unused static asset. |
| `public/sections/expertise.jpg` | JPEG | 784x1371 | 0.572 | 227,936 | AI-generated illustration: glowing "AI" chip/circuit board in blue/orange palette. No person. Generic AI/tech visual. | NO mapping reference found. Unused static asset. |
| `public/gallery/professional-portrait.jpg` | JPEG | 1280x1280 | 1.0 | 99,479 | Genuine studio headshot of Al Aminn in dark suit and tie, white/light background. Real photograph. | YES — `SECTION_IMAGES.hero`, `SECTION_IMAGES.contactFinale`, `PAGE_IMAGES.aboutHero`, `PAGE_IMAGES.mediaHero`, `GALLERY_ITEMS[0]` |
| `public/gallery/professional-lifestyle.jpg` | JPEG | 960x960 | 1.0 | 212,773 | Genuine photograph of Al Aminn in blue suit by rooftop pool/resort setting (sunglasses, lifestyle). Real photograph; casual/luxury context. | YES — `PAGE_IMAGES.mediaPressKit`, `GALLERY_ITEMS[4]`; also identical to `public/brand/portrait-lifestyle.jpg` |
| `public/gallery/event-photo.jpg` | JPEG | 722x960 | 0.752 | 106,393 | Genuine photograph of Al Aminn outdoors in evening, on a phone call, striped shirt/waistcoat. Real candid photo. | YES — `SECTION_IMAGES.workWithMe`, `PAGE_IMAGES.aboutCareer`, `PAGE_IMAGES.workWithMeHero`, `GALLERY_ITEMS[5]` |
| `public/gallery/workspace-university-desk.jpg` | JPEG | 960x1280 | 0.75 | 146,289 | Genuine photograph of Al Aminn seated at university information desk (UK Universities/University of Hull/Premier Bank banners visible). Real event/workspace photo. | YES — `PAGE_IMAGES.aloEducation`, `GALLERY_ITEMS[1]` |
| `public/gallery/campus-hero.jpg` | JPEG | 1376x768 | 1.792 | 290,184 | Genuine photograph of a university campus/quadrangle (Gothic stone building, green lawn, overcast sky). No person. Real place photo. | YES — `PAGE_IMAGES.aloEducationCampus`, `PAGE_IMAGES.higherStudy` |
| `public/gallery/event-colleague-outdoor.jpg` | JPEG | 1536x2048 | 0.75 | 359,653 | Genuine photograph of Al Aminn standing outdoors with a colleague (another suited man) in front of modern building. Real professional event photo. | YES — `GALLERY_ITEMS[2]` only (not used in page section mapping) |
| `public/gallery/event-colleagues-group.jpg` | JPEG | 1200x1600 | 0.75 | 322,682 | Genuine photograph of three suited men (Al Aminn center) by rooftop pool. Real photo; social/professional context. | YES — `GALLERY_ITEMS[3]` only (not used in page section mapping) |
| `public/gallery/dashboard.jpg` | JPEG | 1800x1171 | 1.537 | 216,092 | Genuine desktop screenshot showing macOS desktop with browser open to `alaminn.info/higher-study` plus visible local files/folders/terminal/WhatsApp/Telegram/downloads. Real screenshot but contains personal desktop clutter and internal-looking file names. | YES — `GALLERY_ITEMS[6]` only |
| `public/brand/portrait.jpg` | JPEG | 1280x1280 | 1.0 | 99,479 | Genuine studio headshot of Al Aminn (identical bytes to `public/gallery/professional-portrait.jpg`). | YES — direct refs in `src/components/site/sections/profile.tsx`, `src/components/site/sections/contact-profile-social.tsx`; SEO default in `src/lib/seo/page-metadata.ts`, `src/lib/higher-study/seo.ts`, `src/lib/english-learning/seo.ts`, `src/app/layout.tsx` |
| `public/brand/portrait.png` | PNG | 1280x1280 | 1.0 | 100,680 | Same portrait image content (PNG variant). | No direct code ref found; asset variant. |
| `public/brand/portrait.webp` | WEBP | 1280x1280 | 1.0 | 67,254 | Same portrait image content (WebP variant). | No direct code ref found; asset variant. |
| `public/brand/portrait.avif` | AVIF | (parser reported 0x1280; file exists) | unknown | 53,705 | Same portrait image content (AVIF variant). | No direct code ref found; asset variant. |
| `public/brand/portrait-lifestyle.jpg` | JPEG | 960x960 | 1.0 | 212,773 | Genuine lifestyle photo (identical bytes to `public/gallery/professional-lifestyle.jpg`). | YES — direct ref in `src/components/site/sections/profile.tsx` |
| `public/brand/portrait-lifestyle.webp` | WEBP | 960x960 | 1.0 | 237,536 | Same lifestyle image content (WebP). | No direct code ref found. |
| `public/brand/portrait-lifestyle.avif` | AVIF | (parser reported 0x960; file exists) | unknown | 186,244 | Same lifestyle image content (AVIF). | No direct code ref found. |
| `public/projects/alo-education-cover.jpg` | JPEG | 1376x768 | 1.792 | 116,949 | AI-generated 3D concept illustration: holographic globe connected to stylized campus building, servers/panels. No real person. Labeled in code as concept illustration. | YES — `src/lib/project-images.ts` fallback for `alo-education` |
| `public/projects/alo-labs-agent-hub-cover.jpg` | JPEG | 1376x768 | 1.792 | 158,493 | AI-generated 3D concept illustration: glowing orb/core inside glass chamber with orbiting nodes. No real person. | YES — `project-images.ts` fallback for `alo-labs-agent-hub` |
| `public/projects/english-ai-cover.jpg` | JPEG | 1376x768 | 1.792 | 220,892 | AI-generated concept illustration: open book with speech bubbles/sound waves flowing into neural network lines. No real person. | YES — `project-images.ts` fallback for `english-ai` |
| `public/projects/icla-global-academy-cover.jpg` | JPEG | 1376x768 | 1.792 | 155,737 | AI-generated 3D concept illustration: glass/timber academy building with glowing staircase/cards. No real person. | YES — `project-images.ts` fallback for `icla-global-academy` |
| `public/projects/tech360-cover.jpg` | JPEG | 1376x768 | 1.792 | 162,116 | AI-generated 3D concept illustration: layered translucent software panels above circuit board (code/workflow/charts). No real person. | YES — `project-images.ts` fallback for `tech360` |
| `public/projects/alaminn-info-cover.jpg` | JPEG | 1440x900 | 1.6 | 121,528 | Real screenshot/composition of alaminn.info homepage hero (shows real portrait + headline + operating model). Contains real person photo embedded in site UI. | YES — `project-images.ts` fallback for `alaminn-info` |
| `public/projects/alaminn-info/demo-projects.jpg` | JPEG | 1440x900 | 1.6 | 104,103 | Screenshot of alaminn.info Projects page (includes current AI-generated laptop-icons hero image in view). Real screenshot of site. | NO code reference found (orphaned). |
| `public/projects/alaminn-info/demo-case-study.jpg` | JPEG | 1440x900 | 1.6 | 59,996 | Screenshot of alaminn.info case-study detail page. Real screenshot of site. | NO code reference found (orphaned). |
| `public/projects/alaminn-info/demo-journal.jpg` | JPEG | 1440x900 | 1.6 | 68,754 | Screenshot of alaminn.info Journal page (includes current AI-generated insights/fake-person image). Real screenshot of site. | NO code reference found (orphaned). |
| `public/logo.svg` | SVG | - | - | 673 | Brand logo mark (SVG). | Brand asset (favicon/manifest references exist); not a section-content photo. |
| `public/favicon.svg` | SVG | - | - | 1,097 | Favicon. | Layout/manifest metadata. |

### 2.2 Direct image references outside mapping files (public-facing)

| Source file | Reference | Notes |
|---|---|---|
| `src/components/site/sections/profile.tsx` | `/brand/portrait.jpg`, `/brand/portrait-lifestyle.jpg` | Hardcoded `next/image` (not in section-images map). Real-person photos. |
| `src/components/site/sections/contact-profile-social.tsx` | `/brand/portrait.jpg` | Hardcoded `next/image`. Real-person photo. |
| `src/lib/site-data.ts` | 7x `/gallery/*` | `GALLERY_ITEMS` consumed by `src/components/site/sections/photo-gallery.tsx` and lightbox. |
| `src/lib/seo/page-metadata.ts` | `https://alaminn.info/brand/portrait.jpg` | `DEFAULT_SHARE_IMAGE` (OG/Twitter fallback). |
| `src/lib/higher-study/seo.ts` | `https://alaminn.info/brand/portrait.jpg` | Higher-study SEO default share image. |
| `src/lib/english-learning/seo.ts` | `https://alaminn.info/brand/portrait.jpg` | English-learning SEO default share image. |
| `src/app/layout.tsx` | `https://alaminn.info/brand/portrait.jpg` | OG/Twitter metadata image. |
| `src/lib/project-images.ts` | 6x `/projects/*-cover.jpg` | Fallback project covers. |
| `src/lib/family/content.ts` | `/gallery/professional-lifestyle.jpg` | Family page heroImage (DB content can override; default is this path). |
| `src/components/site/sections/photo-gallery.tsx` | uses `GALLERY_ITEMS` | Renders real gallery photos. |
| `src/app/icon.tsx`, `src/app/apple-icon.tsx`, `src/app/manifest.ts` | logo/icon generation refs | App icons/manifest, not marketing section photos. |
## 3. Page-by-page audit and replacement matrix

Legend: **Classification** = Genuine photo / AI-generated fake person / AI-generated illustration / AI-generated concept illustration / Screenshot (real) / Brand asset.  
**New asset required** = whether a new asset (screenshot/illustration/photo) must be produced; "No" means an existing repo asset or "remove image" can be used.

### 3.1 Homepage (`/`) — `src/app/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/` | Hero (operating-model portrait) | `src/components/site/sections/hero.tsx` | `SECTION_IMAGES.hero` | `/gallery/professional-portrait.jpg` | Genuine photo | Studio headshot of Al Aminn in dark suit/tie on light background. | No authenticity issue. Minor repetition (same portrait used in About hero, Media hero, Contact Finale, Profile/brand contexts). Acceptable for hero. | Keep `/gallery/professional-portrait.jpg` (or switch to `/brand/portrait.jpg` only for consistency; files are identical bytes). | Existing photo (keep) | Real, professional, matches personal brand hero. | No | Low |
| `/` | Expertise | `src/components/site/sections/expertise.tsx` | `SECTION_IMAGES.expertise` | `/sections/owner-profile-tech.jpg` | AI-generated fake person / synthetic portrait | Stylized synthetic man in profile with glasses merged with glowing blue circuit board. Not a real photo of Al Aminn. | **Critical authenticity mismatch.** Fake-person depiction; generic "AI face" trope; does not represent 8 business/operations/sales/education/CRM modules. | Proposed new asset: `public/sections/expertise-8-capabilities-illustration.webp` (see Creative Brief #CB-01). | New illustration | Neutral, non-person visual that actually explains the 8-module system without impersonating Al Aminn. | Yes | Critical |
| `/` | My Work | `src/components/site/sections/my-work.tsx` | `SECTION_IMAGES.myWork` | `/sections/owner-laptop-icons.jpg` | AI-generated illustration (synthetic person partially shown) | Suited figure at laptop with colorful floating marketing/app icons. Generic stock-AI marketing graphic. | Content mismatch (generic marketing icons, not end-to-end systems/case delivery). Synthetic person presence. Reused across 4 mapped sections. | Proposed new asset: `public/sections/my-work-systems-delivery-illustration.webp` (CB-02). | New illustration | Should represent operations/education/AI/CRM/growth delivery as a structured system map, not generic app icons. | Yes | High |
| `/` | Work System | `src/components/site/sections/work-system.tsx` | `SECTION_IMAGES.workSystem` | `/sections/owner-world-map.jpg` | AI-generated illustration | World map over glowing city with network lines and random icons. No person. | Weak relevance (global/world-map graphic does not explain 8-stage operating process). Reused across 3 sections. Generic. | Proposed new asset: `public/sections/work-system-8-stage-diagram.webp` (CB-03). | New illustration | A real 8-stage process diagram matches the section's actual "Understand -> ... -> Scale" content. | Yes | High |
| `/` | Impact | `src/components/site/sections/impact.tsx` | `SECTION_IMAGES.impact` | `/sections/impact.jpg` | AI-generated fake person | Synthetic man presented as Al Aminn pointing at rising bar charts in boardroom. Fabricated presentation scene. | **Critical authenticity + trust mismatch.** Fake person and fake "metrics" board conflict with evidence-led/no-fabricated-metrics claim. | Proposed new asset: `public/sections/impact-evidence-outcomes-illustration.webp` (CB-04). | New illustration | Neutral evidence/outcomes visual (checkpoints, governance, measured outcomes) with no fake person, no fake charts implying real metrics. | Yes | Critical |
| `/` | Ecosystem | `src/components/site/sections/ecosystem.tsx` | `SECTION_IMAGES.ecosystem` | `/sections/owner-circuit-city.jpg` | AI-generated illustration | Miniature city on circuit board (PCB), neon lights. | Generic abstract. Only loosely related to ecosystem/platforms. Reused across 3 sections. | Proposed new asset: `public/sections/ecosystem-alo-platform-map.webp` (CB-05). | New illustration | Ecosystem section needs a clear map of ALO Education / ALO Labs / TECH360 / Alaminn.info relationships. | Yes | High |
| `/` | Case Studies | `src/components/site/sections/case-studies.tsx` | `SECTION_IMAGES.caseStudies` | `/sections/owner-orb.jpg` | AI-generated abstract illustration | Glowing orange orb/core inside sci-fi UI panels/rings/gibberish text. | No case-study meaning. Abstract sci-fi decoration reused across 4 mappings. | Remove section image OR use `public/sections/case-studies-evidence-brief-illustration.webp` (CB-06). | New illustration / remove | Case studies should feel documentary/evidence-based; avoid sci-fi orb. If no asset available, no image is better than irrelevant image. | Yes (if replaced) | High |
| `/` | Recommendations | `src/components/site/sections/linkedin-recommendations.tsx` | `SECTION_IMAGES.recommendations` | `/sections/recommendations.jpg` | AI-generated fake person | Synthetic "Al Aminn" shaking hands with another man in office lobby. Fabricated handshake. | **Critical authenticity mismatch.** Fake endorsement/meeting implication; undermines testimonials trust. | Remove image (preferred) OR `public/sections/recommendations-verification-illustration.webp` (CB-07). | Remove / new illustration | Recommendations are text testimonials; no image is needed. Never depict a fake handshake. | No (if removed) | Critical |
| `/` | ALO Labs | `src/components/site/sections/alo-labs.tsx` | `SECTION_IMAGES.aloLabs` | `/sections/owner-control-room.jpg` | AI-generated illustration with synthetic people | Sci-fi control room with two synthetic people and holographic spaceship wireframe + dashboards. | Off-tone and misleading. "Spaceship" sci-fi visual does not match governed AI workflow/labs. Reused for projects/alo-labs page. | Proposed new asset: `public/sections/alo-labs-governed-workflow-illustration.webp` (CB-08). | New illustration | Should show governed AI workflow (request -> policy/approval -> human review -> audit log), no sci-fi, no fake people. | Yes | High |
| `/` | Audience Pathways | `src/components/site/sections/audience-pathways.tsx` | `SECTION_IMAGES.audiencePathways` | `/sections/owner-network.jpg` | AI-generated illustration | Busy collage of networks, dashboards, social icons, clocks, "15 Ideas"/"SEND" labels. | Generic/reused across 4 mappings. Weakly related to "audience pathways". Cluttered. | Proposed new asset: `public/sections/audience-pathways-journey-map.webp` (CB-09). | New illustration | Audience pathways needs a clear audience-journey diagram (student/partner/business/etc.). | Yes | High |
| `/` | Insights | `src/components/site/sections/insights.tsx` | `SECTION_IMAGES.insights` | `/sections/insights.jpg` | AI-generated fake person | Synthetic "Al Aminn" writing in notebook at desk. Fabricated scene. | **Critical authenticity mismatch.** Fake person; generic "writer" stock scene; reused for insights hero/journal hero. | Proposed new asset: `public/sections/insights-editorial-illustration.webp` (CB-10). | New illustration | Editorial/knowledge visual without fake person. Alternatively remove image from homepage section and keep text/cards. | Yes | Critical |
| `/` | Resources | `src/components/site/sections/resources.tsx` | `SECTION_IMAGES.resources` | `/sections/resources.jpg` | AI-generated fake person | Synthetic "Al Aminn" reviewing printed checklist at desk. Fabricated scene. | **Critical authenticity mismatch.** Fake person; generic stock scene. | Proposed new asset: `public/sections/resources-toolkit-illustration.webp` (CB-11). | New illustration | Toolkit/resource-library visual (documents/checklists/templates) without fake person. | Yes | Critical |
| `/` | FAQ | `src/components/site/sections/faq.tsx` | `SECTION_IMAGES.faq` | `/sections/faq.jpg` | AI-generated fake person | Synthetic "Al Aminn" with large glowing blue question mark behind him. | **Critical authenticity mismatch.** Fake person + cheesy literal question-mark prop; low trust. | Remove image (preferred) OR `public/sections/faq-editorial-illustration.webp` (CB-12). | Remove / new illustration | FAQ doesn't need a portrait; a clean editorial help icon/illustration or no image is better. | No (if removed) | Critical |
| `/` | Verification | `src/components/site/sections/verification.tsx` | `SECTION_IMAGES.verification` | `/sections/owner-scanner.jpg` | AI-generated abstract illustration | Sci-fi circular scanner tunnel with glowing blue core. | Abstract and weakly related to evidence verification. Reused for ALO Labs governance. | Proposed new asset: `public/sections/verification-audit-trail-illustration.webp` (CB-13). | New illustration | Verification should visualize evidence/audit trail/checklist/sign-off — concrete trust cues. | Yes | Medium |
| `/` | Work With Me | `src/components/site/sections/work-with-me.tsx` | `SECTION_IMAGES.workWithMe` | `/gallery/event-photo.jpg` | Genuine photo | Real photo of Al Aminn outdoors on phone call in evening. | Context mismatch. Casual phone-call photo is not the right tone for a strategic "Work With Me" engagement section. Cropping/focus may also cut subject depending on frame. | Proposed new asset: `public/gallery/professional-workspace-portrait.jpg` (real photo, needs owner-provided capture) OR reuse `/gallery/professional-portrait.jpg` temporarily. | Existing photo (temporary) / new genuine photo | Use a professional, context-appropriate real portrait or a neutral consultation illustration. Do not use casual call photo. | Maybe | Medium |
| `/` | Social Hub | `src/components/site/sections/social-hub.tsx` | `SECTION_IMAGES.socialHub` | `/sections/owner-phone.jpg` | AI-generated 3D illustration | Smartphone with floating app/image tiles. No person. | Mildly relevant (social/mobile) but generic AI render. Reused for TECH360 delivery. | Proposed new asset: `public/sections/social-hub-illustration.webp` (CB-14) OR keep with lower priority. | New illustration / keep | Acceptable low-priority; if replaced, use a branded social/channel map (no fake UI screenshots implying real accounts). | Optional | Low |
| `/` | Newsletter | `src/components/site/sections/newsletter.tsx` | `SECTION_IMAGES.newsletter` | `/sections/newsletter.jpg` | AI-generated fake person | Synthetic "Al Aminn" typing on laptop with glowing envelope icon overlay. | **Critical authenticity mismatch.** Fake person; cliché envelope overlay. | Remove image (preferred) OR `public/sections/newsletter-editorial-illustration.webp` (CB-15). | Remove / new illustration | Newsletter signup does not need a fake-person photo. A clean editorial mail/newsletter illustration or no image is enough. | No (if removed) | Critical |
| `/` | Contact Finale | `src/components/site/sections/contact-finale.tsx` | `SECTION_IMAGES.contactFinale` | `/gallery/professional-portrait.jpg` | Genuine photo | Studio headshot of Al Aminn. | No authenticity issue. Repetition with hero/about/media (acceptable but repetitive). | Keep. | Existing photo (keep) | Real and appropriate for contact/identity. | No | Low |

### 3.2 About (`/about`) — `src/app/about/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/about` | Hero (profile image) | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutHero` | `/gallery/professional-portrait.jpg` | Genuine photo | Studio headshot of Al Aminn. | No authenticity issue. Repeated. | Keep. | Existing photo (keep) | Real professional portrait. | No | Low |
| `/about` | Professional Focus | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutFocus` | `/sections/owner-profile-tech.jpg` | AI-generated fake person | Synthetic profile merged with circuit board. | **Critical authenticity mismatch.** Fake person; not relevant to 6 focus areas. Same bad asset as homepage Expertise. | Same as CB-01 (shared) or `public/sections/about-focus-illustration.webp` (CB-01 variant). | New illustration | Focus areas need a clean systems/capability visual, not a fake AI face. | Yes | Critical |
| `/about` | Career Journey | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutCareer` | `/gallery/event-photo.jpg` | Genuine photo | Real outdoor evening phone-call photo of Al Aminn. | Context mismatch. Casual/candid phone call does not represent career journey/professional milestones. | Reuse `/gallery/event-colleague-outdoor.jpg` (genuine professional event photo) **only if owner confirms context/caption accuracy**, else use `public/sections/career-journey-timeline-illustration.webp` (CB-16). | Existing photo (conditional) / new illustration | Career journey is best represented by a timeline/illustration; real event photo is acceptable only with accurate context. | Maybe | Medium |
| `/about` | Core Expertise | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutExpertise` | `/sections/owner-laptop-icons.jpg` | AI-generated illustration | Floating marketing icons around laptop; synthetic person partial. | Generic/reused; weak match for core expertise pillars. | Same as CB-02 (shared) or section-specific variant. | New illustration | Needs structured visual for 6 pillars, not generic app icons. | Yes | High |
| `/about` | Operating Philosophy | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutPhilosophy` | `/sections/owner-world-map.jpg` | AI-generated illustration | World map/city network graphic. | Generic/reused; no relation to philosophy/principles. | `public/sections/operating-philosophy-illustration.webp` (CB-17) or remove image. | New illustration / remove | Philosophy section is text/principles-driven; a principle diagram could work, otherwise remove. | Optional | Medium |
| `/about` | Ecosystem (CTA) | `src/app/about/page.tsx` | `PAGE_IMAGES.aboutEcosystem` | `/sections/owner-circuit-city.jpg` | AI-generated illustration | Circuit-board city. | Generic/reused; abstract. | Share CB-05 ecosystem map. | New illustration | Same ecosystem map as homepage/ecosystem page. | Yes | Medium |

### 3.3 Work With Me (`/work-with-me`) — `src/app/work-with-me/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/work-with-me` | Hero | `src/app/work-with-me/page.tsx` | `PAGE_IMAGES.workWithMeHero` | `/gallery/event-photo.jpg` | Genuine photo | Real outdoor evening phone-call photo. | Context mismatch (casual). Weak conversion/consulting signal for "start a conversation". | Use `/gallery/professional-portrait.jpg` temporarily OR new genuine professional consulting/workspace photo (`public/gallery/professional-consultation-portrait.jpg`, owner-provided). | Existing photo / new genuine photo | Hero should feel professional and approachable. No casual party/phone-call context. | Maybe | High |
| `/work-with-me` | Engagements | `src/app/work-with-me/page.tsx` | `PAGE_IMAGES.workWithMeEngagements` | `/sections/work-with-me.jpg` | AI-generated fake person | Synthetic "Al Aminn" pointing at flowchart whiteboard to another synthetic man. Fabricated meeting. | **Critical authenticity mismatch.** Fake person and fake client meeting. | `public/sections/engagements-collaboration-illustration.webp` (CB-18). | New illustration | Engagement options can be shown as a clean service/engagement map; no fake meeting scene. | Yes | Critical |
| `/work-with-me` | Services | `src/app/work-with-me/page.tsx` | `PAGE_IMAGES.workWithMeServices` | `/sections/owner-laptop-icons.jpg` | AI-generated illustration | Floating marketing icons around laptop. | Generic/reused. | Share CB-02 / service-specific variant. | New illustration | Service catalog should be specific and clean. | Yes | High |
| `/work-with-me` | Process | `src/app/work-with-me/page.tsx` | `PAGE_IMAGES.workWithMeProcess` | `/sections/owner-world-map.jpg` | AI-generated illustration | World map/city network. | Generic/reused. Process is not "world map". | Share CB-03 process diagram. | New illustration | Process = 8-stage/engagement process visual. | Yes | High |
### 3.4 Projects (`/projects`) — `src/app/projects/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/projects` | Hero | `src/app/projects/page.tsx` | `PAGE_IMAGES.projectsHero` | `/sections/owner-laptop-icons.jpg` | AI-generated illustration | Floating marketing icons around laptop. | Generic/reused. Doesn't represent real projects/case studies. | `public/sections/projects-portfolio-illustration.webp` (CB-19) or a real curated collage/screenshot of actual project work (owner-provided). | New illustration / real screenshot | Projects page should show real work evidence or a neutral portfolio visual. | Yes | High |
| `/projects` | Case Studies (header) | `src/app/projects/page.tsx` | `PAGE_IMAGES.projectsCaseStudies` | `/sections/owner-orb.jpg` | AI-generated abstract | Sci-fi orb/core UI. | No case-study meaning. Reused. | Share CB-06 or remove header image. | New illustration / remove | Same case-study evidence issue. | Yes (if replaced) | Medium |

**Project cards (dynamic):** `ProjectCard` uses `projectCover()` which resolves DB cover/coverImage first, then falls back to `projectHero()` / `src/lib/project-images.ts` defaults. DB-managed covers cannot be inspected without DB; fallback covers audited below.

### 3.5 Project detail (`/projects/[slug]`) — `src/app/projects/[slug]/page.tsx`, `src/components/site/project/project-case-study.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/projects/[slug]` | Hero/cover (fallback) | `src/lib/project-images.ts` via `projectHero()` | `PROJECT_IMAGES.<slug>.cover` | Per slug (see 3.5a) | AI-generated concept illustrations (except alaminn.info) | See inventory. | Concept illustrations are acceptable only when clearly labeled (they are labeled in code/caption) and not presented as real product screenshots. Some are generic sci-fi (ALO Labs). | Keep where acceptable with clear "concept illustration" caption; replace with real product screenshots when available. | Existing screenshot / new real screenshot | Real screenshots are better evidence for real projects. | Maybe (per project) | Medium |

#### 3.5a Project cover fallbacks (`src/lib/project-images.ts`)

| Slug | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | New asset required | Priority |
|---|---|---|---|---|---|---|---|---:|---|
| `alo-education` | `/projects/alo-education-cover.jpg` | AI-generated concept illustration | Holographic globe linked to stylized campus building/servers. | Generic concept art; acceptable as labeled concept illustration but not real product evidence. | Real screenshot of ALO Education platform/dashboard (owner-provided) `public/projects/alo-education-cover-real.webp`; keep concept only until real screenshot exists. | Real screenshot (future) | Yes | Medium |
| `alo-labs-agent-hub` | `/projects/alo-labs-agent-hub-cover.jpg` | AI-generated concept illustration | Glowing orb/core in glass chamber. | Too abstract/sci-fi even for concept illustration; weakly communicates "agent hub/governed AI". | Real screenshot of ALO Labs product/UI if available, else `public/projects/alo-labs-agent-hub-cover-v2.webp` (CB-20). | Real screenshot / new illustration | Yes | Medium |
| `english-ai` | `/projects/english-ai-cover.jpg` | AI-generated concept illustration | Open book with speech bubbles/waves into neural network. | Thematically reasonable. Labeled concept illustration. | Keep until real product screenshot exists. | Keep | No | Low |
| `icla-global-academy` | `/projects/icla-global-academy-cover.jpg` | AI-generated concept illustration | Glass/timber academy building with glowing staircase/cards. | Thematically reasonable. Labeled concept illustration. | Keep until real product screenshot exists. | Keep | No | Low |
| `tech360` | `/projects/tech360-cover.jpg` | AI-generated concept illustration | Layered translucent software panels above circuit board. | Generic but acceptable as labeled concept illustration. | Real TECH360/product screenshot preferred (`public/projects/tech360-cover-real.webp`). | Real screenshot (future) | Yes | Low |
| `alaminn-info` | `/projects/alaminn-info-cover.jpg` | Real screenshot/composition | Alaminn.info homepage hero screenshot with real portrait and operating model. | Good (real site screenshot). May become stale after visual changes; currently contains real portrait (not fake). | Keep, but refresh after approved image/system changes. | Existing screenshot (refresh later) | No (refresh later) | Low |

**Orphaned demo screenshots (not referenced in source):** `public/projects/alaminn-info/demo-case-study.jpg`, `demo-journal.jpg`, `demo-projects.jpg` — real screenshots of site pages but contain current AI/fake-person imagery and are unused. Recommend remove or move to docs-only evidence folder in future cleanup; do not use as public assets.

### 3.6 Case Studies (`/case-studies`) — `src/app/case-studies/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/case-studies` | Hero | `src/app/case-studies/page.tsx` | `PAGE_IMAGES.caseStudiesHero` | `/sections/owner-orb.jpg` | AI-generated abstract | Sci-fi orb/core. | Abstract, no case-study meaning. Reused. | Share CB-06 or remove. | New illustration / remove | Evidence-first page should avoid sci-fi decoration. | Yes (if replaced) | High |
| `/case-studies` | Featured (section header) | `src/app/case-studies/page.tsx` | `PAGE_IMAGES.caseStudiesFeatured` | `/sections/case-studies.jpg` | AI-generated fake person | Synthetic "Al Aminn" at laptop with glowing orb and app icons. | **Critical authenticity mismatch.** Fake person; fabricated scene; also reused as case-study visual. | Share CB-06 or remove. | New illustration / remove | No fake person. | Yes (if replaced) | Critical |

Case study cards use DB `coverImage` (dynamic) — not auditable without DB. Case study detail page (`/case-studies/[slug]`) uses DB cover image; no static mapping.

### 3.7 Insights (`/insights`) — `src/app/insights/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/insights` | Hero | `src/app/insights/page.tsx` | `PAGE_IMAGES.insightsHero` | `/sections/insights.jpg` | AI-generated fake person | Synthetic "Al Aminn" writing in notebook. | **Critical authenticity mismatch.** | Share CB-10. | New illustration | Editorial visual without fake person. | Yes | Critical |
| `/insights` | Articles (section header) | `src/app/insights/page.tsx` | `PAGE_IMAGES.insightsArticles` | `/sections/owner-orb.jpg` | AI-generated abstract | Sci-fi orb/core. | Abstract/reused; no relation to articles. | Remove image (header already has text) or use small editorial icon/illustration. | Remove / new illustration | The header is text-driven; image adds clutter. | No (if removed) | Medium |
| `/insights` | Resources (section header) | `src/app/insights/page.tsx` | `PAGE_IMAGES.insightsResources` | `/sections/owner-network.jpg` | AI-generated illustration | Busy network/dashboard/social-icon collage. | Generic/reused; not "resources". | Remove image or use CB-11 small variant. | Remove / new illustration | Avoid repeated network collage. | No (if removed) | Medium |

### 3.8 Journal (`/journal`) — `src/app/journal/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/journal` | Hero | `src/app/journal/page.tsx` | `PAGE_IMAGES.journalHero` | `/sections/insights.jpg` | AI-generated fake person | Synthetic "Al Aminn" writing in notebook. | **Critical authenticity mismatch.** Fake person reused from insights. | Share CB-10 / journal-specific editorial illustration. | New illustration | Journal should feel authentic/personal; fake writing-scene photo contradicts that. | Yes | Critical |

`/journal/life`, `/journal/travel`, `/journal/family` pages use `JournalListing`/family hero components — no static marketing images. `/journal/social` and `/journal/research` are linked in sitemap/hub but **no corresponding page files exist** under `src/app/journal/` (route-gap finding, not image issue). `/journal/[slug]` and `/journal/family/[id]` use DB cover images (dynamic).

### 3.9 Ecosystem (`/ecosystem` and platform pages)

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/ecosystem` | Hero | `src/app/ecosystem/page.tsx` | `PAGE_IMAGES.ecosystemHero` | `/sections/owner-circuit-city.jpg` | AI-generated illustration | Circuit-board city. | Generic abstract; reused. | Share CB-05. | New illustration | Needs real ecosystem map. | Yes | High |
| `/ecosystem` | Platform cards (ALO Education) | `src/app/ecosystem/page.tsx` | `PLATFORM_IMAGES["alo-education"]` = `PAGE_IMAGES.aloEducation` | `/gallery/workspace-university-desk.jpg` | Genuine photo | Real photo of Al Aminn at UK university information desk. | Good match. Real and relevant. | Keep. | Existing photo | Authentic education-event context. | No | Low |
| `/ecosystem` | Platform cards (ALO Labs) | `src/app/ecosystem/page.tsx` | `PLATFORM_IMAGES["alo-labs"]` = `PAGE_IMAGES.aloLabs` | `/sections/owner-control-room.jpg` | AI-generated sci-fi scene | Holographic spaceship + dashboards + synthetic people. | Off-tone/sci-fi; not governed AI workflow. | Share CB-08. | New illustration | Same ALO Labs issue. | Yes | High |
| `/ecosystem` | Platform cards (TECH360) | `src/app/ecosystem/page.tsx` | `PLATFORM_IMAGES["tech360"]` = `PAGE_IMAGES.tech360` | `/sections/tech360.jpg` | AI-generated abstract tech illustration | Laptop with light beam and network nodes. | Generic, but mildly relevant. No fake person. | Keep temporarily or replace with real TECH360 delivery screenshot (owner-provided). | Keep / real screenshot | Lower risk than fake-person images. | Optional | Low |
| `/ecosystem` | All Projects in the Ecosystem | `src/app/ecosystem/page.tsx` | `PAGE_IMAGES.ecosystemProjects` | `/sections/owner-network.jpg` | AI-generated illustration | Busy network/social/dashboard collage. | Generic/reused; cluttered. | Remove or share CB-05 ecosystem map. | Remove / new illustration | Section is project cards; image is unnecessary. | No (if removed) | Medium |
| `/ecosystem/alo-education` | Hero/cover | `src/app/ecosystem/alo-education/page.tsx` | `PAGE_IMAGES.aloEducation` | `/gallery/workspace-university-desk.jpg` | Genuine photo | Real university desk photo. | Good match. | Keep. | Existing photo | Real and relevant. | No | Low |
| `/ecosystem/alo-education` | "What the platform delivers" | `src/app/ecosystem/alo-education/page.tsx` | `PAGE_IMAGES.aloEducationCampus` | `/gallery/campus-hero.jpg` | Genuine photo | Real UK campus/quadrangle. | Good match. | Keep. | Existing photo | Real and relevant. | No | Low |
| `/ecosystem/alo-labs` | Hero/cover | `src/app/ecosystem/alo-labs/page.tsx` | `PAGE_IMAGES.aloLabs` | `/sections/owner-control-room.jpg` | AI-generated sci-fi scene | Spaceship + dashboards + synthetic people. | Off-tone, sci-fi, fake people. | Share CB-08. | New illustration | Same ALO Labs issue. | Yes | High |
| `/ecosystem/alo-labs` | "What the platform delivers" | `src/app/ecosystem/alo-labs/page.tsx` | `PAGE_IMAGES.aloLabsGovernance` | `/sections/owner-scanner.jpg` | AI-generated abstract | Sci-fi circular scanner. | Abstract/weak for governance. | Share CB-13 (governance/audit visual) or CB-08 variant. | New illustration | Governance needs concrete approval/audit visual. | Yes | Medium |
| `/ecosystem/tech360` | Hero/cover | `src/app/ecosystem/tech360/page.tsx` | `PAGE_IMAGES.tech360` | `/sections/tech360.jpg` | AI-generated abstract tech illustration | Laptop with light beam and nodes. | Generic but mildly relevant. No fake person. | Keep temporarily or real screenshot. | Keep / real screenshot | Low risk. | Optional | Low |
| `/ecosystem/tech360` | "What TECH360 delivers" | `src/app/ecosystem/tech360/page.tsx` | `PAGE_IMAGES.tech360Delivery` | `/sections/owner-phone.jpg` | AI-generated 3D illustration | Phone with floating app tiles. | Weak match for software/CRM/automation delivery; more "mobile apps/social". | Real product screenshot or `public/sections/tech360-delivery-illustration.webp` (CB-21). | Real screenshot / new illustration | Delivery section should show systems/dashboards/workflow delivery, not generic phone apps. | Yes | Medium |
### 3.10 Media (`/media`) — `src/app/media/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/media` | Hero | `src/app/media/page.tsx` | `PAGE_IMAGES.mediaHero` | `/gallery/professional-portrait.jpg` | Genuine photo | Studio headshot of Al Aminn. | Good. Repeated but appropriate. | Keep. | Existing photo | Correct for press/media identity. | No | Low |
| `/media` | Press Kit photo | `src/app/media/page.tsx` | `PAGE_IMAGES.mediaPressKit` | `/gallery/professional-lifestyle.jpg` | Genuine photo | Real photo of Al Aminn in blue suit beside rooftop pool (resort/lifestyle). | Context mismatch. Press kit should provide a professional/editorial-usable image, not a pool/resort lifestyle photo. | Replace with `/gallery/professional-portrait.jpg` (existing) OR a dedicated press-kit headshot/half-body portrait (`public/gallery/press-kit-portrait.jpg`, owner-provided). | Existing photo / new genuine photo | Editors need a clean professional portrait. | Maybe | High |

### 3.11 Higher Study (`/higher-study`) — `src/app/higher-study/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/higher-study` | Hero image (below CTA) | `src/app/higher-study/page.tsx` | `PAGE_IMAGES.higherStudy` | `/gallery/campus-hero.jpg` | Genuine photo | Real UK campus/quadrangle photo. | Good thematic match. | Keep. | Existing photo | Real and relevant to international higher study. | No | Low |

### 3.12 English Learning (`/english-learning`) — `src/app/english-learning/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/english-learning` | Hero image | `src/app/english-learning/page.tsx` | `PAGE_IMAGES.englishLearning` | `/sections/english-learning.jpg` | AI-generated illustration | Open book with glowing blue/orange speech bubbles rising from pages. | Thematic match is acceptable. No fake person. Slightly generic AI style, but not a credibility problem. | Keep (acceptable) or replace with purpose-made non-AI-look illustration later. | Keep / optional new illustration | Relevant and non-deceptive. Lower priority than fake-person images. | Optional | Low |

### 3.13 Community (`/community`) — `src/app/community/page.tsx`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/community` | Hero card image | `src/app/community/page.tsx` | `PAGE_IMAGES.communityHero` | `/sections/owner-network.jpg` | AI-generated illustration | Busy network/dashboard/social icon collage. | Generic/reused. "Community" is people/groups; this looks like marketing automation clutter. | Use genuine photo `public/gallery/event-colleagues-group.jpg` **only with confirmed consent/caption** OR `public/sections/community-groups-illustration.webp` (CB-22). | Conditional existing photo / new illustration | Community should feel human/trustworthy. If using real group photo, get consent and caption accurately (no invented relationships). | Maybe | Medium |

### 3.14 Homepage non-mapped image sections (direct references)

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/` | Profile (About block) main portrait | `src/components/site/sections/profile.tsx` | (hardcoded) | `/brand/portrait.jpg` | Genuine photo | Studio headshot of Al Aminn. Same as gallery portrait. | No authenticity issue. Hardcoded path bypasses mapping (maintenance drift risk). | Keep asset. Future implementation should consider routing through mapping/constants for consistency. | Existing photo | Real, professional. | No | Low |
| `/` | Profile (About block) secondary lifestyle | `src/components/site/sections/profile.tsx` | (hardcoded) | `/brand/portrait-lifestyle.jpg` | Genuine photo | Rooftop pool lifestyle portrait. | Context borderline for "executive profile" block but acceptable as "Beyond the desk" (caption already frames it). | Keep if "Beyond the desk" framing remains; otherwise replace with professional candid workspace photo. | Existing photo | Real photo; caption mitigates context. | No | Low |
| `/` | Contact Profile Social (card) | `src/components/site/sections/contact-profile-social.tsx` | (hardcoded) | `/brand/portrait.jpg` | Genuine photo | Studio headshot. | No issue. Hardcoded path. | Keep. | Existing photo | Real/professional. | No | Low |
| `/` | Photo Gallery | `src/components/site/sections/photo-gallery.tsx` + `src/lib/site-data.ts` | `GALLERY_ITEMS` (not in section-images.ts) | 7 gallery images | Genuine photos/screenshots | Real photos; dashboard is a real desktop screenshot. | `dashboard.jpg` contains cluttered personal desktop (local files, chat apps, "COMPLETE_PROJECT_HANDOVER..." filenames). Caption "Project dashboard — systems in action" is vague. `professional-lifestyle.jpg` and `event-colleagues-group.jpg` are resort/social context — fine for gallery but should not be reused as business proof. | Replace `gallery/dashboard.jpg` with a clean, cropped product screenshot (`public/gallery/higher-study-product-screenshot.jpg`, owner-captured) and update caption/alt. Keep other real photos; confirm consent for colleagues visible in group/outdoor photos. | New real screenshot / keep others | Gallery must remain real but also professional and privacy-safe. | Yes (dashboard replacement) | Medium |

### 3.15 Family (`/family`) — `src/app/family/page.tsx` + `src/lib/family/content.ts`

| Page | Section | Source file (consumer) | Mapping key | Current asset | Classification | Actual image content | Problem | Proposed replacement | Replacement type | Reason | New asset required | Priority |
|---|---|---|---|---|---|---|---|---|---|---:|---|
| `/family` | Hero (default) | `src/lib/family/content.ts` (default) | `page.heroImage` | `/gallery/professional-lifestyle.jpg` | Genuine photo | Rooftop pool lifestyle portrait. | Context is personal/lifestyle — may be acceptable for family page, but "family" page expectation is family context; this is a solo resort photo. | Owner-provided family-appropriate real photo (only with consent/privacy review) or neutral family illustration. Do not use unrelated stock/fake family image. | New genuine photo / illustration | Family page imagery should match actual family content and consent. | Yes | Medium |

Family member photos/posts are DB-managed (`member.photoUrl`, `post.imageUrl`) — cannot be audited without DB.

### 3.16 Other public pages with no static marketing image mapping

| Page | Static image audit result |
|---|---|
| `/alamin-ai` | No static marketing photo/section image found. |
| `/intelligence`, `/intelligence/*` (capabilities/contact/documentation/how-it-works/security/services/solutions) | No static marketing photo/section image found. |
| `/higher-study/*` subpages (all routes listed in sitemap and source) | No static marketing photo images; use gradient/text `PageHero` components. Dynamic DB images may appear (destinations/stories/events) — DB not inspected. |
| `/english-learning/*` subpages | No static marketing photo images; course hero and tutor avatar are DB-driven. |
| `/community/sign-in`, `/community/settings`, `/community/groups/*` | No static marketing photo images found. |
| `/journal/life`, `/journal/travel`, `/journal/family`, `/journal/[slug]`, `/journal/family/[id]` | No static marketing photo images found (dynamic covers possible). |
| `/journal/social`, `/journal/research` | **Route gap:** linked in sitemap/hub but no `page.tsx` exists in source. No image to audit. |
| `/articles/[slug]` | Dynamic cover image (`coverMedia`) via `CoverImage` component. No static mapping. |
| `/case-studies/[slug]` | Dynamic DB cover image. No static mapping. |
| `/projects/[slug]` | Uses resolved project hero/cover (DB first, then `project-images.ts` fallback) — fallback audited above. |
| `/content/[slug]` | Dynamic CMS content. No static marketing image mapping. |
| `/login`, `/dashboard`, `/console`, `/reports`, `/settings` | No static marketing image mapping (functional pages). |
| `/legal/privacy`, `/legal/terms`, `/newsletter/unsubscribe` | No static marketing image mapping. |
| `/contact` redirect -> `/work-with-me` | No image. |
| `/articles` redirect -> `/insights` | No image. |
| `/expertise` redirect -> `/about` | No image. |
## 4. Reuse and repetition audit

### 4.1 Images reused across multiple mapped locations

| Asset | Used in (mapping keys / consumers) | Count | Assessment |
|---|---|---:|---|
| `/gallery/professional-portrait.jpg` | `SECTION_IMAGES.hero`, `SECTION_IMAGES.contactFinale`, `PAGE_IMAGES.aboutHero`, `PAGE_IMAGES.mediaHero`, `GALLERY_ITEMS[0]` (+ `brand/portrait.jpg` is identical and used in profile/contact-profile-social/SEO/layout) | 5 mapped + 5 direct/SEO refs | **Acceptable repetition** for identity portrait. Real and consistent. Consider using one canonical path (`/brand/portrait.jpg` or `/gallery/professional-portrait.jpg`) to reduce duplication. |
| `/gallery/event-photo.jpg` | `SECTION_IMAGES.workWithMe`, `PAGE_IMAGES.aboutCareer`, `PAGE_IMAGES.workWithMeHero`, `GALLERY_ITEMS[5]` | 4 | **Unacceptable context reuse.** Casual phone-call photo is reused in Work With Me hero, About Career Journey, homepage Work With Me, and gallery. Replace at least the 3 marketing-section uses. |
| `/sections/owner-profile-tech.jpg` | `SECTION_IMAGES.expertise`, `PAGE_IMAGES.aboutFocus` | 2 | **Unacceptable.** Fake-person AI image reused for two major sections. |
| `/sections/owner-laptop-icons.jpg` | `SECTION_IMAGES.myWork`, `PAGE_IMAGES.aboutExpertise`, `PAGE_IMAGES.projectsHero`, `PAGE_IMAGES.workWithMeServices` | 4 | **Unacceptable.** Generic AI marketing graphic reused across unrelated sections. |
| `/sections/owner-world-map.jpg` | `SECTION_IMAGES.workSystem`, `PAGE_IMAGES.aboutPhilosophy`, `PAGE_IMAGES.workWithMeProcess` | 3 | **Unacceptable.** Generic world-map reused across unrelated concepts. |
| `/sections/impact.jpg` | `SECTION_IMAGES.impact`, `PAGE_IMAGES.impactHero` | 2 | **Unacceptable.** Same fake-person/fake-metrics image in homepage and impact page. |
| `/sections/owner-circuit-city.jpg` | `SECTION_IMAGES.ecosystem`, `PAGE_IMAGES.aboutEcosystem`, `PAGE_IMAGES.ecosystemHero` | 3 | **Unacceptable.** Generic abstract reused. |
| `/sections/owner-orb.jpg` | `SECTION_IMAGES.caseStudies`, `PAGE_IMAGES.projectsCaseStudies`, `PAGE_IMAGES.insightsArticles`, `PAGE_IMAGES.caseStudiesHero` | 4 | **Unacceptable.** Meaningless sci-fi orb reused everywhere. |
| `/sections/owner-control-room.jpg` | `SECTION_IMAGES.aloLabs`, `PAGE_IMAGES.projectsList`, `PAGE_IMAGES.aloLabs` | 3 | **Unacceptable.** Sci-fi spaceship control room reused for unrelated serious sections. |
| `/sections/owner-network.jpg` | `SECTION_IMAGES.audiencePathways`, `PAGE_IMAGES.insightsResources`, `PAGE_IMAGES.ecosystemProjects`, `PAGE_IMAGES.communityHero` | 4 | **Unacceptable.** Busy generic collage reused across unrelated sections. |
| `/sections/insights.jpg` | `SECTION_IMAGES.insights`, `PAGE_IMAGES.insightsHero`, `PAGE_IMAGES.journalHero` | 3 | **Unacceptable.** Fake-person image reused across insights/journal. |
| `/sections/owner-scanner.jpg` | `SECTION_IMAGES.verification`, `PAGE_IMAGES.aloLabsGovernance` | 2 | **Weak/repetitive.** Abstract scanner reused; replace with purpose visuals. |
| `/sections/owner-phone.jpg` | `SECTION_IMAGES.socialHub`, `PAGE_IMAGES.tech360Delivery` | 2 | **Weak reuse.** Mobile-app render used for both social hub and TECH360 delivery. |
| `/gallery/workspace-university-desk.jpg` | `PAGE_IMAGES.aloEducation`, `GALLERY_ITEMS[1]` | 2 | **Acceptable.** Real relevant photo. |
| `/gallery/campus-hero.jpg` | `PAGE_IMAGES.aloEducationCampus`, `PAGE_IMAGES.higherStudy` | 2 | **Acceptable.** Real relevant campus photo. |
| `/gallery/professional-lifestyle.jpg` | `PAGE_IMAGES.mediaPressKit`, `GALLERY_ITEMS[4]`, `family/content.ts` default, `brand/portrait-lifestyle.jpg` identical | 3+1 | **Mixed.** Real photo but wrong for press kit; family-page default may be borderline. Identical duplicate in brand/gallery. |

### 4.2 Near-duplicate / same-concept unused assets

| Asset A (used or primary) | Asset B (unused/secondary) | Evidence | Recommendation |
|---|---|---|---|
| `/sections/owner-phone.jpg` (900x1600, used) | `/sections/social-hub.jpg` (1080x1920, unused) | Different hashes/sizes/dimensions but same visual concept (floating phone + app tiles). | Keep neither long-term except maybe one if Social Hub keeps a phone visual; remove `social-hub.jpg` in implementation cleanup after confirming no refs. |
| `/sections/owner-scanner.jpg` (900x1600, used) | `/sections/verification.jpg` (1200x750, unused) | Different dimensions/aspect; same circular scanner concept. | Remove `verification.jpg` after confirming no refs. |
| `/sections/owner-circuit-city.jpg` (900x1600, used) | `/sections/ecosystem.jpg` (1152x720, unused) | Different composition/size; same circuit-board city concept. | Remove `ecosystem.jpg` after confirming no refs. |
| `/sections/owner-world-map.jpg` (1024x1536, used) | `/sections/work-system.jpg` (843x1264, unused) | Different composition; related world-map/system concept; work-system includes fake person. | Remove `work-system.jpg` after confirming no refs. |
| `/gallery/professional-portrait.jpg` | `/brand/portrait.jpg` | **Identical SHA-256 bytes.** | Keep one canonical source; retain other only if required by existing references (implementation decision). |
| `/gallery/professional-lifestyle.jpg` | `/brand/portrait-lifestyle.jpg` | **Identical SHA-256 bytes.** | Same as above. |

### 4.3 Unused assets (no source reference found)

| Asset | Actual content | Recommendation |
|---|---|---|
| `public/sections/alo-labs.jpg` | AI-generated fake "Al Aminn" in front of dashboard wall. | Do not use (fake person). Candidate for removal in future cleanup. |
| `public/sections/audience-pathways.jpg` | AI-generated fake "Al Aminn" with tablet/charts. | Do not use (fake person). Remove in cleanup. |
| `public/sections/ecosystem.jpg` | AI-generated circuit-board city. | Unused duplicate concept. Remove in cleanup. |
| `public/sections/hero.jpg` | AI-generated fake "Al Aminn" executive portrait in city bokeh. | Do not use (fake person). Remove in cleanup. |
| `public/sections/latest-updates.jpg` | AI-generated fake "Al Aminn" at desk. | Do not use. Remove. |
| `public/sections/my-work.jpg` | AI-generated fake "Al Aminn" at laptop. | Do not use. Remove. |
| `public/sections/social-hub.jpg` | AI-generated phone/app-tile render (near-dup concept). | Unused. Remove. |
| `public/sections/verification.jpg` | AI-generated scanner (near-dup concept). | Unused. Remove. |
| `public/sections/work-system.jpg` | AI-generated fake "Al Aminn" over world-map model. | Do not use. Remove. |
| `public/sections/expertise.jpg` | AI-generated glowing AI chip/circuit board. | Unused. Generic; do not repurpose except maybe not at all. |
| `public/projects/alaminn-info/demo-case-study.jpg` | Real screenshot of case-study page (contains current UI). | Orphaned; stale after redesign. Remove or archive. |
| `public/projects/alaminn-info/demo-journal.jpg` | Real screenshot of journal page (contains fake-person journal hero). | Orphaned; stale; also captures current fake image. Remove/archive. |
| `public/projects/alaminn-info/demo-projects.jpg` | Real screenshot of projects page (contains current AI laptop-icons hero). | Orphaned; stale. Remove/archive. |
| `public/brand/portrait.png` | PNG portrait variant. | Keep only if referenced by external consumers; otherwise low-value duplicate. |
| `public/brand/portrait.webp`, `portrait.avif`, `portrait-lifestyle.webp`, `portrait-lifestyle.avif` | Optimized variants. | Keep (may be useful for future optimization); currently no direct source refs found. |

### 4.4 Missing / broken image references

| Finding | Evidence | Severity |
|---|---|---|
| No missing static file references detected for mapped assets. | All `SECTION_IMAGES`/`PAGE_IMAGES`/`PROJECT_IMAGES` paths exist in `public/` (also covered by existing unit tests). | OK |
| `/journal/social` and `/journal/research` routes linked in sitemap/hub but no page files exist. | `src/app/journal/` contains only `life/`, `travel/`, `family/`, `[slug]/`, `page.tsx`; sitemap includes `/journal/social` and `/journal/research`. | Medium (route/content gap, not image) |
| DB-managed cover images (projects, case studies, articles, journal, family, courses, tutors, destinations, events) cannot be verified. | Code references `coverImage`/`coverMedia`/`heroImageUrl`/`imageUrl`/`avatarUrl` fields. | Unknown (requires DB/content audit) |

## 5. Image quality and technical review

### 5.1 Rendering pipeline findings (source-level)

| Component/file | Behavior | Quality/UX implication |
|---|---|---|
| `src/components/site/sections/section-primitives.tsx` (`SectionHeading`) | For non-circle images, renders `<SectionImage ... shape={image.shape === "circle" ? "circle" : "native"} />` and comment states "Keep the picture's own frame..." | The `shape` values set in `section-images.ts` for non-circle images (landscape/square/tall/story/wide) are **overridden to `native`** in section headings. Mapping shape is partially dead for this path. |
| `src/components/site/page-hero.tsx` (`PageHero`) | Same override to `native` for non-circle images. | Same as above for page heroes. |
| `src/components/site/page-hero.tsx` (`PageSectionHeader`) | Uses `shape="native"` and fixed small width (`w-[200px] sm:w-[220px]`). | Small thumbnails; cropping less risky but some images become too small/low-detail. |
| `src/components/site/sections/section-primitives.tsx` (`SectionImage`) | `native` uses `next/image` with `width={1200} height={1200}` and `className="block h-auto max-h-[30rem] w-full object-contain"`. Non-native uses `fill` + `object-cover`. | Native mode avoids cropping but can letterbox and produce inconsistent visual rhythm. `max-h-[30rem]` may constrain tall images on desktop. |
| `src/components/site/sections/profile.tsx` | Uses fixed `aspect-[4/5]` for main portrait and `object-cover`; secondary lifestyle uses `width/height` with `object-cover object-center`. | Good for portrait framing. Depends on focus point. |
| `src/components/site/sections/photo-gallery.tsx` | Uses masonry `columns-*` and `object-cover` image cards with `Lightbox`. | Better than old fixed-height crop (per code comment). Actual crop behavior still needs browser QA. |
| `src/components/site/project/project-picture.tsx` | Uses `<img>` + `object-cover` with configurable ratio and focus. No Next/Image optimization. | Good for unknown-size DB images; no AVIF/WebP optimization pipeline. |
| `src/components/site/cover-image.tsx` | Plain `<img>`, `h-auto w-full`, no crop. | Preserves full image; can be tall. |

### 5.2 Asset quality notes (inspected)

| Asset | Quality observation | Recommendation |
|---|---|---|
| `gallery/professional-portrait.jpg` (1280x1280, 99KB) | Clean studio headshot, good subject isolation, professional. Small file size for hero use. | Keep. Consider higher-res master for future large displays. |
| `gallery/professional-lifestyle.jpg` (960x960, 213KB) | Real but resort/lifestyle context; not press-kit quality/context. | Restrict to "beyond the desk"/gallery context only. |
| `gallery/event-photo.jpg` (722x960, 106KB) | Real but low-light casual phone-call scene; lower resolution. | Avoid as hero/primary business section image. |
| `gallery/workspace-university-desk.jpg` (960x1280, 146KB) | Real, relevant. Slightly busy background but authentic. | Keep. |
| `gallery/campus-hero.jpg` (1376x768, 290KB) | Real campus photo, good landscape composition. | Keep. |
| `gallery/event-colleague-outdoor.jpg` (1536x2048, 360KB) | Real, good resolution. Two people (consent/caption needed). | Usable only with confirmed context/consent. |
| `gallery/event-colleagues-group.jpg` (1200x1600, 323KB) | Real, decent quality. Three people at pool (lifestyle context). | Gallery-only; confirm consent before wider reuse. |
| `gallery/dashboard.jpg` (1800x1171, 216KB) | Real screenshot but cluttered personal desktop; exposes local filenames/apps/tabs. Not professional. | Replace with clean cropped/redacted product screenshot. |
| `owner-orb.jpg` (450x800, 68KB) | Very small (450px wide). Will look soft/upscaled on large displays. | Remove from use. |
| `owner-*` story/tall images (mostly 768-1280px wide) | Adequate for column use but generic AI style. | Replace with purpose-built illustrations. |
| AI fake-person JPGs (most 1264-1376px wide) | Visually synthetic; some uncanny faces/hands/scene logic; credibility risk outweighs pixel quality. | Remove from use. |
| `public/brand/portrait.avif` / `portrait-lifestyle.avif` | AVIF variants exist (53KB/186KB). My dimension parser could not read width; browser support likely fine but verify. | Validate in build/browser. |
| `public/brand/portrait.png` (1280x1280, 101KB) | Exists but no direct code reference found. | Keep or remove after confirming no external dependency. |

### 5.3 Accessibility/metadata notes

| Area | Finding |
|---|---|
| Alt text in mapping | Generally descriptive. However, alt text describes fake scenes as real actions of "Al Aminn" (e.g. "Al Aminn pointing at..." / "shaking hands..." / "writing..." / "typing..." / "explaining..."), which reinforces fabricated reality. |
| Hero/page hero images | `priority` is used in several places (`SectionImage`, `PageHero`, project cover). Good. |
| Gallery images | Good alt/caption style; "Real photos..." note in code is accurate for gallery items themselves. |
| Project fallbacks | Good transparency: captions/alt say "Concept illustration — not a screenshot of the product" for concept images. |
| OG/SEO images | Default share image uses real portrait (`/brand/portrait.jpg`) — appropriate. |

## 6. New asset creative briefs

### CB-01 — Expertise / About Focus capability system
- **Asset:** `public/sections/expertise-8-capabilities-illustration.webp` (and optional `.jpg` fallback)
- **Used by:** `SECTION_IMAGES.expertise` (Home Expertise), `PAGE_IMAGES.aboutFocus` (About Professional Focus)
- **Purpose:** Visually represent 8 connected capability modules without depicting a real person.
- **Main subject:** 8 labeled modules (Operations, Sales/Growth, Education, Partnerships, AI/Automation, CRM, Marketing/Brand, Team Performance) connected by a structured system flow.
- **Composition:** Clean modular grid or radial system map; clear hierarchy; readable at small sizes.
- **Style:** Professional vector/3D-lite editorial illustration; no sci-fi spaceship; no fake people.
- **Brand colors:** Ink/navy background or white background, blue primary (#0B63CE range), orange accent (#F26113) sparingly.
- **Aspect ratio:** 4:5 primary (works with tall frame) and safe crop for 1:1/16:10.
- **Desktop/mobile crop:** Keep all 8 module labels within central safe area (10% margin).
- **Text in image:** Only short module labels if necessary; prefer no long text.
- **Represents real product or abstract concept:** Abstract concept.
- **Authenticity restrictions:** No real person, no fake screenshots, no fabricated logos/metrics.

### CB-02 — My Work / Projects / About Expertise delivery systems
- **Asset:** `public/sections/my-work-systems-delivery-illustration.webp`
- **Used by:** `SECTION_IMAGES.myWork`, `PAGE_IMAGES.aboutExpertise`, `PAGE_IMAGES.projectsHero`, `PAGE_IMAGES.workWithMeServices` (or split into specific variants)
- **Purpose:** Show end-to-end system delivery across operations, education, AI, CRM, growth, partnerships.
- **Main subject:** Layered delivery pipeline (discover -> design -> build -> launch -> optimize) with 6 domain icons.
- **Composition:** Horizontal/stacked system blocks with connectors; no device mockup clutter.
- **Style:** Clean editorial infographic.
- **Colors:** Blue/orange/ink/white palette.
- **Aspect ratio:** 1:1 primary, safe crop 16:10.
- **Crop:** Core diagram centered.
- **Text:** Minimal labels only.
- **Real/abstract:** Abstract concept.
- **Authenticity:** No people, no fake client logos, no fake metrics.

### CB-03 — Work System / About Philosophy / Work With Me Process
- **Asset:** `public/sections/work-system-8-stage-diagram.webp`
- **Used by:** `SECTION_IMAGES.workSystem`, `PAGE_IMAGES.aboutPhilosophy` (or remove), `PAGE_IMAGES.workWithMeProcess`
- **Purpose:** Visualize the 8-stage operating path.
- **Main subject:** 8-step sequence: Understand, Map, Design, Build, Connect, Launch, Measure, Scale.
- **Composition:** Linear or circular process with numbered stages and small outcome icons.
- **Style:** Minimal diagram, high contrast.
- **Colors:** Blue/orange on light/dark neutral.
- **Aspect ratio:** 4:5 or 3:4 primary.
- **Text:** Stage names only.
- **Real/abstract:** Abstract concept grounded in actual site copy.
- **Authenticity:** No fake people/screenshots.

### CB-04 — Impact evidence outcomes
- **Asset:** `public/sections/impact-evidence-outcomes-illustration.webp`
- **Used by:** `SECTION_IMAGES.impact`, `PAGE_IMAGES.impactHero`
- **Purpose:** Communicate evidence-led outcomes without fake charts/people.
- **Main subject:** Evidence checklist, audit trail, before/after process clarity (qualitative), governance checkpoint.
- **Composition:** Balanced editorial illustration; no "upward revenue chart" implying fabricated numbers.
- **Style:** Clean, trustworthy, non-hype.
- **Colors:** Blue/green/orange accents on neutral.
- **Aspect ratio:** 16:10 primary.
- **Text:** Optional labels "Evidence", "Governance", "Outcomes" (generic).
- **Real/abstract:** Abstract concept.
- **Authenticity:** No fake person, no fake metrics, no fabricated dashboard numbers.

### CB-05 — Ecosystem platform map
- **Asset:** `public/sections/ecosystem-alo-platform-map.webp`
- **Used by:** `SECTION_IMAGES.ecosystem`, `PAGE_IMAGES.aboutEcosystem`, `PAGE_IMAGES.ecosystemHero`
- **Purpose:** Show the real ecosystem structure.
- **Main subject:** Alaminn.info at center connected to ALO Education, ALO Labs, TECH360 (and only confirmed related platforms if desired).
- **Composition:** Node map with clear labels and directional relationships.
- **Style:** Professional product-architecture diagram.
- **Colors:** Brand blue/orange.
- **Aspect ratio:** 9:16 or 4:5 for story/tall placements; provide safe 1:1 crop.
- **Text:** Platform names only.
- **Real/abstract:** Abstract but based on real ecosystem names.
- **Authenticity:** No fake users, no fake metrics.

### CB-06 — Case studies evidence brief
- **Asset:** `public/sections/case-studies-evidence-brief-illustration.webp`
- **Used by:** `SECTION_IMAGES.caseStudies`, `PAGE_IMAGES.projectsCaseStudies`, `PAGE_IMAGES.caseStudiesHero`, `PAGE_IMAGES.caseStudiesFeatured` (or remove some)
- **Purpose:** Signal structured case-study evidence.
- **Main subject:** Document/case brief with sections "Context, Challenge, Role, System, Outcome, Evidence".
- **Composition:** Editorial document stack or split-panel brief.
- **Style:** Minimal, documentary.
- **Aspect ratio:** 4:5 / 1:1 variants.
- **Text:** Section labels only.
- **Real/abstract:** Abstract.
- **Authenticity:** No fake person, no fake logos.

### CB-07 — Recommendations trust visual (optional)
- **Asset:** `public/sections/recommendations-verification-illustration.webp`
- **Used by:** `SECTION_IMAGES.recommendations` (only if image retained)
- **Purpose:** Trust signal without fake handshake.
- **Main subject:** Quotation/testimonial card motif with verified check.
- **Style:** Minimal editorial.
- **Aspect ratio:** 1:1.
- **Recommendation:** Prefer removing image entirely.

### CB-08 — ALO Labs governed AI workflow
- **Asset:** `public/sections/alo-labs-governed-workflow-illustration.webp`
- **Used by:** `SECTION_IMAGES.aloLabs`, `PAGE_IMAGES.projectsList`, `PAGE_IMAGES.aloLabs`
- **Purpose:** Show governed AI operations.
- **Main subject:** Workflow: User request -> policy check -> agent draft -> human approval -> publish/log.
- **Composition:** Horizontal flow diagram with audit log panel.
- **Style:** Enterprise, calm, trustworthy.
- **Colors:** Blue/orange/ink.
- **Aspect ratio:** 4:5 primary.
- **Text:** Short stage labels.
- **Real/abstract:** Abstract concept aligned with real governance model.

### CB-09 — Audience pathways journey map
- **Asset:** `public/sections/audience-pathways-journey-map.webp`
- **Used by:** `SECTION_IMAGES.audiencePathways`
- **Purpose:** Show different audience entry points.
- **Main subject:** 3-5 audience paths (Students/Guardians, Universities/Partners, Businesses, Professionals) converging into relevant services.
- **Aspect ratio:** 9:16 / 4:5.
- **Text:** Audience labels only.
- **Authenticity:** No fake people photos.

### CB-10 — Insights / Journal editorial visual
- **Asset:** `public/sections/insights-editorial-illustration.webp`
- **Used by:** `SECTION_IMAGES.insights`, `PAGE_IMAGES.insightsHero`, `PAGE_IMAGES.journalHero`
- **Purpose:** Editorial knowledge/publication visual.
- **Main subject:** Article cards, notebook/notes, tags/categories in abstract editorial composition.
- **Aspect ratio:** 16:10.
- **No fake person.**

### CB-11 — Resources toolkit
- **Asset:** `public/sections/resources-toolkit-illustration.webp`
- **Used by:** `SECTION_IMAGES.resources` (and optionally insights resources header)
- **Purpose:** Represent templates/checklists/guides.
- **Main subject:** Document toolkit/cards labeled Guide, Checklist, Template.
- **Aspect ratio:** 16:10.
- **No fake person.**

### CB-12 — FAQ editorial (optional)
- **Asset:** `public/sections/faq-editorial-illustration.webp`
- **Used by:** `SECTION_IMAGES.faq` only if retained.
- **Purpose:** Friendly help visual without cheesy question-mark portrait.
- **Recommendation:** Prefer remove image.

### CB-13 — Verification / audit trail
- **Asset:** `public/sections/verification-audit-trail-illustration.webp`
- **Used by:** `SECTION_IMAGES.verification`, `PAGE_IMAGES.aloLabsGovernance`
- **Purpose:** Show evidence verification.
- **Main subject:** Checklist + source document + timestamp + approval stamp.
- **Aspect ratio:** 9:16 / 4:5.
- **No fake person.**

### CB-14 — Social hub channels map (optional)
- **Asset:** `public/sections/social-hub-illustration.webp`
- **Used by:** `SECTION_IMAGES.socialHub`
- **Purpose:** Show connected channels.
- **Main subject:** Neutral channel nodes for Facebook/WhatsApp/YouTube/LinkedIn etc., no fake metrics.
- **Aspect ratio:** 9:16.

### CB-15 — Newsletter (optional)
- **Asset:** `public/sections/newsletter-editorial-illustration.webp`
- **Used by:** `SECTION_IMAGES.newsletter` only if retained.
- **Recommendation:** Prefer remove image.

### CB-16 — Career journey timeline
- **Asset:** `public/sections/career-journey-timeline-illustration.webp`
- **Used by:** `PAGE_IMAGES.aboutCareer` (if real photo not appropriate)
- **Purpose:** Show 4 career phases.
- **Main subject:** Timeline with Foundation/Expansion/Specialisation/Innovation.
- **Aspect ratio:** 4:5.

### CB-17 — Operating philosophy (optional)
- **Asset:** `public/sections/operating-philosophy-illustration.webp`
- **Used by:** `PAGE_IMAGES.aboutPhilosophy` (or remove)
- **Purpose:** Visualize principles (clarity, accountability, evidence, systems).
- **Aspect ratio:** 4:5.

### CB-18 — Engagements collaboration
- **Asset:** `public/sections/engagements-collaboration-illustration.webp`
- **Used by:** `PAGE_IMAGES.workWithMeEngagements`
- **Purpose:** Show engagement models without fake meeting.
- **Main subject:** Advisory/review/sprint/implementation engagement cards.
- **Aspect ratio:** 16:10.

### CB-19 — Projects portfolio
- **Asset:** `public/sections/projects-portfolio-illustration.webp`
- **Used by:** `PAGE_IMAGES.projectsHero`
- **Purpose:** Portfolio overview.
- **Main subject:** Project cards/case-study artifacts in clean layout.
- **Aspect ratio:** 1:1.

### CB-20 — ALO Labs agent hub cover (project fallback)
- **Asset:** `public/projects/alo-labs-agent-hub-cover-v2.webp`
- **Used by:** `PROJECT_IMAGES["alo-labs-agent-hub"]`
- **Purpose:** Replace sci-fi orb with governed agent-hub concept.
- **Main subject:** Agent/workflow nodes with approval/audit markers.
- **Aspect ratio:** 16:10.

### CB-21 — TECH360 delivery
- **Asset:** `public/sections/tech360-delivery-illustration.webp`
- **Used by:** `PAGE_IMAGES.tech360Delivery`
- **Purpose:** Show delivery systems (web/CRM/automation/dashboard).
- **Aspect ratio:** 9:16.

### CB-22 — Community
- **Asset:** `public/sections/community-groups-illustration.webp`
- **Used by:** `PAGE_IMAGES.communityHero`
- **Purpose:** Community groups/discussion without using identifiable real-person photo without consent.
- **Main subject:** Abstract group circles/message boards.
- **Aspect ratio:** 9:16.
## 7. Prioritized implementation roadmap (planning only — not executed)

### Phase 0 — Approval gate (required)
- Review this report.
- Approve per-section replacement choices (remove image vs illustration vs existing real photo).
- Confirm consent/context for any real group photos (`event-colleague-outdoor.jpg`, `event-colleagues-group.jpg`) before reuse outside gallery.
- Confirm no AI-generated person images should remain in marketing sections.

### Phase 1 — Critical credibility fixes (highest priority)
1. Replace/remove all fake-person section images currently mapped:
   - `SECTION_IMAGES.expertise` / `PAGE_IMAGES.aboutFocus` (`owner-profile-tech.jpg`)
   - `SECTION_IMAGES.impact` / `PAGE_IMAGES.impactHero` (`impact.jpg`)
   - `SECTION_IMAGES.recommendations` (`recommendations.jpg`) — prefer remove
   - `SECTION_IMAGES.insights` / `PAGE_IMAGES.insightsHero` / `PAGE_IMAGES.journalHero` (`insights.jpg`)
   - `SECTION_IMAGES.resources` (`resources.jpg`)
   - `SECTION_IMAGES.faq` (`faq.jpg`) — prefer remove
   - `SECTION_IMAGES.newsletter` (`newsletter.jpg`) — prefer remove
   - `PAGE_IMAGES.caseStudiesFeatured` (`case-studies.jpg`)
   - `PAGE_IMAGES.workWithMeEngagements` (`work-with-me.jpg`)
2. Update alt text to remove fabricated-action descriptions.
3. Run `tests/unit/section-images.test.ts` and visual QA after replacements.

### Phase 2 — Generic/reused abstract image cleanup
1. Replace `owner-laptop-icons.jpg`, `owner-world-map.jpg`, `owner-circuit-city.jpg`, `owner-orb.jpg`, `owner-control-room.jpg`, `owner-network.jpg`, `owner-scanner.jpg` mappings with purpose-built illustrations (or removals where appropriate).
2. Fix context-mismatched real photos: `PAGE_IMAGES.workWithMeHero` / `PAGE_IMAGES.aboutCareer` (`event-photo.jpg`), `PAGE_IMAGES.mediaPressKit` (`professional-lifestyle.jpg`).
3. Resolve `PAGE_IMAGES.tech360Delivery` (phone apps) with better delivery visual.

### Phase 3 — Real asset/screenshot improvements
1. Capture clean real product screenshots for ALO Education / ALO Labs / TECH360 where products exist.
2. Replace `gallery/dashboard.jpg` with clean cropped screenshot (no personal desktop clutter).
3. Refresh `public/projects/alaminn-info-cover.jpg` and remove/archive orphaned demo screenshots.
4. Evaluate project fallback covers (`project-images.ts`) for replacement with real screenshots.

### Phase 4 — Technical polish
1. Reconcile mapping `shape` intent with actual render behavior (`SectionHeading`/`PageHero` force non-circle to `native`).
2. Consider canonicalizing duplicate portrait assets (`gallery/professional-portrait.jpg` == `brand/portrait.jpg`).
3. Add responsive/mobile-specific crops where needed.
4. Run browser visual QA (desktop/mobile/tablet, dark/light where applicable), Lighthouse/CLS/LCP checks.
5. Re-run unit tests (`section-images.test.ts`, `project-images.test.ts`) and any affected UI tests.

## 8. Exact files that must change in the future implementation phase

### Must change (if implementing the recommended plan)
- `src/lib/section-images.ts` — update `SECTION_IMAGES` and `PAGE_IMAGES` entries (src/alt/focus/shape) for all approved replacements/removals.
- `src/components/site/sections/faq.tsx` — if FAQ image is removed (currently renders `<SectionImage {...SECTION_IMAGES.faq} />` unconditionally).
- `src/components/site/sections/recommendations.tsx` (`linkedin-recommendations.tsx`) — if recommendations image is removed.
- `src/components/site/sections/newsletter.tsx` — if newsletter image is removed.
- `src/app/projects/page.tsx` — if case-studies header image is removed.
- `src/app/insights/page.tsx` — if section-header images are removed.
- `src/app/ecosystem/page.tsx` — if ecosystem projects header image is removed.
- `src/lib/site-data.ts` — if gallery item(s) replaced/removed/captioned differently.
- `src/lib/project-images.ts` — if project fallback covers replaced.
- `src/components/site/sections/profile.tsx` — only if hardcoded brand portrait paths/captions need alignment.
- `src/components/site/sections/contact-profile-social.tsx` — only if hardcoded portrait path needs alignment.
- `src/app/layout.tsx`, `src/lib/seo/page-metadata.ts`, `src/lib/higher-study/seo.ts`, `src/lib/english-learning/seo.ts` — only if default OG share image asset/path changes.
- `tests/unit/section-images.test.ts` — only if shape/coverage expectations change intentionally.
- `tests/unit/project-images.test.ts` — only if project cover expectations change intentionally.

### Assets to add/replace (future implementation, after approval)
- New illustration assets under `public/sections/` (CB-01..CB-22 as approved).
- Possible new genuine photos under `public/gallery/` (owner-provided only).
- Possible replacement `public/gallery/dashboard.jpg` (clean screenshot) and/or press-kit portrait.
- Possible refreshed `public/projects/alaminn-info-cover.jpg`.

### Assets to remove/archive (future cleanup, after confirming no refs)
- Unused fake-person section images: `alo-labs.jpg`, `audience-pathways.jpg`, `hero.jpg`, `latest-updates.jpg`, `my-work.jpg`, `work-system.jpg`.
- Unused duplicate-concept section images: `ecosystem.jpg`, `social-hub.jpg`, `verification.jpg`, `expertise.jpg`.
- Orphaned demos: `public/projects/alaminn-info/demo-*.jpg`.
- Mapped fake-person images after replacement: `owner-profile-tech.jpg`, `impact.jpg`, `recommendations.jpg`, `insights.jpg`, `resources.jpg`, `faq.jpg`, `newsletter.jpg`, `case-studies.jpg`, `work-with-me.jpg` (only after all mappings/tests updated).

## 9. Files inspected but not changed

### Core mapping/data
- `src/lib/section-images.ts`
- `src/lib/project-images.ts`
- `src/lib/site-data.ts`
- `src/lib/blur-placeholders.ts`
- `src/lib/seo/page-metadata.ts`
- `src/lib/higher-study/seo.ts`
- `src/lib/english-learning/seo.ts`

### Public pages (images/structure)
- `src/app/page.tsx`
- `src/app/about/page.tsx`
- `src/app/work-with-me/page.tsx`
- `src/app/projects/page.tsx`
- `src/app/projects/[slug]/page.tsx`
- `src/app/case-studies/page.tsx`
- `src/app/insights/page.tsx`
- `src/app/journal/page.tsx`
- `src/app/journal/life/page.tsx`
- `src/app/journal/travel/page.tsx`
- `src/app/media/page.tsx`
- `src/app/ecosystem/page.tsx`
- `src/app/ecosystem/alo-education/page.tsx`
- `src/app/ecosystem/alo-labs/page.tsx`
- `src/app/ecosystem/tech360/page.tsx`
- `src/app/community/page.tsx`
- `src/app/higher-study/page.tsx`
- `src/app/english-learning/page.tsx`
- `src/app/family/page.tsx`
- `src/app/layout.tsx`
- `src/app/sitemap.ts`
- `src/app/contact/page.tsx` (redirect)
- `src/app/articles/page.tsx` (redirect)
- `src/app/expertise/page.tsx` (redirect)
- `src/app/alamin-ai/page.tsx` (scanned)
- `src/app/intelligence/page.tsx` and intelligence subpages (scanned)
- `src/app/ecosystem/alo-education/directory/page.tsx`

### Components
- `src/components/site/sections/hero.tsx`
- `src/components/site/sections/expertise.tsx`
- `src/components/site/sections/my-work.tsx`
- `src/components/site/sections/work-system.tsx`
- `src/components/site/sections/impact.tsx`
- `src/components/site/sections/ecosystem.tsx`
- `src/components/site/sections/case-studies.tsx`
- `src/components/site/sections/linkedin-recommendations.tsx`
- `src/components/site/sections/alo-labs.tsx`
- `src/components/site/sections/audience-pathways.tsx`
- `src/components/site/sections/insights.tsx`
- `src/components/site/sections/resources.tsx`
- `src/components/site/sections/faq.tsx`
- `src/components/site/sections/verification.tsx`
- `src/components/site/sections/work-with-me.tsx`
- `src/components/site/sections/social-hub.tsx`
- `src/components/site/sections/newsletter.tsx`
- `src/components/site/sections/contact-finale.tsx`
- `src/components/site/sections/profile.tsx`
- `src/components/site/sections/contact-profile-social.tsx`
- `src/components/site/sections/photo-gallery.tsx`
- `src/components/site/sections/section-primitives.tsx`
- `src/components/site/page-hero.tsx`
- `src/components/site/cover-image.tsx`
- `src/components/site/project/project-picture.tsx`
- `src/components/site/project/project-card.tsx`
- `src/components/higher-study/page-hero.tsx`

### Public assets inspected (no changes)
- All files under `public/sections/`, `public/gallery/`, `public/brand/`, `public/projects/`, `public/projects/alaminn-info/`.
- `public/logo.svg`, `public/favicon.svg`, `public/sw.js`, `public/.htaccess` (presence noted; not image-audit targets).

### Existing tests inspected
- `tests/unit/section-images.test.ts`
- `tests/unit/project-images.test.ts`

## 10. Audit limitations and items requiring human confirmation

1. **No browser-rendered visual QA.** I could not capture desktop/mobile screenshots in a browser or verify real rendered crop/contrast/spacing. Source inspection shows `SectionHeading`/`PageHero` force non-circle shapes to `native`, which likely affects intended framing; this must be visually QA'd.
2. **No DB/runtime content audit.** Dynamic images (project/case-study/article/journal/family/course/tutor/destination/event images) may exist in DB and were not inspected.
3. **No consent/legal confirmation for identifiable other people** in `gallery/event-colleague-outdoor.jpg` and `gallery/event-colleagues-group.jpg`; do not repurpose them beyond current approved context without confirmation.
4. **`gallery/dashboard.jpg` contains personal desktop content** (filenames, chat apps, local environment details). It should be replaced/cropped/redacted before any prominent reuse.
5. **No live site screenshots from this sandbox.** `curl` to `alaminn.info` returned `SSL_ERROR_SYSCALL`; browser screenshot tool unavailable.
6. **AVIF dimension parsing limitation.** My crude Python parser reported AVIF width as 0; files exist and sizes are non-zero. Use proper image tooling in implementation QA.
7. **Route gap (not image):** `/journal/social` and `/journal/research` are referenced by sitemap/hub but no page files exist in `src/app/journal/`.
8. **No changes were made to security remediation work** (this audit created only this report file).

## 11. Verification evidence (commands executed)

All commands were read-only except creating this report file.

```bash
git remote -v
git branch --show-current
git rev-parse HEAD
git status --short
find src/app -name 'page.tsx' -o -name 'page.ts' | sort
find public -type f | sort
sed -n '1,260p' src/lib/section-images.ts
sed -n '260,420p' src/lib/section-images.ts
sed -n '1,260p' src/app/sitemap.ts
rg -n "SECTION_IMAGES|PAGE_IMAGES|/sections/|/gallery/|/brand/|/projects/" src --glob '!**/*.test.*'
rg -n '"/sections/|"/gallery/|"/brand/|"/projects/' src --glob '!**/*.test.*'
rg -n 'background-image|url\(' src --glob '!**/*.test.*'
rg -n '<Image|next/image|<img ' src/components --glob '!**/*.test.*'
rg -n "SECTION_IMAGES|PAGE_IMAGES|...|/projects/" src/app --glob '!**/admin/**'
rg -n "SectionImage|PAGE_IMAGES|..." src/app/english-learning --glob '!**/admin/**'
rg -n "SectionImage|PAGE_IMAGES|..." src/app/higher-study --glob '!**/admin/**'
rg -n "SectionImage|PAGE_IMAGES|..." src/app/alamin-ai src/app/intelligence src/app/community ... (public dirs)
# Source inspection via sed for all mapped consumer pages/components listed above
# Image content inspection via read_file on every file in public/sections, public/gallery, public/brand, public/projects, public/projects/alaminn-info
# Dimension/size inventory via Python (struct-based JPEG/PNG/WEBP/AVIF parser; PIL unavailable)
sha256sum public/gallery/professional-portrait.jpg public/brand/portrait.jpg public/gallery/professional-lifestyle.jpg public/brand/portrait-lifestyle.jpg public/sections/social-hub.jpg public/sections/owner-phone.jpg public/sections/verification.jpg public/sections/owner-scanner.jpg public/sections/ecosystem.jpg public/sections/owner-circuit-city.jpg public/sections/work-system.jpg public/sections/owner-world-map.jpg
rg -n "demo-case-study|demo-journal|demo-projects|alaminn-info/" src --glob '!**/*.test.*'
```

**Actual result highlights:**
- Working tree clean, branch `arena/ada7ddda-alaminn`, HEAD `b13498e2a51c110b54071899056c6d99c9105e87`.
- 53 static image files inventoried in `public/sections`, `public/gallery`, `public/brand`, `public/projects`, `public/projects/alaminn-info`.
- 29 section images total: 19 referenced by section-images mappings, 10 unreferenced.
- 9 mapped images are AI-generated fake-person depictions (`owner-profile-tech`, `impact`, `recommendations`, `insights`, `resources`, `faq`, `newsletter`, `case-studies`, `work-with-me`) plus 6 additional unused fake-person section images (`alo-labs`, `audience-pathways`, `hero`, `latest-updates`, `my-work`, `work-system`) = 15 fake-person section assets.
- Exact duplicates confirmed by SHA-256: `gallery/professional-portrait.jpg` == `brand/portrait.jpg`; `gallery/professional-lifestyle.jpg` == `brand/portrait-lifestyle.jpg`.
- No source references found for `public/projects/alaminn-info/demo-*.jpg` and 10 unused section images.
- No app code/config/assets/DB/migration changes made.

## 12. Change-control confirmation

- **Application code changed:** No.
- **Image mapping files changed:** No.
- **Image assets changed:** No.
- **Content/configuration changed:** No.
- **Database/migrations changed:** No.
- **APIs/middleware/auth/CSP/rate-limit/MFA/security code changed:** No.
- **Dependencies changed:** No.
- **Services restarted/deployed:** No.
- **Commits/pushes/PRs made:** No.
- **Only file created:** `docs/ALO-IMAGE-AUDIT-REPLACEMENT-PLAN.md` (this planning report).

**Final instruction respected:** Audit and plan only. No implementation. No image generation. No commit. No push. No deploy. Awaiting explicit approval before any code or asset changes.
