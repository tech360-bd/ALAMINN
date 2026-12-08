import { createHash, randomBytes } from "node:crypto";
import { env } from "@/lib/env";
import { encryptStoredAiSecret, decryptStoredAiSecret } from "@/lib/ai/free-providers";
import { db } from "@/lib/db";
import { getMetaAppCredentials } from "./meta-setup";
import { OAUTH_PROVIDER_BY_ID, OAUTH_PROVIDERS, type OAuthProviderDefinition, type OAuthProviderId } from "./oauth-catalog";

const CALLBACK_PATH = "/api/v1/admin/integrations/oauth";
const STATE_TTL_MS = 8 * 60 * 1000;
const KEY_PREFIX = "integration_oauth:";
const REQUEST_TIMEOUT_MS = 12_000;

interface OAuthState {
  provider: OAuthProviderId;
  userId: string;
  nonce: string;
  verifier: string;
  issuedAt: number;
}

interface StoredTokenResponse {
  access_token: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
}

async function providerCredentials(provider: OAuthProviderId) {
  if (provider === "meta") return getMetaAppCredentials();
  const config = env();
  const pairs = {
    google: [config.integrationOAuthGoogleClientId, config.integrationOAuthGoogleClientSecret],
    linkedin: [config.integrationOAuthLinkedinClientId, config.integrationOAuthLinkedinClientSecret],
    youtube: [config.integrationOAuthGoogleClientId, config.integrationOAuthGoogleClientSecret],
  } as const;
  const [clientId, clientSecret] = pairs[provider];
  return { clientId, clientSecret, configured: Boolean(clientId && clientSecret) };
}

export function oauthCallbackUrl(provider: OAuthProviderId): string {
  const base = new URL(env().siteUrl);
  if (base.username || base.password || base.search || base.hash || base.pathname !== "/") {
    throw new Error("NEXT_PUBLIC_SITE_URL must be an origin without credentials, path, query, or fragment for OAuth callbacks.");
  }
  if (base.protocol !== "https:" && !(env().nodeEnv !== "production" && ["localhost", "127.0.0.1", "::1"].includes(base.hostname))) {
    throw new Error("OAuth redirect origins must use HTTPS outside local development.");
  }
  return new URL(`${CALLBACK_PATH}/${provider}/callback`, base.origin).toString();
}

function stateCookieName(provider: OAuthProviderId) {
  return `alaminn_oauth_${provider}`;
}

const PENDING_STATE_PREFIX = "integration_oauth_state:";

function stateStorageKey(provider: OAuthProviderId, issuedAt: number, nonce: string) {
  return `${PENDING_STATE_PREFIX}${provider}:${String(issuedAt).padStart(13, "0")}:${nonce}`;
}

/** Consume an opaque high-entropy OAuth state once, bound to its server-side user/provider record. */
export async function readOAuthState(
  value: string | undefined,
  provider: OAuthProviderId,
  userId: string,
  expectedNonce?: string,
): Promise<OAuthState | null> {
  if (!value || value.length > 96) return null;
  const [issuedAtText, nonce, extra] = value.split(".");
  if (extra || !/^\d{13}$/.test(issuedAtText || "") || !/^[A-Za-z0-9_-]{43}$/.test(nonce || "")) return null;
  const issuedAt = Number(issuedAtText);
  if (expectedNonce !== undefined && expectedNonce !== nonce) return null;
  if (!Number.isSafeInteger(issuedAt) || Date.now() - issuedAt > STATE_TTL_MS || issuedAt > Date.now() + 30_000) return null;

  const key = stateStorageKey(provider, issuedAt, nonce);
  const row = await db.setting.findUnique({ where: { key } });
  if (!row?.value) return null;
  let state: OAuthState;
  try {
    const decoded: unknown = JSON.parse(decryptStoredAiSecret(row.value));
    if (!decoded || typeof decoded !== "object") return null;
    state = decoded as OAuthState;
  } catch {
    return null;
  }
  if (state.provider !== provider || state.userId !== userId || state.nonce !== nonce || state.issuedAt !== issuedAt || !state.verifier) return null;

  // Compare-and-delete makes state one-use even if two callback requests race.
  const consumed = await db.setting.deleteMany({ where: { key, value: row.value } });
  return consumed.count === 1 ? state : null;
}

export function oauthStateCookie(provider: OAuthProviderId) {
  return stateCookieName(provider);
}

export function oauthStateCookieOptions(provider: OAuthProviderId) {
  return {
    httpOnly: true,
    secure: env().isProd,
    sameSite: "lax" as const,
    path: `${CALLBACK_PATH}/${provider}/callback`,
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  };
}

export async function getOAuthSetupStatus() {
  return Promise.all(OAUTH_PROVIDERS.map(async (provider) => ({
    id: provider.id,
    name: provider.name,
    configured: (await providerCredentials(provider.id)).configured,
    callbackUrl: oauthCallbackUrl(provider.id),
    scopes: [...provider.scopes],
    oneTimeManualSteps: [...provider.oneTimeManualSteps],
    note: provider.note,
  })));
}

export async function getMetaOAuthAccessToken() {
  const accessKey = `${KEY_PREFIX}meta:accessToken`;
  const expiresKey = `${KEY_PREFIX}meta:expiresAt`;
  const rows = await db.setting.findMany({ where: { key: { in: [accessKey, expiresKey] } } });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  const token = decryptStoredAiSecret(values.get(accessKey));
  const expiresAtValue = values.get(expiresKey);
  const expiresAt = expiresAtValue ? new Date(expiresAtValue) : null;
  if (!token) throw new Error("Connect Meta in Integration Hub before discovering Pages.");
  if (expiresAt && (!Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now())) throw new Error("Meta consent token has expired. Reconnect Meta, then retry discovery.");
  return { token, expiresAt };
}

export async function getOAuthConnectionState(provider: OAuthProviderDefinition) {
  const keys = ["accessToken", "refreshToken", "expiresAt", "connectedAt", "accountId", "accountName", "email", "scope"]
    .map((field) => `${KEY_PREFIX}${provider.id}:${field}`);
  const rows = await db.setting.findMany({ where: { key: { in: keys } } });
  const data = new Map(rows.map((row) => [row.key, row.value]));
  const accessToken = decryptStoredAiSecret(data.get(`${KEY_PREFIX}${provider.id}:accessToken`));
  const expiresAt = data.get(`${KEY_PREFIX}${provider.id}:expiresAt`) || null;
  const expired = expiresAt ? Date.parse(expiresAt) <= Date.now() : false;
  return {
    connected: Boolean(accessToken) && !expired,
    reauthorizeRequired: Boolean(accessToken) && expired,
    accountId: data.get(`${KEY_PREFIX}${provider.id}:accountId`) || null,
    accountName: data.get(`${KEY_PREFIX}${provider.id}:accountName`) || null,
    email: data.get(`${KEY_PREFIX}${provider.id}:email`) || null,
    expiresAt,
    connectedAt: data.get(`${KEY_PREFIX}${provider.id}:connectedAt`) || null,
    grantedScopes: data.get(`${KEY_PREFIX}${provider.id}:scope`)?.split(" ").filter(Boolean) ?? [],
  };
}

export async function beginOAuth(providerId: OAuthProviderId, userId: string) {
  const provider = OAUTH_PROVIDER_BY_ID[providerId];
  if (!provider) throw new Error("Unknown OAuth provider.");
  const { clientId, configured } = await providerCredentials(providerId);
  if (!configured || !clientId) throw new Error("This provider's app credentials are not configured on the server yet.");
  const verifier = randomBytes(48).toString("base64url");
  const nonce = randomBytes(32).toString("base64url");
  const issuedAt = Date.now();
  const state: OAuthState = { provider: providerId, userId, nonce, verifier, issuedAt };
  const storageKey = stateStorageKey(providerId, issuedAt, nonce);
  const providerStatePrefix = `${PENDING_STATE_PREFIX}${providerId}:`;
  const expiredBefore = `${providerStatePrefix}${String(issuedAt - STATE_TTL_MS).padStart(13, "0")}:`;
  await db.setting.deleteMany({ where: { key: { startsWith: providerStatePrefix, lt: expiredBefore } } });
  await db.setting.upsert({
    where: { key: storageKey },
    create: { key: storageKey, value: encryptStoredAiSecret(JSON.stringify(state)) },
    update: { value: encryptStoredAiSecret(JSON.stringify(state)) },
  });
  const url = new URL(provider.authorizeUrl);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", oauthCallbackUrl(providerId));
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", provider.scopes.join(" "));
  url.searchParams.set("state", nonce);
  if (provider.supportsPkce) {
    url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
    url.searchParams.set("code_challenge_method", "S256");
  }
  if (providerId === "google" || providerId === "youtube") {
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
  }
  return { authorizationUrl: url.toString(), stateCookieValue: `${String(issuedAt).padStart(13, "0")}.${nonce}`, cookieName: stateCookieName(providerId), cookieOptions: oauthStateCookieOptions(providerId) };
}

async function readJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("The provider returned an empty response.");
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64_000) {
        await reader.cancel();
        throw new Error("The provider returned an oversized response.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Error && error.message.includes("oversized")) throw error;
    throw new Error("The provider returned an invalid response.");
  } finally {
    reader.releaseLock();
  }
}

export async function exchangeOAuthCode(providerId: OAuthProviderId, code: string, verifier: string) {
  const provider = OAUTH_PROVIDER_BY_ID[providerId];
  if (!provider) throw new Error("Unknown OAuth provider.");
  const { clientId, clientSecret } = await providerCredentials(providerId);
  if (!clientId || !clientSecret) throw new Error("The provider app credentials are not configured on the server.");

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: oauthCallbackUrl(providerId),
    client_id: clientId,
    client_secret: clientSecret,
  });
  if (provider.supportsPkce) form.set("code_verifier", verifier);
  const tokenResponse = await fetch(provider.tokenUrl, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: form,
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!tokenResponse.ok || tokenResponse.status >= 300) throw new Error("Authorization code exchange failed; no credential was stored.");
  const raw = await readJsonResponse(tokenResponse);
  if (typeof raw.access_token !== "string" || raw.access_token.length > 16_000 || raw.access_token.length < 8) {
    throw new Error("The provider did not return a valid access token.");
  }
  const token = raw as unknown as StoredTokenResponse;

  const profileResponse = await fetch(provider.profileUrl, {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!profileResponse.ok || profileResponse.status >= 300) throw new Error("Token was issued but profile verification failed; connection was not saved.");
  const profile = await readJsonResponse(profileResponse);
  const youtubeItems = providerId === "youtube" && Array.isArray(profile.items) ? profile.items as Array<Record<string, unknown>> : [];
  const youtubeChannel = youtubeItems[0];
  const youtubeSnippet = youtubeChannel?.snippet && typeof youtubeChannel.snippet === "object" ? youtubeChannel.snippet as Record<string, unknown> : {};
  const accountId = providerId === "youtube"
    ? (typeof youtubeChannel?.id === "string" ? youtubeChannel.id : "")
    : (typeof profile.sub === "string" ? profile.sub : typeof profile.id === "string" ? profile.id : "");
  const accountName = providerId === "youtube"
    ? (typeof youtubeSnippet.title === "string" ? youtubeSnippet.title.slice(0, 200) : "")
    : (typeof profile.name === "string" ? profile.name.slice(0, 200) : "");
  const email = typeof profile.email === "string" ? profile.email.slice(0, 320) : "";
  if (!accountId) throw new Error(providerId === "youtube" ? "The authorized Google account has no YouTube channel available to ALAMINN." : "The provider profile response did not include a stable account identifier.");
  if (providerId === "youtube") {
    const granted = new Set(typeof token.scope === "string" ? token.scope.split(/\s+/) : []);
    const required = OAUTH_PROVIDER_BY_ID.youtube.scopes;
    if (required.some((scope) => !granted.has(scope))) throw new Error("Google did not grant all required read-only and video-upload scopes. The YouTube connection was not saved.");
  }
  const existingAccount = await db.setting.findUnique({ where: { key: `${KEY_PREFIX}${providerId}:accountId` }, select: { value: true } });
  const existingRefresh = await db.setting.findUnique({ where: { key: `${KEY_PREFIX}${providerId}:refreshToken` }, select: { value: true } });
  if (existingAccount?.value && existingAccount.value !== accountId) {
    throw new Error("A different account is already connected for this provider. Disconnect it before switching accounts.");
  }
  const expiry = Number.isFinite(token.expires_in) && Number(token.expires_in) > 0
    ? new Date(Date.now() + Number(token.expires_in) * 1000).toISOString()
    : "";
  const values: Record<string, string> = {
    accessToken: encryptStoredAiSecret(token.access_token),
    refreshToken: token.refresh_token ? encryptStoredAiSecret(token.refresh_token) : existingRefresh?.value || "",
    expiresAt: expiry,
    connectedAt: new Date().toISOString(),
    accountId,
    accountName,
    email,
    scope: typeof token.scope === "string" ? token.scope.slice(0, 2000) : "",
  };
  await db.$transaction(Object.entries(values).map(([field, value]) => {
    const key = `${KEY_PREFIX}${providerId}:${field}`;
    return db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }));
  return { accountId, accountName, email, expiresAt: expiry || null, grantedScopes: values.scope.split(" ").filter(Boolean) };
}

export async function readOAuthAccessToken(providerId: OAuthProviderId): Promise<string | null> {
  if (!OAUTH_PROVIDER_BY_ID[providerId]) return null;
  const row = await db.setting.findUnique({ where: { key: `${KEY_PREFIX}${providerId}:accessToken` }, select: { value: true } });
  const token = decryptStoredAiSecret(row?.value);
  const expiry = await db.setting.findUnique({ where: { key: `${KEY_PREFIX}${providerId}:expiresAt` }, select: { value: true } });
  if (!token || (expiry?.value && Date.parse(expiry.value) <= Date.now())) return null;
  return token;
}

export async function disconnectOAuth(providerId: OAuthProviderId) {
  if (!OAUTH_PROVIDER_BY_ID[providerId]) throw new Error("Unknown OAuth provider.");
  await db.setting.deleteMany({ where: { key: { startsWith: `${KEY_PREFIX}${providerId}:` } } });
}

export function parseOAuthProvider(value: string): OAuthProviderId | null {
  return Object.hasOwn(OAUTH_PROVIDER_BY_ID, value) ? value as OAuthProviderId : null;
}
