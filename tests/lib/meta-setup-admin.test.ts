import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  values: new Map<string, string>(),
  runtime: {
    integrationOAuthMetaClientId: null as string | null,
    integrationOAuthMetaClientSecret: null as string | null,
    metaAppSecret: null as string | null,
    metaWebhookVerifyToken: null as string | null,
    siteUrl: "https://alaminn.test",
    nodeEnv: "test",
    isProd: false,
  },
  cryptoHealth: { ok: true, keyMode: "dedicated" as "dedicated" | "auth-secret-fallback", envelopeVersion: "v2" as string | null },
  upsert: vi.fn(async ({ where, create, update }: { where: { key: string }; create: { key: string; value: string }; update: { value: string } }) => {
    mocks.values.set(where.key, mocks.values.has(where.key) ? update.value : create.value);
    return {};
  }),
}));

vi.mock("@/lib/db", () => ({
  db: {
    setting: {
      findMany: vi.fn(async ({ where }: { where: { key: { in: string[] } } }) =>
        where.key.in
          .filter((key) => mocks.values.has(key))
          .map((key) => ({ key, value: mocks.values.get(key)! })),
      ),
      upsert: mocks.upsert,
    },
  },
}));
vi.mock("@/lib/env", () => ({ env: () => mocks.runtime }));
vi.mock("@/lib/ai/free-providers", () => ({
  encryptStoredAiSecret: (value: string) => `v2:encrypted:${value}`,
  decryptStoredAiSecret: (value?: string | null) => value?.startsWith("v2:encrypted:") ? value.slice("v2:encrypted:".length) : "",
}));
vi.mock("@/lib/social/crypto", () => ({
  decryptToken: () => null,
  encryptToken: () => "v2:probe",
  getTokenCryptoHealth: () => mocks.cryptoHealth,
  isEncryptedTokenPayload: (value?: string | null) => Boolean(value?.startsWith("v2:")),
}));
vi.mock("@/lib/social/meta-setup", () => ({ META_GRAPH_VERSION: "v99.0" }));

import { saveMetaSetup } from "@/lib/integrations/meta-setup";

describe("Meta setup secret storage and bootstrap gate", () => {
  beforeEach(() => {
    mocks.values.clear();
    vi.clearAllMocks();
    mocks.runtime.integrationOAuthMetaClientId = null;
    mocks.runtime.integrationOAuthMetaClientSecret = null;
    mocks.runtime.metaAppSecret = null;
    mocks.runtime.metaWebhookVerifyToken = null;
    mocks.cryptoHealth = { ok: true, keyMode: "dedicated", envelopeVersion: "v2" };
  });

  it("refuses dashboard credential entry when only fallback encryption is available", async () => {
    mocks.cryptoHealth = { ok: true, keyMode: "auth-secret-fallback", envelopeVersion: "v2d" };
    await expect(saveMetaSetup({ appSecret: "meta-secret-value" })).rejects.toThrow(/INTEGRATION_ENCRYPTION_KEY/);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("stores App Secret and webhook verify token only as encrypted envelopes", async () => {
    const changed = await saveMetaSetup({
      appId: "1234567890",
      appSecret: "meta-secret-value",
      webhookVerifyToken: "a-long-random-verification-token",
    });
    expect(changed).toEqual(["appId", "appSecret", "webhookVerifyToken"]);
    expect([...mocks.values.values()]).toContain("1234567890");
    expect([...mocks.values.values()]).toContain("v2:encrypted:meta-secret-value");
    expect([...mocks.values.values()]).toContain("v2:encrypted:a-long-random-verification-token");
    expect([...mocks.values.values()]).not.toContain("meta-secret-value");
  });

  it("rejects attempts to override environment-managed app credentials", async () => {
    mocks.runtime.integrationOAuthMetaClientSecret = "managed-outside-dashboard";
    await expect(saveMetaSetup({ appSecret: "replacement-secret-value" })).rejects.toThrow(/server environment/);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
