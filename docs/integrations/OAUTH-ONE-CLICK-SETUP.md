# One-click OAuth account setup — Phase 1 identity baseline and Phase 2 Meta social extension

**Status:** Google and LinkedIn remain identity-only. Meta now requests reviewed Page/Instagram permissions and includes selected-resource binding into the existing Social Command Center (see [Phase 2 implementation report](./META-SOCIAL-COMMAND-CENTER-PHASE-2.md)). No provider credentials are configured here, no live provider verification has occurred, and no accounts were connected or provider-side actions made.

## What it does

The existing `/admin/integrations` hub now includes a one-click OAuth setup area. It reports server-side app configuration, generates each callback URL from `NEXT_PUBLIC_SITE_URL`, shows fixed least-scope identity permissions, identifies provider-console prerequisites, and starts an admin-authorized authorization-code flow. OAuth start uses an unpredictable state, a signed short-lived HttpOnly/SameSite=Lax cookie bound to the initiating user, PKCE S256 where enabled, fixed provider endpoints, a fixed redirect URI and a bounded code exchange. The callback validates the active user/permission and state, verifies the provider profile, encrypts credentials with the existing integration secret envelope, stores only masked/summary connection data for UI use, and writes audit events without token/code values. Provider URLs are constants; request parameters cannot select a token or profile endpoint.

Google and LinkedIn profiles remain **identity-only**. Meta’s current consent profile is the expanded Phase 2 Social Command Center profile:

| Provider | Requested scope | Callback path | Automated by this flow | Not enabled by this flow |
|---|---|---|---|---|
| Google | `openid email profile` | `/api/v1/admin/integrations/oauth/google/callback` | Account consent, code exchange, account identity, encrypted token storage. | Calendar/Drive/YouTube/Analytics API access, product scopes, webhook setup, token refresh/use by product adapters. |
| Meta | `public_profile email pages_show_list pages_read_engagement pages_manage_posts pages_manage_metadata instagram_basic instagram_content_publish instagram_manage_comments` | `/api/v1/admin/integrations/oauth/meta/callback` | Consent, identity validation, granted-scope discovery, eligible Page/linked Instagram discovery, explicit multi-resource selection, encrypted SocialAccount token storage, supported capability binding and per-resource webhook subscription reconciliation. | Ads, arbitrary Groups/personal profile publishing, Facebook publishing outside the existing text Page adapter, Instagram formats beyond existing single-image adapter, automatic token refresh or provider-side grant revocation. Permissions/app review and webhook dashboard setup remain external requirements. |
| LinkedIn | `openid profile email` | `/api/v1/admin/integrations/oauth/linkedin/callback` | Account consent, code exchange, identity verification, encrypted token storage. | Post publishing, organization/ads/messaging access, webhook products; those require additional LinkedIn products/approval and separate adapter work. |

A stored OAuth grant is not evidence that an ALAMINN feature is provider-connected or live-verified. Meta capabilities are gated by the exact granted scopes and Page tasks; see the Phase 2 report for provider approval boundaries and verification status. No live Meta publish or webhook delivery has been performed.

## What is one-time manual and why

The app cannot create its own developer application, legally accept provider terms, obtain app review/business verification, or grant itself production permission. For each provider, the owner must:

1. Create/select one provider application, enable the approved product and obtain its app-level client ID/secret.
2. Add the exact callback URL displayed for the current deployment to the provider app's redirect allowlist once (the app cannot safely self-register an arbitrary callback URL).
3. Complete any provider-required app review, business verification, privacy-policy/terms, test-user restrictions, or permission approval.
4. Place client ID/secret in the server secret manager using `INTEGRATION_OAUTH_{GOOGLE|META|LINKEDIN}_CLIENT_ID` and `_CLIENT_SECRET`. Never enter a client secret in a connected account form, browser, repository or chat.
5. Create/approve the corresponding Service Review item before starting OAuth (`meta-ai`, `google-oauth-identity`, `linkedin-oauth-identity`). The app re-checks that governance gate when starting authorization.

After that one-time app setup, each account owner uses the provider consent screen; they do not manually enter a callback, API key or provider endpoint.

## Safety boundaries and current limitations

- Admin endpoints require `integration_settings.view/update`; state is tied to the initiating user and expires after eight minutes. OAuth uses fixed provider hosts and HTTPS outside local development. Cookies are `Secure` in production and scoped to the provider callback path.
- Tokens are encrypted at rest with the existing `INTEGRATION_ENCRYPTION_KEY`-based integration crypto envelope; raw credentials, authorization codes, tokens and provider error bodies are not returned to clients or written to audit metadata.
- `/api/v1/admin/integrations/oauth` reports token presence/expiry and masked account metadata only. OAuth disconnect removes that provider identity grant locally and does not guarantee remote grant revocation; revoke the grant in provider account security settings when needed. For Meta, selected SocialAccount Page tokens are separate credentials and are not implicitly deleted by disconnecting the OAuth identity. Explicitly disconnect each SocialAccount in Accounts & publishing when that is intended.
- This OAuth identity store still supports one identity per provider and blocks silently replacing it with another Meta identity. For Meta Social Command Center resources, Phase 2 creates one existing `SocialAccount` row per explicitly selected Page/Professional Instagram account; existing connected rows are preserved. Meta access-token refresh and remote grant revocation are not implemented. Expired grants require reauthorization. See [Phase 2 report](./META-SOCIAL-COMMAND-CENTER-PHASE-2.md) for current adapter, webhook, test and approval limitations.
- Google, Meta and LinkedIn credential variables are server-only. The callback origin is generated from the configured public site URL; never derive it from an untrusted request Host header.
- One-time provider app operations and consent/Service Review are deliberately not bypassed. No live OAuth connection has been tested in this sandbox. Test provider flows only after app registrations, callback allowlists, governance approvals, and an isolated test account are approved.

## Local validation plan (mock only)

Use fixed mocked HTTP responses for authorization/token/profile exchanges; test state tamper/replay/expiry/user-binding, PKCE values, callback URL exactness, code/token redaction, malformed provider responses, provider denial, permission failure, governance denial, disconnect locality and UI readiness states. Do not use actual owner tokens or run provider calls in tests. Provider acceptance requires a separately approved sandbox app/account and should not perform publish, send, ads spend or webhook mutation.
