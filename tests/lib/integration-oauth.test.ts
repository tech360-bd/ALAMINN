import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const oauthEnv = vi.hoisted(() => ({
  current: {
    nodeEnv: "test",
    siteUrl: "https://alaminn.test",
    integrationOAuthGoogleClientId: "google-client-test",
    integrationOAuthGoogleClientSecret: "google-secret-test",
    integrationOAuthMetaClientId: "meta-client-test",
    integrationOAuthMetaClientSecret: "meta-secret-test",
    integrationOAuthLinkedinClientId: "linkedin-client-test",
    integrationOAuthLinkedinClientSecret: "linkedin-secret-test",
  },
}));
const oauthStateRecords = vi.hoisted(() => new Map<string, string>());
const oauthDb = vi.hoisted(() => ({
  setting: {
    upsert: vi.fn(async (input: { where: { key: string }; create: { key: string; value: string }; update: { value: string } }) => {
      oauthStateRecords.set(input.where.key, input.update.value || input.create.value);
      return { key: input.where.key, value: oauthStateRecords.get(input.where.key) };
    }),
    findMany: vi.fn(async () => []),
    findUnique: vi.fn(async (input: { where: { key: string } }) => {
      const value = oauthStateRecords.get(input.where.key);
      return value === undefined ? null : { key: input.where.key, value };
    }),
    deleteMany: vi.fn(async (input: { where: { key: string | { startsWith?: string; lt?: string }; value?: string } }) => {
      if (typeof input.where.key === "string") {
        const value = oauthStateRecords.get(input.where.key);
        if (value === undefined || (input.where.value !== undefined && value !== input.where.value)) return { count: 0 };
        oauthStateRecords.delete(input.where.key);
        return { count: 1 };
      }
      let count = 0;
      for (const key of oauthStateRecords.keys()) {
        if (input.where.key.startsWith && !key.startsWith(input.where.key.startsWith)) continue;
        if (input.where.key.lt && key >= input.where.key.lt) continue;
        oauthStateRecords.delete(key);
        count++;
      }
      return { count };
    }),
  },
  $transaction: vi.fn(async (operations: Promise<unknown>[]) => Promise.all(operations)),
}));

vi.mock("@/lib/env", () => ({ env: () => oauthEnv.current }));
vi.mock("@/lib/db", () => ({ db: oauthDb }));
vi.mock("@/lib/ai/free-providers", () => ({
  encryptStoredAiSecret: (value: string) => `encrypted:${value}`,
  decryptStoredAiSecret: (value?: string | null) => value?.startsWith("encrypted:") ? value.slice(10) : "",
}));

import { beginOAuth, exchangeOAuthCode, getMetaOAuthAccessToken, getOAuthConnectionState, oauthCallbackUrl, readOAuthState } from "@/lib/integrations/oauth-server";
import { OAUTH_PROVIDERS } from "@/lib/integrations/oauth-catalog";

describe("OAuth onboarding catalog and state", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "oauth-test-state-secret-with-sufficient-entropy");
    vi.useRealTimers();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("defines fixed callback URLs and provider-specific OAuth scopes", () => {
    expect(OAUTH_PROVIDERS.map((provider) => provider.id)).toEqual(["google", "meta", "youtube", "linkedin"]);
    for (const provider of OAUTH_PROVIDERS) {
      expect(oauthCallbackUrl(provider.id)).toBe(`https://alaminn.test/api/v1/admin/integrations/oauth/${provider.id}/callback`);
      expect(provider.scopes.length).toBeGreaterThan(0);
      if (provider.id !== "meta") expect(provider.scopes.join(" ")).not.toMatch(/ads|publish|calendar\.events|drive|manage_messages/i);
    }
  });

  it("creates an administrator-bound state cookie and Google PKCE authorization URL", async () => {
    const flow = await beginOAuth("google", "admin-user-7");
    const url = new URL(flow.authorizationUrl);
    const state = await readOAuthState(flow.stateCookieValue, "google", "admin-user-7", url.searchParams.get("state") || undefined);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(oauthCallbackUrl("google"));
    expect(url.searchParams.get("state")).toBe(state?.nonce);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("client_secret")).toBeNull();
    expect(flow.cookieOptions.httpOnly).toBe(true);
    expect(flow.cookieOptions.sameSite).toBe("lax");
    expect(flow.cookieOptions.path).toContain("/callback");
    expect(state?.verifier.length).toBeGreaterThan(40);
    await expect(readOAuthState(flow.stateCookieValue, "google", "admin-user-7", state?.nonce)).resolves.toBeNull();
  });

  it("uses fixed provider destinations with Meta social scopes and identity-only Google/LinkedIn scopes", async () => {
    const [meta, linkedin] = await Promise.all([beginOAuth("meta", "a"), beginOAuth("linkedin", "b")]);
    expect(new URL(meta.authorizationUrl).origin).toBe("https://www.facebook.com");
    expect(new URL(linkedin.authorizationUrl).origin).toBe("https://www.linkedin.com");
    expect(new URL(meta.authorizationUrl).searchParams.get("scope")).toBe("public_profile email pages_show_list pages_read_engagement pages_manage_posts pages_manage_metadata instagram_basic instagram_content_publish instagram_manage_comments");
    expect(new URL(linkedin.authorizationUrl).searchParams.get("scope")).toBe("openid profile email");
    expect(new URL(meta.authorizationUrl).searchParams.has("code_challenge")).toBe(false);
    expect(new URL(linkedin.authorizationUrl).searchParams.get("code_challenge_method")).toBe("S256");
  });

  it("uses the dedicated YouTube least-privilege profile with PKCE and Google offline consent", async () => {
    const flow = await beginOAuth("youtube", "youtube-owner");
    const url = new URL(flow.authorizationUrl);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("redirect_uri")).toBe(oauthCallbackUrl("youtube"));
    expect(url.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.has("client_secret")).toBe(false);
  });

  it("rejects state tampering, user substitution, provider substitution and expiration", async () => {
    const flow = await beginOAuth("google", "admin-user");
    const nonce = new URL(flow.authorizationUrl).searchParams.get("state") || undefined;
    await expect(readOAuthState(`${flow.stateCookieValue}x`, "google", "admin-user", nonce)).resolves.toBeNull();
    await expect(readOAuthState(flow.stateCookieValue, "google", "other-user", nonce)).resolves.toBeNull();
    await expect(readOAuthState(flow.stateCookieValue, "meta", "admin-user", nonce)).resolves.toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 9 * 60 * 1000);
    await expect(readOAuthState(flow.stateCookieValue, "google", "admin-user", nonce)).resolves.toBeNull();
  });

  it("exchanges a provider code against fixed endpoints and stores the token encrypted", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "provider-access-token", token_type: "Bearer", expires_in: 3600, refresh_token: "provider-refresh-token", scope: "openid email profile" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ sub: "google-subject-1", name: "OAuth Test User", email: "oauth@example.test" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await exchangeOAuthCode("google", "authorization-code-test", "pkce-verifier-test");
    expect(result).toMatchObject({ accountId: "google-subject-1", accountName: "OAuth Test User", email: "oauth@example.test", grantedScopes: ["openid", "email", "profile"] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(form.get("code")).toBe("authorization-code-test");
    expect(form.get("code_verifier")).toBe("pkce-verifier-test");
    expect(form.get("client_secret")).toBe("google-secret-test");
    expect(fetchMock.mock.calls[1][0]).toBe("https://openidconnect.googleapis.com/v1/userinfo");
    const storedWrites = oauthDb.setting.upsert.mock.calls.map(([input]) => input as { where: { key: string }; update: { value: string } });
    const access = storedWrites.find((write) => write.where.key.endsWith(":accessToken"));
    const refresh = storedWrites.find((write) => write.where.key.endsWith(":refreshToken"));
    expect(access?.update.value).toBe("encrypted:provider-access-token");
    expect(refresh?.update.value).toBe("encrypted:provider-refresh-token");
  });

  it("verifies the returned YouTube channel identity before storing OAuth credentials", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "youtube-access-token", refresh_token: "youtube-refresh-token", expires_in: 3600, scope: "https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload" }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: "UC-authorized-1", snippet: { title: "Owner Test Channel" } }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await exchangeOAuthCode("youtube", "youtube-auth-code", "youtube-pkce-verifier");
    expect(result).toMatchObject({ accountId: "UC-authorized-1", accountName: "Owner Test Channel", grantedScopes: expect.arrayContaining(["https://www.googleapis.com/auth/youtube.readonly", "https://www.googleapis.com/auth/youtube.upload"]) });
    expect(fetchMock.mock.calls[1][0]).toContain("youtube/v3/channels?part=id,snippet,statistics,contentDetails&mine=true");
    const form = new URLSearchParams(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(form.get("code_verifier")).toBe("youtube-pkce-verifier");
    expect(oauthDb.setting.upsert).toHaveBeenCalled();
  });

  it("marks expired Meta consent for reauthorization and rejects discovery with the expired token", async () => {
    const expired = new Date(Date.now() - 60_000).toISOString();
    const values = [
      { key: "integration_oauth:meta:accessToken", value: "encrypted:meta-user-token" },
      { key: "integration_oauth:meta:expiresAt", value: expired },
      { key: "integration_oauth:meta:accountId", value: "meta-user-1" },
    ];
    oauthDb.setting.findMany.mockResolvedValueOnce(values as never);
    const meta = OAUTH_PROVIDERS.find((provider) => provider.id === "meta")!;
    await expect(getOAuthConnectionState(meta)).resolves.toMatchObject({ connected: false, reauthorizeRequired: true, expiresAt: expired });
    oauthDb.setting.findMany.mockResolvedValueOnce(values as never);
    await expect(getMetaOAuthAccessToken()).rejects.toThrow(/expired.*Reconnect Meta/i);
  });

  it("does not overwrite a different account connection", async () => {
    const beforeWrites = oauthDb.$transaction.mock.calls.length;
    oauthDb.setting.findUnique.mockResolvedValueOnce({ value: "already-connected-account" } as never);
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "new-account-access-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ sub: "another-google-subject", name: "Another User" }), { status: 200 })));
    await expect(exchangeOAuthCode("google", "authorization-code-test", "pkce-verifier-test")).rejects.toThrow(/different account is already connected/);
    expect(oauthDb.$transaction).toHaveBeenCalledTimes(beforeWrites);
  });

  it("does not persist credentials when provider profile verification fails", async () => {
    const beforeWrites = oauthDb.$transaction.mock.calls.length;
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ access_token: "provider-access-token", expires_in: 3600 }), { status: 200 }))
      .mockResolvedValueOnce(new Response("{}", { status: 403 })));
    await expect(exchangeOAuthCode("google", "authorization-code-test", "pkce-verifier-test")).rejects.toThrow(/profile verification failed/);
    expect(oauthDb.$transaction).toHaveBeenCalledTimes(beforeWrites);
  });

  it("rejects insecure non-loopback callback origins", () => {
    oauthEnv.current = { ...oauthEnv.current, nodeEnv: "production", siteUrl: "http://alaminn.test" };
    expect(() => oauthCallbackUrl("google")).toThrow(/HTTPS/);
  });

  it("refuses to start if provider application credentials are incomplete", async () => {
    oauthEnv.current = { ...oauthEnv.current, integrationOAuthMetaClientSecret: null as unknown as string };
    await expect(beginOAuth("meta", "admin-user")).rejects.toThrow(/credentials are not configured/);
  });
});
