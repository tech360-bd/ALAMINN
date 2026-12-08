import type { OAuthProviderId } from "./oauth-catalog";

/** These IDs are reviewed by the existing Service Review gate before any OAuth redirect. */
export const OAUTH_PROVIDER_TO_REVIEW_ID: Readonly<Record<OAuthProviderId, string>> = {
  meta: "meta-ai",
  google: "google-oauth-identity",
  linkedin: "linkedin-oauth-identity",
  youtube: "youtube-data-api",
};
