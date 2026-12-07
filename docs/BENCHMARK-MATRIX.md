# Benchmark matrix — 20 reference sites

Prepared 2026-12-03 for the ALAMINN premium redesign. This is a pattern
benchmark: it records what each reference site does, so that ALAMINN can
choose its own patterns. Nothing here is copied — no layout, logo, asset,
colour value or code from any of these sites is used in ALAMINN.

## Method and limits

- Each homepage was fetched as text on 2026-12-03 (`fetch_page`, first
  chunk only). A text extraction shows document structure, copy hierarchy,
  section order, product-mockup content, image variants and fallback assets.
  It does **not** show rendered colour, type scale, spacing, motion or
  responsive behaviour.
- Every cell below is therefore tagged:
  - **O** = observed in the fetched page;
  - **N** = not verifiable from the text extraction (not guessed).
- Performance and accessibility were not measured for any reference site.
  ALAMINN's own budgets are set in the redesign deliverables, not derived
  from these sites.
- Figures quoted from a site (for example Stripe's payment volume) are that
  site's own public claims. They are recorded only as evidence of *how* the
  site presents proof, and are never reused as ALAMINN claims.

## Site notes

### 1. Stripe — https://stripe.com

- **O** Order: live counter line → one H1 → one-sentence subhead → two CTAs
  ("Get started", "Sign up with Google") → product bento → four scale
  metrics → customer stories.
- **O** Hero is text-led. The animated hero has a static WebP fallback
  (`wave-fallback-desktop-1x.webp`). The H1 appears twice in the document
  (responsive variants).
- **O** Product UI is shown as real interface content, not illustrations: a
  checkout in three locales, a usage meter, a fraud score panel, a card
  product, a connected-accounts table.
- **O** Data visualisation is four large numerals with fallback images
  (`dataviz-fallback`, `volume-fallback`, `uptime-fallback`,
  `subscriptions-fallback`).
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 2. Linear — https://linear.app

- **O** One H1 ("The product development system for teams and agents"),
  one subhead, one CTA. H1 duplicated in the document for responsive sizes.
- **O** Hero visual is a large product image.
- **O** Product mockups are dense and real: an issue with an activity
  timeline where agent actions carry relative timestamps ("2min ago"); a
  board with column counts (Backlog 8, Todo 71, In Progress 3, Done 53); a
  month-by-month roadmap; an agent chat that reports "Worked for 8 sec" and
  lists the issues it created.
- **O** Feature sections are numbered figures ("Fig 0.1" … "Fig 0.3") over
  three pillars: purpose-built, powered by agents, designed for speed.
- **N** Type, colour, spacing, navigation detail, mobile, accessibility,
  performance.

### 3. Vercel — https://vercel.com

- **O** Skip link is `#geist-skip-nav` (the design system is named in the
  markup).
- **O** Hero is an interaction ("Drop to deploy", "Loading") with glow
  fallback images for four combinations: mobile/desktop × light/dark.
- **O** Three customer scenarios, each with the same four image variants
  (mobile/desktop × light/dark), a features list and one quantified proof
  sentence.
- **O** "Recently shipped" cards; a closing section that pairs agent logos
  in light and dark variants with a "Paste to your agent" action.
- **N** Type, colour values, spacing, mobile behaviour, accessibility,
  performance.

### 4. Figma — https://www.figma.com

- **O** Skip link "Skip to main content". One H1 ("Build with the full-stack
  creative canvas"), rendered in three variants including one with a
  zero-width space (animated/responsive text).
- **O** One CTA ("Get started").
- **O** The hero proof is a carousel of 13 customer logos, exposed as
  "Slide 1 of 8" with per-slide accessible names.
- **O** The page's share image is a GIF.
- **N** Everything about the rest of the page beyond the first chunk; type,
  colour, spacing, mobile, accessibility, performance.

### 5. Notion — https://www.notion.com

- **O** Announcement bar above the hero ("New · Introducing Notion
  Notetaker").
- **O** H2 headline with a cluster of app icons, then a product mockup: a
  workspace ("Acme HQ") with a campaign table.
- **O** Three benefit sub-headings, then a connector scene where each
  source shows a "Connecting…" state, closing with "and hundreds more".
- **O** Customer stories pair a photograph with a monochrome wordmark and a
  specific story link.
- **O** One quantified claim ("up to 91% fewer tokens").
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 6. Framer — https://www.framer.com

- **O** Hero is a 0:36 video with a "Meet our customers" link under an H2.
- **O** The product is demonstrated through its own editor: page tree,
  breakpoint indicator ("Desktop 1200"), an agent prompt with the model
  named, layout variations side by side, a CMS table with record counts, and
  a terminal log of an import ("47 posts returned · 47 mapped").
- **O** The site shows a "Core Web Vitals — GOOD" badge for itself.
- **N** Type, colour, spacing, navigation, mobile, accessibility.

### 7. Raycast — https://www.raycast.com

- **O** Full navigation is in the document (Store, Pro, AI, iOS, Windows,
  Teams, Enterprise, Blog, Pricing) with "Log in" and "Download".
- **O** H1 "Your shortcut to everything.", subhead, one download CTA, a
  requirement line and an alternative install method.
- **O** Mockups show the launcher itself: filter field, keyboard hints
  (`Ctrl` `K`), colour swatches with hex values, and a keyboard rendered as
  keycaps. Extension cards are grouped by category tabs.
- **O** One reliability claim ("99.8% crash-free rate").
- **N** Type, page colour system, spacing, mobile, accessibility,
  performance.

### 8. Intercom — https://www.intercom.com

- **O** Proof line above the H1 ("Over 2,000 five-star reviews on"), H1,
  subhead, two CTAs, and trial terms under the buttons.
- **O** The inbox mockup is specific: "4 Open · Last activity", rows with
  relative times, a conversation where the AI agent's resolution is stated
  ("Fin resolved this conversation"), and a reply box with a shortcut hint.
  The same conversation is shown from the agent side and the customer side.
- **O** "Trusted by 30,000+ leading brands".
- **O** Feature sections repeat one pattern: H3, one paragraph, one link.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 9. HubSpot — https://www.hubspot.com

- **O** H1, subhead, two CTAs (demo, free). The hero is a four-slide carousel
  with Previous/Next controls; each slide has an H2 and a "Play video" button.
- **O** A "What is HubSpot?" explainer, then "TRUSTED BY 311,000+ CUSTOMERS
  WORLDWIDE" with a logo wall.
- **O** Eight product "hubs", each an icon, two bullets and one "Learn more"
  link.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 10. Sprout Social — https://sproutsocial.com

- **O** The hero converts directly: H1, an email field and "Try free for 30
  days".
- **O** Hero image is a photograph with metric graphics laid over it
  (impressions, reach, engagement, sentiment).
- **O** Product collage shows a content calendar with an "AI Assist" popover
  ("Create 3 posts", "Change tone") and optimal send times.
- **O** Four capability tabs, each with one sentence; a 14-logo integration
  wall; pricing on the homepage (three per-seat tiers plus an enterprise
  demo).
- **O** Proof is specific: a percentage result tied to a named customer logo,
  a G2 badge, and a quotation with name, role and company.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 11. Hootsuite — https://www.hootsuite.com

- **O** Skip link "Skip to content". The H1 rotates words: "Social can be
  chaotic / complicated / risky / sloppy / noisy. Hootsuite keeps you calm /
  confident / compliant / human / focused."
- **O** Product mockups are real interface: a two-week calendar where each
  post shows time, title and status (Published, Scheduled, Organic, Paid,
  Draft); analytics with followers, engagement, reach and deltas; a listening
  panel of top hashtags, brands and events with deltas; a composer with
  campaign selector, "Publish to" account and an assistant with suggested
  questions.
- **O** Three value propositions with icons. Customer results are large
  numerals, each linked to its case study as "Source".
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 12. Buffer — https://buffer.com

- **O** The first two text chunks of the page are the cookie-consent banner
  (a long table of cookies); page content starts in the third chunk.
- **O** H2 "Your social media workspace" with integration tiles (Canva,
  Claude, OneDrive, Google Drive, Dropbox, Cursor, ChatGPT, Unsplash,
  Zapier), an inline email capture and a consent line under it.
- **O** A counted social-proof line (the number is caught mid-count) and a
  logo list; "Core features" begins with "Publish".
- **N** The remainder of the page (not fetched); type, colour, spacing,
  navigation, mobile, accessibility, performance.

### 13. Front — https://front.com

- **O** Announcement bar, H1, subhead, one CTA. Under the hero: a customer
  count, two stat cards (591% ROI, 90% time savings) and a quotation, each
  linked to a customer story.
- **O** The hero video is keyboard-interactive ("Press O for more options",
  "Click for sound").
- **O** A five-tab feature switcher; each tab has an H3, a paragraph and a
  screenshot. Tab content is duplicated in the document.
- **O** The trust section names controls rather than adjectives: "AES-256 bit
  encryption and TLS encryption for data in transit", "SOC 2 Type II, ISO
  27001, GDPR, CCPA and HIPAA compliant", with badge images.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 14. Slack — https://slack.com

- **O** Skip link "Skip to main content"; an announcement bar with a "Hide
  announcement" control.
- **O** H1, subhead, two CTAs, "Trusted by top teams" logo list, and hero
  prompt chips (Ask Slackbot, Close deals, Plan launches, Build with agents,
  Automate tasks).
- **O** The hero animation has "Pause animation / Play animation" controls.
- **O** A "what's new" grid of release images; four tabs (Knowledge, People,
  Process, Platform), each with feature blurbs, "Learn more" links, one
  quantified claim with a footnote marker, and three screenshots with
  descriptive alt text.
- **O** A quotation with name and title.
- **N** Type, colour, spacing, navigation, mobile, performance.

### 15. Salesforce — https://www.salesforce.com

- **O** Skip link "Skip to content"; a partner line above the H1; H1,
  subhead, two CTAs.
- **O** Twelve products as an icon grid that acts as navigation; selecting
  one shows a details panel with an H3 and a "Watch full demo" link.
- **O** A 15-logo customer wall.
- **O** A platform section whose infographic alt text describes the layers
  (platform base with workflows, AI and security; Data 360; products).
- **N** Type, colour, spacing, header navigation, mobile, performance.

### 16. Attio — https://attio.com

- **O** H1 "Welcome to agentic revenue.", subhead, two CTAs. The product is
  the hero: a workspace with sidebar (Home, Notifications, Tasks, Notes,
  Calls, Reports, Automations, Sequences, Workflows, Favorites), a ⌘K
  quick-actions field, an assistant prompt, a meetings list, a meeting with
  participants and a timestamped transcript, and an agent panel that lists
  its tool calls ("Ran 3 commands": search-notes-by-metadata,
  search-emails-by-metadata, update-record) and states what it changed.
- **O** A company table with scores, owners and research signals; a composer
  with To / CC / BCC and draft actions; an "accounts ready for outreach"
  list.
- **O** Customer stories linked by name.
- **N** Type, colour, spacing, mobile, accessibility, performance.

### 17. Resend — https://resend.com

- **O** H1 "Email for developers", subhead, two CTAs (Get started, Setup
  prompt).
- **O** Thirteen language tabs with one code sample.
- **O** Delivery shown as evidence: HTTP 200 responses with message ids; a
  test-mode event log (complained, bounced, opened) with time, recipient,
  feedback type and mail client; an email log table (To, Status, Subject,
  Sent) with Delivered / Opened / Clicked / Bounced and relative times.
- **O** An editor mockup (Styles, Test, Send, From, To, Subject); audience
  and analytics screenshots; an MCP section with a server URL and agent
  chips.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 18. Make — https://www.make.com

- **O** An event bar with a date; H1; a subhead that names three build
  methods (prompt, drag-and-drop, from an AI chat); two CTAs; two
  reassurance lines ("No credit card required", "No time limit on free
  plan").
- **O** The hero is a looping video with a poster image.
- **O** A logo wall; six capability cards (Workflow Builder, Observability,
  Custom code, MCP Server, AI Agents, Governance) with images and alt text;
  an integrations directory as a list of links.
- **N** Type, colour, spacing, navigation, mobile, performance.

### 19. Zapier — https://zapier.com

- **O** H1, subhead, two CTAs, "Build with any AI tool" chips, an agent chat
  mockup with model and effort labels, and a disclaimer line.
- **O** The body is a six-tab setup guide. Each tab has numbered steps, a
  copyable prompt, URL or command, a copy button with a "Copied" state, and
  a "What happens next" list that includes the consent step.
- **O** The example keeps a person in the loop: "draft a reply in that thread
  for me to review. Don't send it."
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

### 20. n8n — https://n8n.io

- **O** A pointer to machine-readable content (`llms.txt`).
- **O** H1 "Build the agent. Understand its workflow." and the subhead "the
  platform for agents and workflows you can follow".
- **O** The hero is a readable workflow: a plain-language instruction, then
  named steps — Refund requested → Lookup the order → Investigate the claim
  → Parse the verdict → Ask for approval on Slack → Approved? → Process
  refund / Open ticket → Confirm to customer → Record refund in database —
  with a model label and tool steps.
- **O** Case studies by person (name, role, what they automated) with a "See
  how … did it" link; proof as GitHub stars, a G2 rating and community size.
- **N** Type, colour, spacing, navigation, mobile, accessibility,
  performance.

## Brand references checked

- **Vercel** — `https://vercel.com/design` confirms that Vercel publishes a
  named design system (Geist), brand guidelines and web interface guidelines.
- `https://stripe.com/brand` and `https://www.notion.com/brand` could not be
  fetched; `https://www.hubspot.com/brand` returns a 404 page. No brand
  values are recorded for those sites.

## Cross-site matrix

"—" means not verifiable from the text extraction (see Method and limits).

### A. Hierarchy, hero, navigation, product presentation, proof

| Site | First thing the eye gets | Hero composition | Navigation seen | Product / data shown as | Proof pattern |
|---|---|---|---|---|---|
| Stripe | Counter line → H1 → subhead → 2 CTAs | Text-led; animated scene with static fallback | — | Real UI bento: checkout, usage meter, fraud panel, accounts table | Four scale numerals |
| Linear | H1 → subhead → 1 CTA | H1 plus large product image | — | Issue timeline, board with counts, roadmap, agent chat | Logo strip |
| Vercel | Interactive hero, then three scenarios | "Drop to deploy"; glow fallbacks in four variants | — | Customer screenshots in four variants plus feature lists | One quantified sentence per scenario |
| Figma | H1 → 1 CTA → logo carousel | Text plus 8-slide logo carousel | — | — | 13-logo carousel |
| Notion | Announcement bar → H2 → icon cluster | Text, app icons, workspace table | — | Workspace table; connectors with "Connecting…" states | Photos, wordmarks, story links |
| Framer | H2 plus video | 0:36 video | — | Editor UI, agent prompt, CMS table, terminal log | Self-reported Core Web Vitals badge |
| Raycast | Nav → H1 → download CTA | Text plus launcher windows | Full nav in the document | Launcher, keycaps, extension cards | One reliability figure |
| Intercom | Proof line → H1 → 2 CTAs → terms | Text plus inbox mockup | — | Inbox list, conversation with AI resolution, reply box | Review count; brand count |
| HubSpot | H1 → 2 CTAs → carousel | Text plus 4-slide carousel with video | — | Eight hubs: icon, two bullets, link | Customer count plus logo wall |
| Sprout Social | H1 with inline email capture | Text plus photo with metric overlays | — | Calendar with AI popover; four capability tabs | Result plus logo, badge, named quote; pricing |
| Hootsuite | Rotating-word H1 → 2 CTAs | Text plus live interface | — | Calendar with statuses, analytics deltas, listening, composer | Three numerals, each sourced |
| Buffer | Cookie banner, then H2 with capture | Integration tiles plus inline capture | — | — | Counter plus logo list |
| Front | Announcement → H1 → 1 CTA → proof row | Text plus keyboard-interactive video | — | Five-tab switcher with screenshots | Customer count, stat cards, quote, compliance list |
| Slack | Announcement → H1 → 2 CTAs → logos | Text, prompt chips, pausable animation | — | Four tabs with screenshots; "what's new" grid | Logos; two figures with footnotes; quote |
| Salesforce | Partner line → H1 → 2 CTAs | Text plus 12-product icon grid | Product grid acts as nav | Architecture infographic with layered alt text | 15-logo wall |
| Attio | H1 → 2 CTAs → the product | The product is the hero | Workspace sidebar, ⌘K field | Meetings, transcript, agent tool calls, scored company table | Named customer stories |
| Resend | H1 → 2 CTAs → code tabs | Text plus code sample | — | Code tabs, HTTP log, event log, email log table, editor | "Companies of all sizes trust…" |
| Make | Event bar → H1 → 2 CTAs → terms | Text plus looping video with poster | — | Six capability cards; integrations list | Team count plus logo wall |
| Zapier | H1 → 2 CTAs → agent chat | Text plus agent chat | — | Six-tab setup guide with copyable steps | Disclaimer line |
| n8n | H1 → 2 CTAs → workflow | Text plus named workflow steps | — | Workflow with an approval gate; persona case studies | Stars, rating, community size |

### B. Motion, interaction, responsive, accessibility, performance, type and colour

| Site | 3D / animation seen | Interaction seen | Responsive evidence | Accessibility evidence | Performance evidence | Type / colour / spacing |
|---|---|---|---|---|---|---|
| Stripe | Animated hero with static WebP fallback | — | H1 duplicated per breakpoint | — | Fallback asset present | — |
| Linear | — | Agent timeline with relative times | H1 duplicated | — | — | — |
| Vercel | Glow fallbacks, four variants | "Drop to deploy" | Mobile and desktop, light and dark assets | Skip link | — | Geist design system (vercel.com/design) |
| Figma | Share image is a GIF | 8-slide carousel | Text variants | Skip link; slide counter | — | — |
| Notion | Connector "Connecting…" states | — | — | — | — | — |
| Framer | Video | Agent prompt; layout variations | Breakpoint label in the mockup | — | Self-reported "Core Web Vitals GOOD" | — |
| Raycast | — | Filter field; keyboard hints | — | — | — | Swatch hex values inside a mockup only |
| Intercom | — | Shortcut hint in reply box | — | — | — | — |
| HubSpot | Carousel | Previous/Next; Play video | — | — | — | — |
| Sprout Social | — | Capability tabs | — | — | — | — |
| Hootsuite | Rotating words in the H1 | Drag hint; assistant prompts | — | Skip link | — | — |
| Buffer | Counter | — | — | — | — | — |
| Front | Video | Keyboard control; five tabs | Tab content duplicated | — | — | — |
| Slack | Hero animation | Pause/Play; tabs; carousel | — | Skip link; alt text; "Hide announcement" | — | — |
| Salesforce | — | Product grid opens a details panel | — | Skip link; descriptive alt text | — | — |
| Attio | — | ⌘K field; agent tool calls | Hero duplicated | — | — | — |
| Resend | — | Language tabs | — | — | — | — |
| Make | Looping video with poster | — | — | Alt text on card images | — | — |
| Zapier | — | Copy buttons with "Copied" state | — | — | — | — |
| n8n | — | Workflow steps; approval gate | — | — | — | — |

## What ALAMINN takes from this, and what it does not

Adopted:

1. **One promise per screen.** One H1, one subhead, at most two actions
   (Stripe, Linear, Attio, n8n). The current homepage renders 22 sections;
   the redesign groups them into the 15 blocks listed in the brief.
2. **The product is the proof.** Show the real interface with real states —
   post statuses (Hootsuite), agent tool calls (Attio), delivery events
   (Resend). ALAMINN previews must be screenshots or live data from the
   Command Center, labelled as such.
3. **Agents explain themselves.** Show what an agent ran, what it changed and
   where a person approves (Attio, n8n, Zapier). This maps directly to the
   Digital Twin states and approval gates.
4. **Every animated scene has a static fallback and a way to stop it**
   (Stripe, Vercel, Slack, Make).
5. **Accessibility is visible in the markup**: skip link on every page,
   alt text that describes diagrams, keyboard-operable controls (Vercel,
   Figma, Slack, Salesforce, Hootsuite, Front).
6. **Separate assets per theme and breakpoint** where they differ (Vercel).

Not adopted:

- Logo walls, "trusted by" counts, review counts, animated counters,
  pricing tables, email capture in the hero, rotating-word headlines,
  carousels. ALAMINN has no verified customer logos, testimonials or
  performance figures to show, and none will be invented.
- Any colour value, typeface, layout or asset from these sites.

Not verified in this pass: typography, colour, spacing, mobile behaviour,
accessibility and performance for all twenty sites, and everything after the
first text chunk of each page. A visual pass with screenshots would be
needed to fill those cells; it has not been done.

## Sources

Fetched 2026-12-03: stripe.com, linear.app, vercel.com, vercel.com/design,
figma.com, notion.com, framer.com, raycast.com, intercom.com, hubspot.com,
sproutsocial.com, hootsuite.com, buffer.com, front.com, slack.com,
salesforce.com, attio.com, resend.com, make.com, zapier.com, n8n.io.
