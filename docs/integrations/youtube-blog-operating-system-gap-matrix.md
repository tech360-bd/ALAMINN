# ALAMINN YouTube + Blog Operating System — execution matrix

Repository baseline inspected on 2026-12-07. This is an implementation tracker, not a completion claim. Existing ALAMINN routes and data models are reused; no second CMS, social account registry, or AI provider router is being introduced.

## Existing reusable systems

- `/admin/video-studio`: AI-assisted storyboard/script editor and persisted `KitDocument` storyboards; it is not a video renderer or YouTube manager.
- `/admin/journal`: the existing Article/Journal CMS, draft/review/publish workflow, media relationships, preview, and revision/media handling. `/admin/articles` redirects here.
- `/admin/ai-agents`, `/api/v1/admin/ai-agent/chat`, and the existing multi-provider AI router; persistent AI workflow models also exist (`AiTask`, `AgentWorkflowJob`, `AgentExecution`).
- `/admin/integrations` and the server-only OAuth service, using encrypted `Setting` envelopes, state-bound callbacks, provider governance and audit logs.
- Existing SEO helpers, `MediaAsset`, `Article`, `Setting`, and audit infrastructure.
- No YouTube OAuth provider, YouTube Data API client, YouTube channel model, resumable upload UI, live broadcast/transmission service, or YouTube-to-article workflow was present in the inspected baseline.

## Requirement matrix

| Requirement group | Existing ALAMINN capability | Current implementation in this branch | Honest status / remaining work |
|---|---|---|---|
| 1. Dashboard / navigation | Admin workspaces and role-gated pages | Existing Video Studio now embeds a YouTube channel manager; Integration Hub remains the OAuth entry point | Implemented for channel read and metadata editing; requested 24 distinct navigation destinations are not all built |
| 2. YouTube channel OAuth | Generic Google identity OAuth only | Dedicated YouTube OAuth profile uses configured Google client credentials, YouTube scopes, existing signed-state callback and encrypted token storage | Implemented; blocked until Google client credentials, callback registration, API enablement, and new-service review approval |
| 3. Channel identity/statistics | None | Read authorized channel details through YouTube Data API | Implemented; no real account evidence |
| 4. Video library / metadata | Storyboard kit only | Read uploaded video details and playlists; explicit-confirmation metadata update endpoint | Implemented for list/read and title/description/tags/category/language/privacy update; no provider verification |
| 5. Upload | No YouTube upload | Owner/Super Admin resumable server-proxied uploads with bounded chunks, encrypted upload-session URLs, idempotency key, progress, recovery/status query, explicit confirmation, and completion only when YouTube returns a verifiable video ID | Implemented in code; no account/API upload verification. Fixed 512 MiB server cap; UI/device/proxy limit compatibility still needs E2E testing |
| 6. Description and SEO studio | Existing AI router and storyboard drafts | Blog-to-YouTube package generates YouTube title, description and tags from a selected ALAMINN Blog article, with validated timed storyboard and persistent document metadata | Partial; no independent channel SEO analytics, thumbnail concepts/assets, A/B experiments, or real AI-provider generation verified |
| 7. Thumbnail and playlist mutation | Existing Media Library and official embeds | Read playlists only | Not started; YouTube thumbnail/playlist writes need safe confirmation and supported API checks |
| 8. Live broadcasts | No YouTube live API | Not started | Blocked until API/account eligibility; actual media transmission needs an encoder service and cannot be represented by broadcast creation |
| 9. Article URL to original discussion article | SSRF/DNS-pinning primitives, robots policy, and Article CMS | Journal Studio `Draft from source` fetches bounded public HTML/plain text via DNS-pinned, same-origin redirect-limited fetch; rejects disallowed/unknown robots permission; removes markup/active blocks; passes source as untrusted data to AI; creates source-attributed draft/private only | Implemented in code and helper-tested; no real source URL was fetched. Content quality, host policy, and editorial rights still require owner review |
| 10. YouTube to Blog | Article CMS and official YouTube embeds | Owner/Super Admin workflow verifies YouTube video metadata through API, requires owner-supplied notes or authorized transcript, clearly states metadata is not viewing/transcript, preserves canonical source URL and official privacy-enhanced embed, and creates draft/private only | Implemented in code; blocked until OAuth + Service Review. No video was watched and no transcript was retrieved or verified |
| 11. Blog-to-YouTube | Article CMS and storyboard generator | Owner/Super Admin can select an existing Blog article in Video Studio and create a persisted title/description/tags + timed storyboard package using the existing AI router; package can be reviewed/exported and is explicitly not rendered/uploaded | Implemented in code; no external AI generation run. Separate human review and a video renderer/encoder remain necessary |
| 12. Calendar/queue | Existing automation/job models | Not yet connected to YouTube/Blog operations | Not started |
| 13. AI Agent execution | Existing dashboard chat and durable workflow models | No YouTube-specific tools/tasks yet | Not started; any mutation requires explicit approval and actual provider result |
| 14. Approval and automation | Article status/permission checks, Service Review gates | YouTube OAuth and write endpoints use Service Review and owner-confirmation gates | Partial; per-resource allowlists, automation rules and emergency pause not connected |
| 15. Analytics/quotas/recovery | Existing admin analytics, audit, task models | API calls are server-side and bounded; some error statuses are surfaced | Partial; quota budgets, alerting, retries, and recovery center remain |
| 16. Security | Existing auth/RBAC, same-origin kits, encrypted OAuth settings, audit log, bounded bodies, SSRF guard | YouTube Owner/Super Admin APIs, fixed Google origins, server token refresh, bounded response parsing and bodies, request rate limits, encrypted upload-session URLs, audit events | Implemented for current endpoints; require security tests and route review |
| 17. Real-account verification | No authorized channel supplied | No credentials or provider call made in this work | Blocked by explicit owner authorization and Google/YouTube setup; no sandbox/real evidence |

## Current checkpoint

- No schema migration added. Existing `Setting` is used for OAuth token and encrypted upload-session state; `Article` remains the Blog record and `KitDocument` remains the storyboard/YouTube production-package store.
- The YouTube OAuth request was narrowed to `youtube.readonly` + `youtube.upload`; the broader full-account `youtube` scope is intentionally not requested, and the callback refuses to persist consent if either required scope is absent.
- Source-to-Blog and Blog-to-YouTube workflows create private draft records only. Web sources require a robots.txt allow decision and use bounded, DNS-pinned fetching with same-origin redirects; YouTube Blog drafts require owner-supplied notes/authorized transcript and use verified metadata only.
- Focused tests cover the source text/video URL helpers, OAuth flow and channel identity, mocked YouTube API/token refresh, and Meta setup. They do not invoke AI or real providers.
- Google OAuth credentials must be configured in ALAMINN's approved server secret manager; never paste them or encryption keys into chat.
- YouTube is a new, non-baseline external service. It must receive an explicit Service Review decision before OAuth/API access; the implementation does not add it to the frozen baseline allowlist.
- All YouTube actions are development code only. No OAuth, API, upload, broadcast, Blog publication, production deployment, or live account verification was performed.
- Local automated tests can prove code behavior with mocked providers only; they are not YouTube evidence.
