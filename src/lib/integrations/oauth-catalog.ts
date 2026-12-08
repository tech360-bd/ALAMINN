/**
 * OAuth provider metadata safe to expose to the admin Integration Hub.
 * Provider URLs are fixed here (never supplied by a request); credentials are
 * resolved server-side only in oauth-server.ts.
 */
export type OAuthProviderId = "google" | "meta" | "linkedin" | "youtube";

export interface OAuthProviderDefinition {
  id: OAuthProviderId;
  name: string;
  authorizeUrl: string;
  tokenUrl: string;
  profileUrl: string;
  scopes: readonly string[];
  supportsPkce: boolean;
  /** Provider-console work that cannot be completed by the OAuth API itself. */
  oneTimeManualSteps: readonly string[];
  note: string;
}

export const OAUTH_PROVIDERS: readonly OAuthProviderDefinition[] = [
  {
    id: "google",
    name: "Google",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    profileUrl: "https://openidconnect.googleapis.com/v1/userinfo",
    scopes: ["openid", "email", "profile"],
    supportsPkce: true,
    oneTimeManualSteps: [
      "Create or select a Google Cloud OAuth application and complete any required consent-screen verification.",
      "Register the exact callback URL shown here as an authorized redirect URI once. Google does not let an unrelated app register this URI on your behalf.",
      "Provide the app-level client ID and secret to the server secret store; individual accounts connect with Google consent and do not enter API keys.",
    ],
    note: "Connects a Google identity only. Product-specific scopes (Calendar, Drive, YouTube, Analytics) must be added through a separately reviewed least-privilege profile before those APIs are enabled.",
  },
  {
    id: "meta",
    name: "Meta (Facebook / Instagram)",
    authorizeUrl: "https://www.facebook.com/v26.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v26.0/oauth/access_token",
    profileUrl: "https://graph.facebook.com/v26.0/me?fields=id,name",
    scopes: ["public_profile", "email", "pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_manage_metadata", "instagram_basic", "instagram_content_publish", "instagram_manage_comments"],
    supportsPkce: false,
    oneTimeManualSteps: [
      "Create or select one Meta Developer app and add the Facebook Login product.",
      "Register the exact callback URL shown here once in the app's valid OAuth redirect URI list.",
      "Complete any required Business Verification, App Review and Advanced Access approval before requesting Page, Instagram publishing, messaging or advertising scopes.",
      "Keep the Meta app ID and app secret in the server secret store; account owners use the Meta consent screen, not per-account API-key forms.",
    ],
    note: "Facebook Login profile for authorized Facebook Pages and linked Instagram Professional accounts. Requests Page discovery, Page publishing and webhook metadata, and Instagram professional publishing/comment permissions. It does not access personal profiles as publishing destinations, Groups, or advertising APIs. Capabilities are granted-scope and Page-task gated; Meta App Review/Advanced Access may be required.",
  },
  {
    id: "youtube",
    name: "YouTube Channel",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    profileUrl: "https://www.googleapis.com/youtube/v3/channels?part=id,snippet,statistics,contentDetails&mine=true",
    scopes: ["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload"],
    supportsPkce: true,
    oneTimeManualSteps: [
      "Configure the Google OAuth client ID and secret in the approved server secret manager. Add the exact YouTube callback URL shown here to Authorized redirect URIs.",
      "Enable YouTube Data API v3 in the Google Cloud project. Google may require OAuth verification and quota approval for broader use; quota and feature availability are shown separately.",
      "The requested YouTube scopes are limited to read-only channel/video access and video upload management. The broader full-account YouTube scope is intentionally not requested. Use the grant only for the ALAMINN channel you explicitly authorize.",
      "Create and approve a Service Review for youtube-data-api before starting OAuth. OAuth remains blocked until that governance gate allows staging.",
    ],
    note: "Dedicated YouTube authorization using the configured Google OAuth client. Reads the authorized channel and uploaded videos; mutations and uploads require explicit owner confirmation. Tokens stay encrypted on the server.",
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    authorizeUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    profileUrl: "https://api.linkedin.com/v2/userinfo",
    scopes: ["openid", "profile", "email"],
    supportsPkce: true,
    oneTimeManualSteps: [
      "Create or select one LinkedIn Developer app and request the applicable products/permissions.",
      "Register the exact callback URL shown here once in the app's authorized redirect URLs.",
      "Provide the app-level client ID and secret to the server secret store. Posting, organization, advertising and messaging permissions require separate product approval and are not requested by this identity profile.",
    ],
    note: "OIDC identity connection only. No content is published and no organization or advertising account is changed.",
  },
] as const;

export const OAUTH_PROVIDER_BY_ID: Readonly<Record<string, OAuthProviderDefinition>> =
  Object.fromEntries(OAUTH_PROVIDERS.map((provider) => [provider.id, provider]));
