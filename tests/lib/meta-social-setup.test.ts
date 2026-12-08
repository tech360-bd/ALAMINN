import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { integrationOAuthMetaClientId: "meta-app-id" },
  setting: { upsert: vi.fn(async () => ({})), findUnique: vi.fn(async () => null) },
  socialAccount: {
    findUnique: vi.fn(async (_args?: { where?: { id?: string; platform_externalId?: { platform: string; externalId: string } } }) => null),
    findMany: vi.fn(async () => []),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "social-row-1", ...data, webhookVerified: false, lastHealthAt: null, healthError: null })),
    update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => ({ id: where.id, platform: "facebook", externalId: "page-1", capabilities: JSON.stringify(["publish"]), ...data, webhookVerified: false, lastHealthAt: null, healthError: null })),
  },
}));

vi.mock("@/lib/db", () => ({ db: { setting: mocks.setting, socialAccount: mocks.socialAccount } }));
vi.mock("@/lib/env", () => ({ env: () => mocks.env }));
vi.mock("@/lib/social/crypto", () => ({ encryptToken: (token: string) => `cipher:${token}`, decryptToken: (token?: string | null) => token?.startsWith("cipher:") ? token.slice(7) : null }));

import { connectSelectedMetaResources, discoverMetaResources } from "@/lib/social/meta-setup";

const grantedPermissions = [
  "pages_show_list", "pages_read_engagement", "pages_manage_posts", "pages_manage_metadata",
  "instagram_basic", "instagram_content_publish", "instagram_manage_comments",
].map((permission) => ({ permission, status: "granted" }));

function json(data: unknown, status = 200) { return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }); }

describe("Meta social account discovery and binding", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.socialAccount.findUnique.mockResolvedValue(null);
    mocks.socialAccount.create.mockImplementation(async ({ data }) => ({ id: "social-row-1", ...data, webhookVerified: false, lastHealthAt: null, healthError: null }));
    mocks.socialAccount.update.mockImplementation(async ({ data }) => ({ id: "social-row-1", platform: "facebook", externalId: "12345", capabilities: JSON.stringify(["publish"]), ...data, webhookVerified: false, lastHealthAt: null, healthError: null }));
  });

  it("discovers only granted Pages and linked Instagram Professional accounts without persisting tokens before selection", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ data: grantedPermissions }))
      .mockResolvedValueOnce(json({ data: [{ id: "12345", name: "Page One", access_token: "page-secret", tasks: ["CREATE_CONTENT", "MODERATE"], instagram_business_account: { id: "9988", username: "pageone" } }] }));
    vi.stubGlobal("fetch", fetchMock);

    const resources = await discoverMetaResources("user-access-token");

    expect(resources.map(({ platform, externalId }) => `${platform}:${externalId}`)).toEqual(["facebook:12345", "instagram:9988"]);
    expect(resources[0]).toMatchObject({ capabilities: ["publish", "webhooks"], permissions: expect.arrayContaining(["pages_manage_posts"]), status: "available" });
    expect(resources[1]).toMatchObject({ capabilities: ["publish", "comments", "webhooks"], username: "pageone" });
    expect(fetchMock.mock.calls[0][0]).toContain("/me/permissions");
    expect((fetchMock.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: "Bearer user-access-token" });
    expect(mocks.socialAccount.create).not.toHaveBeenCalled();
    expect(mocks.setting.upsert).not.toHaveBeenCalled();
  });

  it("persists only explicitly selected multiple resources with encrypted Page tokens and verified subscriptions", async () => {
    let createdCount = 0;
    mocks.socialAccount.create.mockImplementation(async ({ data }) => ({ id: `social-row-${++createdCount}`, ...data, webhookVerified: false, lastHealthAt: null, healthError: null } as never));
    mocks.socialAccount.findUnique.mockImplementation(async (args) => {
      const where = args?.where;
      if (!where?.id) return null;
      if (where.platform_externalId) return null;
      return { id: where.id, platform: "facebook", externalId: String(where.id), tokenEncrypted: "cipher:page-secret", capabilities: JSON.stringify(["publish", "webhooks"]), webhookVerified: false, lastHealthAt: null, healthError: null } as never;
    });
    mocks.socialAccount.update.mockImplementation(async ({ where, data }) => ({ id: where.id, platform: "facebook", externalId: String(where.id), capabilities: JSON.stringify(["publish", "webhooks"]), ...data, webhookVerified: true, lastHealthAt: new Date(), healthError: null } as never));
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ data: grantedPermissions }))
      .mockResolvedValueOnce(json({ data: [
        { id: "12345", name: "Page One", access_token: "page-secret-1", tasks: ["CREATE_CONTENT", "MODERATE"] },
        { id: "67890", name: "Page Two", access_token: "page-secret-2", tasks: ["CREATE_CONTENT", "MODERATE"] },
      ] }))
      .mockResolvedValueOnce(json({ data: [] }))
      .mockResolvedValueOnce(json({ success: "true" }))
      .mockResolvedValueOnce(json({ data: [{ id: "meta-app-id", subscribed_fields: ["feed"] }] }));
    vi.stubGlobal("fetch", fetchMock);

    const connected = await connectSelectedMetaResources("user-access-token", new Date(Date.now() + 3600_000), [
      { platform: "facebook", externalId: "12345" },
      { platform: "facebook", externalId: "67890" },
    ]);

    expect(mocks.socialAccount.create).toHaveBeenCalledTimes(2);
    expect(mocks.socialAccount.create.mock.calls[0][0].data).toMatchObject({ tokenEncrypted: "cipher:page-secret-1", automationEnabled: false, responseMode: "approval", status: "pending" });
    expect(mocks.socialAccount.create.mock.calls[1][0].data.tokenEncrypted).toBe("cipher:page-secret-2");
    expect(mocks.socialAccount.create.mock.calls[0][0].data.tokenEncrypted).not.toBe("page-secret-1");
    expect(connected).toHaveLength(2);
    expect(connected[0]).toMatchObject({ id: "social-row-1", webhookVerified: true, capabilities: ["publish", "webhooks"] });
    expect(connected[1]).toMatchObject({ id: "social-row-2", webhookVerified: true, capabilities: ["publish", "webhooks"] });
    expect(mocks.setting.upsert).toHaveBeenCalledTimes(2);
    expect(mocks.socialAccount.update).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(String(fetchMock.mock.calls[2][0])).toContain("/12345/subscribed_apps");
    expect(String(fetchMock.mock.calls[3][0])).toContain("subscribed_fields=feed");
    expect((fetchMock.mock.calls[3][1] as RequestInit).method).toBe("POST");
  });

  it("preserves connected credentials unless the connected resource is explicitly selected for renewal", async () => {
    const existing = {
      id: "connected-row", platform: "facebook", externalId: "12345", displayName: "Existing Page",
      username: null, status: "connected", tokenEncrypted: "cipher:old-page-token", tokenExpiresAt: null,
      capabilities: JSON.stringify(["publish", "webhooks"]), automationEnabled: true, responseMode: "approval",
      webhookVerified: false, lastHealthAt: null, healthError: null,
    };
    mocks.socialAccount.findUnique.mockImplementation(async () => existing as never);
    mocks.socialAccount.update.mockImplementation(async ({ where, data }) => ({ ...existing, id: where.id, ...data } as never));
    const pageResponse = { data: [{ id: "12345", name: "Existing Page", access_token: "fresh-page-token", tasks: ["CREATE_CONTENT", "MODERATE"] }] };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ data: grantedPermissions }))
      .mockResolvedValueOnce(json(pageResponse))
      .mockResolvedValueOnce(json({ data: grantedPermissions }))
      .mockResolvedValueOnce(json(pageResponse))
      .mockResolvedValueOnce(json({ data: [{ id: "meta-app-id", subscribed_fields: ["feed"] }] }));
    vi.stubGlobal("fetch", fetchMock);

    await connectSelectedMetaResources("user-access-token", null, [{ platform: "facebook", externalId: "12345" }]);
    expect(mocks.socialAccount.update).not.toHaveBeenCalled();
    expect(mocks.socialAccount.create).not.toHaveBeenCalled();

    await connectSelectedMetaResources("user-access-token", null, [{ platform: "facebook", externalId: "12345", replaceConnected: true }]);
    expect(mocks.socialAccount.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "connected-row" }, data: expect.objectContaining({ tokenEncrypted: "cipher:fresh-page-token" }) }));
    expect(mocks.socialAccount.update.mock.calls[0][0].data).not.toHaveProperty("automationEnabled");
  });

  it("keeps Page discovery available under partial consent but grants no unapproved publish/Instagram capability", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(json({ data: [{ permission: "pages_show_list", status: "granted" }, { permission: "pages_manage_posts", status: "declined" }] }))
      .mockResolvedValueOnce(json({ data: [{ id: "12345", name: "Limited Page", access_token: "page-secret", tasks: ["CREATE_CONTENT"], instagram_business_account: { id: "9988", username: "privatehandle" } }] })));
    const resources = await discoverMetaResources("limited-token");
    expect(resources).toHaveLength(1);
    expect(resources[0]).toMatchObject({ platform: "facebook", capabilities: [], permissions: ["pages_show_list"] });
    expect(mocks.socialAccount.create).not.toHaveBeenCalled();
  });

  it("rejects missing Page-list permission and never creates an account", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(json({ data: [{ permission: "public_profile", status: "granted" }] })));
    await expect(discoverMetaResources("limited-token")).rejects.toThrow(/pages_show_list/);
    expect(mocks.socialAccount.create).not.toHaveBeenCalled();
  });
});
