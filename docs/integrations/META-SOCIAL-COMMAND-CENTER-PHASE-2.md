# Meta Social Command Center integration — Phase 2

**Implementation status:** Implemented in code; mocked; not connected to Meta in this environment. Meta App Review/Advanced Access and callback/webhook app setup are not verified. No production migration, provider connection, public post, or live webhook test has been performed.

## Architecture reuse report

- **OAuth and identity:** The existing `/api/v1/admin/integrations/oauth` flow and `src/lib/integrations/oauth-server.ts` remain the entry point. OAuth state stays user-bound/one-use; its existing integration crypto envelope stores the user grant. The selected Meta Page tokens are separately encrypted with the existing social `encryptToken` envelope because the Social Command Center adapters decrypt that format. Never pass the identity token straight to an adapter.
- **Resource model:** Each selected Page or Professional Instagram account is a normal `SocialAccount` row (unique platform/external ID). No parallel Meta account database or schema migration was introduced. Discovery is read-only; candidates and Page tokens are not persisted until an administrator explicitly selects resources. Existing connected credentials remain untouched unless that connected resource is explicitly checked for token renewal; selected disconnected/pending rows are updated explicitly.
- **Publishing:** The existing Facebook/Instagram adapters and Social Content scheduler remain in use. Meta-created rows start `automationEnabled=false`, `responseMode=approval`; the existing global publishing switch, approval, credential, expiry, health and capability checks still gate delivery. The Facebook and Instagram adapter Graph requests use the current v26.0 release documented at implementation time; WhatsApp endpoints were intentionally not changed by this Meta social work.
- **Webhooks:** The existing `/api/v1/social/webhooks/{facebook,instagram}` endpoint continues to verify the GET challenge with `META_WEBHOOK_VERIFY_TOKEN` and validate POST `X-Hub-Signature-256` using `META_APP_SECRET` before event processing. Supported per-resource subscription requests/status use the SocialAccount `webhookVerified`/health fields. Meta Webhooks object/callback/field configuration remains an app-level dashboard step; Instagram field setup is manual in the Meta App Dashboard.
- **Permissions and audit:** Social account operations require `social.accounts.manage`; discovery and selection write metadata-only audit events. OAuth identity remains behind the existing integration permissions/governance gate. Audit fields contain counts/platforms, not access tokens or response bodies.

## Meta permission and capability matrix

Requested Meta permissions: `public_profile`, `email`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `pages_manage_metadata`, `instagram_basic`, `instagram_content_publish`, and `instagram_manage_comments`. Granted permissions are queried from `/me/permissions`; denied scopes are not represented as capabilities. Meta App Review/Advanced Access, business verification, account role/task, product setup and policy eligibility may still be required.

| Resource/use | Required scope/task checks in this implementation | Capability / operational result | Status and external dependency |
|---|---|---|---|
| Discover Pages | `pages_show_list`; `/me/accounts` with `id,name,access_token,tasks,instagram_business_account` | Lists Pages the consenting Meta user can access; pagination capped at 2,000 rows | Implemented; mock-tested; provider-connected only after an approved Meta app and consent |
| Discover linked Instagram | `pages_show_list` plus `instagram_basic`; linked `instagram_business_account` is returned from accessible Pages | Only Instagram Professional accounts linked to an enumerated Facebook Page; no personal Instagram or unlinked account | Implemented; mock-tested; requires eligible Instagram/Page setup and Meta access |
| Facebook Page text publishing | `pages_manage_posts` plus Page task `CREATE_CONTENT` (or `PROFILE_PLUS_CREATE_CONTENT`) | `publish` capability is attached only when both permission and task are present; uses existing Page `/feed` adapter | Implemented, mocked by resource tests; real publish not verified; Meta permission approval may be required |
| Instagram image publishing | `instagram_basic`, `instagram_content_publish`, `pages_read_engagement`, linked Page-backed Professional account, and Page task `CREATE_CONTENT` (or `PROFILE_PLUS_CREATE_CONTENT`) | `publish` capability only when required scopes are granted; uses existing one-public-HTTPS-image `/media` → status poll → `/media_publish` workflow | Existing workflow reused; Graph API provider success is not live-verified. Videos, Reels, Stories and carousels are not claimed by this adapter. Media must be publicly accessible to Meta at publish time; Meta limits apply (published docs describe 100 API-published posts per rolling 24 hours) |
| Page feed webhooks | `pages_manage_metadata`; a Page user with the `MODERATE` task must grant/install the app | Reconcile `/{page-id}/subscribed_apps?subscribed_fields=feed`; subscription result stored on the account | Automated per selected resource where provider permits; requires one-time Page Webhooks product callback/field setup, valid verify token, live TLS, app permission/review and Page installation |
| Instagram comments webhooks | `instagram_basic`, `instagram_manage_comments`, `pages_manage_metadata`, `pages_read_engagement`, `pages_show_list`; linked account; `MODERATE` task for app installation | Reconcile selected Instagram account `subscribed_apps` `comments` field. Existing receiver verifies signed events | Per-resource step is attempted where Meta supports it. Instagram object/field configuration and callback URL/verify token are one-time manual Meta App Dashboard tasks. No live events verified |
| Facebook comments, DMs, groups, personal profiles, ads | No capability granted by this Meta selection flow | No new Facebook comment/DM, arbitrary Group, personal-profile or Ads capability is enabled by this work | Not claimed / unsupported here; requires separate documented permissions and adapter validation |
| Token lifecycle | Existing OAuth expiry recorded; `/me/permissions` and `/me/accounts` validate a usable user grant during discovery | Page token is encrypted with social crypto; no automatic Meta refresh or remote revocation is implemented. Expired grant asks for reconnect; local disconnect is not provider revocation | Implemented local encryption and expiry checks; refresh/remote revoke remain unsupported. Use Meta account security settings to revoke grant |

Permissions and Page tasks shown in the account picker reflect the returned user grant and Page tasks. A displayed capability is eligibility, not proof a particular post will be accepted; Meta can additionally reject publishing due to media, app mode/review, Page Publishing Authorization, policy, or account eligibility. The scheduler will not infer success from OAuth consent.

## Feature status labels

- **Implemented:** Meta OAuth scope profile; secured resource-discovery and explicit multi-selection API; encrypted selected Page tokens; SocialAccount binding; permission/task-derived capabilities; selection UI; per-resource subscription reconcile/status; reuse of current adapters and scheduler.
- **Mock-tested:** `tests/lib/meta-social-setup.test.ts` and the OAuth tests listed below. These validate scope filtering, no pre-selection persistence, multi-resource discovery/binding, token encryption handoff and subscription success response. They do not call Meta.
- **Provider-connected:** Not yet. No Meta app credential, approved test user or sandbox token exists in the workspace.
- **Live-verified:** None. No Meta provider request, webhook, health check or post has been made.
- **Requires Meta approval:** Advanced Access/App Review for non-role/test users and requested Page/Instagram permissions, business verification where applicable, any required Page Publishing Authorization, and Meta policy approval.
- **Requires one-time manual configuration:** Meta Developer App and Facebook Login for Business / Instagram use case; production callback URL allowlist; Webhooks product callback URL and verification token; Page `feed` and Instagram `comments` fields; live TLS; `INTEGRATION_OAUTH_META_CLIENT_ID`, `INTEGRATION_OAUTH_META_CLIENT_SECRET`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, and the existing `INTEGRATION_ENCRYPTION_KEY` key management. Do not share secrets in chat or enter them in account forms.

## Manual setup and safe verification checklist

1. Owner selects/creates the Meta app and configures the Facebook Login for Business / Instagram professional-account product setup that supports Facebook Login. Confirm correct app mode, privacy policy, terms, deletion/callback URLs and test users.
2. Configure exact callback `/api/v1/admin/integrations/oauth/meta/callback` on the production origin. Do not derive it from a request Host header.
3. Request only scopes needed for the desired supported workflows. Submit Meta review/Advanced Access and business verification where required. Verify each permission appears as granted before claiming its capability.
4. Configure app server secrets through the approved secret manager. Ensure dedicated encryption key stability and backup/rotation process; never rotate encryption keys without running the existing safe token-key rotation plan.
5. In App Dashboard Webhooks configure callback URLs `/api/v1/social/webhooks/facebook` and `/api/v1/social/webhooks/instagram`, separate object/field settings, and the matching `META_WEBHOOK_VERIFY_TOKEN`. Ensure `META_APP_SECRET` matches the app used by OAuth; callback verification and HMAC POST signature are fail-closed.
6. Use an approved isolated test Page and linked Instagram Professional account. Connect Meta, discover, inspect actual permissions/tasks, then explicitly select only intended resources. Confirm selected SocialAccount rows have encrypted tokens, `automationEnabled=false`, and correct capabilities.
7. Verify Page feed and Instagram comments subscriptions in Meta and ALAMINN; test challenge and signed webhook delivery only with approved test data. Failed subscriptions show a retry/reconnect status and do not imply webhook delivery.
8. Test publishing only after owner approval, with a non-public/non-customer sandbox target and approved media. Keep global publishing disabled until approved. Confirm provider result ID and scheduler audit before any production use.
9. Reconnect expired accounts through OAuth and explicitly select the resource to update. Disconnecting local ALAMINN credentials does not remotely revoke a Meta grant; revoke in the Meta user/business settings if needed.

## Local test evidence

Last local run for this Phase 2 slice: `npx vitest run tests/lib/meta-social-setup.test.ts tests/lib/meta-social-publishing.test.ts tests/lib/integration-oauth.test.ts tests/lib/integrations.test.ts tests/unit/social-policy.test.ts tests/integration/social-publisher-recovery.test.ts --reporter=dot` — 6 files, 53 tests passed. `npx tsc -p tsconfig.typecheck.json --noEmit` passed after generating the local Prisma client. Targeted ESLint completed with zero errors and one existing React hook warning in `src/app/admin/social/accounts/page.tsx` at its original load effect. `git diff --check` passed. No real Meta credentials/API call were used.

## Exact next phase recommendation

**Phase 2B — owner-approved Meta sandbox verification only:** provision an isolated Meta Developer test app and role-bound Page/Instagram Professional test account; complete the manual callback/Webhooks setup and permission review; run OAuth discovery, per-resource subscription and non-public test publish checks with global production publishing disabled. Record Meta app mode, exact granted scopes/tasks, subscription responses, sanitized provider errors and test post IDs. Do not enable production publishing or broaden scope until that evidence is reviewed and the owner explicitly approves.

## Official Meta references checked

- [Graph API User Accounts (`/{user-id}/accounts`)](https://developers.facebook.com/docs/graph-api/reference/user/accounts/)
- [Instagram Platform overview](https://developers.facebook.com/docs/instagram-platform/overview/)
- [Instagram App creation / Facebook Login setup](https://developers.facebook.com/docs/instagram-platform/create-an-instagram-app/)
- [Instagram content publishing](https://developers.facebook.com/docs/instagram-platform/content-publishing/)
- [Meta Webhooks getting started](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/)
- [Meta Page Webhooks reference](https://developers.facebook.com/docs/graph-api/webhooks/reference/page)
- [Instagram Webhooks](https://developers.facebook.com/documentation/instagram-platform/webhooks.md)
- [App subscriptions endpoint reference](https://developers.facebook.com/docs/graph-api/reference/app/subscriptions)
