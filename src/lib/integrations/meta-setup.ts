import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { decryptStoredAiSecret, encryptStoredAiSecret } from "@/lib/ai/free-providers";
import { decryptToken, encryptToken, getTokenCryptoHealth, isEncryptedTokenPayload } from "@/lib/social/crypto";
import { META_GRAPH_VERSION } from "@/lib/social/meta-setup";

const PREFIX = "integration_oauth:meta:setup:";
const CONFIG_KEYS = ["appId", "appSecret", "webhookVerifyToken"] as const;
const META_PLATFORMS = ["facebook", "instagram"] as const;
const CHECKLIST_KEYS = ["appCreated", "productsConfigured", "redirectUriAllowlisted", "pageWebhookConfigured", "instagramWebhookConfigured"] as const;
const APPROVAL_VALUES = ["unknown", "pending", "approved", "rejected", "not_applicable"] as const;
const BUSINESS_VALUES = ["unknown", "pending", "verified", "rejected", "not_required"] as const;

type ChecklistKey = typeof CHECKLIST_KEYS[number];
type MetaCredentialSource = "environment" | "dashboard" | "missing";
interface StoredMetaConfig { appId: string; appSecret: string; webhookVerifyToken: string; map: Map<string, string> }
export interface MetaSetupWrite {
  appId?: string;
  appSecret?: string;
  webhookVerifyToken?: string;
  checklist?: Partial<Record<ChecklistKey, boolean>>;
  approvalStatus?: typeof APPROVAL_VALUES[number];
  businessVerificationStatus?: typeof BUSINESS_VALUES[number];
  sandboxResourceIds?: string[];
  sandboxAttested?: boolean;
}

function key(name: string) { return `${PREFIX}${name}`; }

async function readStoredMetaConfig(): Promise<StoredMetaConfig> {
  const keys = [
    ...CONFIG_KEYS.map(key), key("checklist"), key("approvalStatus"), key("businessVerificationStatus"),
    key("sandboxResourceIds"), key("sandboxAttestedAt"), key("redirectUriValidatedAt"),
    key("webhookChallenge:facebook"), key("webhookChallenge:instagram"), key("dashboardCheck"),
    key("lastDiscovery"), key("lastSelection"),
  ];
  const rows = await db.setting.findMany({ where: { key: { in: keys } } });
  const map = new Map(rows.map((row) => [row.key, row.value]));
  const config = env();
  return {
    appId: config.integrationOAuthMetaClientId || map.get(key("appId")) || "",
    appSecret: config.integrationOAuthMetaClientSecret || config.metaAppSecret || decryptStoredAiSecret(map.get(key("appSecret"))),
    webhookVerifyToken: config.metaWebhookVerifyToken || decryptStoredAiSecret(map.get(key("webhookVerifyToken"))),
    map,
  };
}

/** Internal OAuth credentials. Secrets are resolved server-side only. */
export async function getMetaAppCredentials() {
  const stored = await readStoredMetaConfig();
  return {
    clientId: stored.appId,
    clientSecret: stored.appSecret,
    configured: Boolean(stored.appId && stored.appSecret) && !(env().integrationOAuthMetaClientSecret && env().metaAppSecret && env().integrationOAuthMetaClientSecret !== env().metaAppSecret),
    clientIdSource: env().integrationOAuthMetaClientId ? "environment" as const : stored.map.has(key("appId")) ? "dashboard" as const : "missing" as const,
    clientSecretSource: env().integrationOAuthMetaClientSecret || env().metaAppSecret ? "environment" as const : stored.map.has(key("appSecret")) ? "dashboard" as const : "missing" as const,
  };
}

export async function getMetaWebhookSecrets() {
  const stored = await readStoredMetaConfig();
  return {
    appSecret: env().metaAppSecret || env().integrationOAuthMetaClientSecret || stored.appSecret || "",
    verifyToken: stored.webhookVerifyToken || "",
    appSecretSource: env().metaAppSecret || env().integrationOAuthMetaClientSecret ? "environment" as const : stored.map.has(key("appSecret")) ? "dashboard" as const : "missing" as const,
    verifyTokenSource: env().metaWebhookVerifyToken ? "environment" as const : stored.map.has(key("webhookVerifyToken")) ? "dashboard" as const : "missing" as const,
  };
}

async function putSetting(name: string, value: string) {
  const settingKey = key(name);
  await db.setting.upsert({ where: { key: settingKey }, update: { value }, create: { key: settingKey, value } });
}

function parseObject(raw: string | undefined): Record<string, unknown> {
  if (!raw || raw.length > 8_000) return {};
  try { const parsed: unknown = JSON.parse(raw); return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}; }
  catch { return {}; }
}

export async function saveMetaSetup(input: MetaSetupWrite) {
  const config = await readStoredMetaConfig();
  const runtime = env();
  const writes: Promise<unknown>[] = [];
  const changed: string[] = [];
  if (input.appId !== undefined && input.appId.trim()) {
    const value = input.appId.trim();
    if (!/^\d{5,24}$/.test(value)) throw new Error("Meta App ID must be the numeric ID shown in Meta App Dashboard.");
    if (runtime.integrationOAuthMetaClientId && runtime.integrationOAuthMetaClientId !== value) throw new Error("Meta App ID is managed by the server environment. Update it in the approved secret manager.");
    writes.push(putSetting("appId", value)); changed.push("appId");
  }
  if (input.appSecret?.trim()) {
    const cryptoHealth = getTokenCryptoHealth();
    if (!cryptoHealth.ok || cryptoHealth.keyMode !== "dedicated") throw new Error("Dashboard secret entry is disabled until the owner configures a working INTEGRATION_ENCRYPTION_KEY (at least 32 random bytes, distinct from AUTH_SECRET and JWT_SECRET) through the server secret manager. Do not enter credentials while fallback encryption is active.");
    const value = input.appSecret.trim();
    if (value.length < 12 || value.length > 512) throw new Error("Meta App Secret length is invalid.");
    if (runtime.integrationOAuthMetaClientSecret || runtime.metaAppSecret) throw new Error("Meta App Secret is managed by the server environment. Update it in the approved secret manager.");
    writes.push(putSetting("appSecret", encryptStoredAiSecret(value))); changed.push("appSecret");
  }
  if (input.webhookVerifyToken?.trim()) {
    const cryptoHealth = getTokenCryptoHealth();
    if (!cryptoHealth.ok || cryptoHealth.keyMode !== "dedicated") throw new Error("Dashboard secret entry is disabled until the owner configures a working INTEGRATION_ENCRYPTION_KEY (at least 32 random bytes, distinct from AUTH_SECRET and JWT_SECRET) through the server secret manager. Do not enter credentials while fallback encryption is active.");
    const value = input.webhookVerifyToken.trim();
    if (value.length < 16 || value.length > 256 || !/^[\x21-\x7e]+$/.test(value)) throw new Error("Use a 16–256 character printable-ASCII Meta webhook verification token.");
    if (runtime.metaWebhookVerifyToken) throw new Error("Meta webhook verify token is managed by the server environment. Update it in the approved secret manager.");
    writes.push(putSetting("webhookVerifyToken", encryptStoredAiSecret(value))); changed.push("webhookVerifyToken");
  }
  if (input.checklist) {
    const current = parseObject(config.map.get(key("checklist")));
    const next: Record<string, { checked: boolean; updatedAt: string | null }> = {};
    for (const item of CHECKLIST_KEYS) {
      const value = current[item];
      const objectValue = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
      next[item] = {
        checked: typeof value === "boolean" ? value : objectValue?.checked === true,
        updatedAt: typeof objectValue?.updatedAt === "string" ? objectValue.updatedAt : null,
      };
    }
    for (const [item, value] of Object.entries(input.checklist)) if ((CHECKLIST_KEYS as readonly string[]).includes(item) && typeof value === "boolean") next[item] = { checked: value, updatedAt: new Date().toISOString() };
    writes.push(putSetting("checklist", JSON.stringify(next))); changed.push("dashboardChecklist");
  }
  if (input.approvalStatus && (APPROVAL_VALUES as readonly string[]).includes(input.approvalStatus)) {
    writes.push(putSetting("approvalStatus", input.approvalStatus)); changed.push("metaApprovalStatus");
  }
  if (input.businessVerificationStatus && (BUSINESS_VALUES as readonly string[]).includes(input.businessVerificationStatus)) {
    writes.push(putSetting("businessVerificationStatus", input.businessVerificationStatus)); changed.push("businessVerificationStatus");
  }
  if (input.sandboxResourceIds !== undefined) {
    const ids = [...new Set(input.sandboxResourceIds)].slice(0, 20);
    if (ids.some((id) => typeof id !== "string" || id.length > 80)) throw new Error("Invalid sandbox resource selection.");
    if (ids.length && input.sandboxAttested !== true) throw new Error("Confirm these are isolated test resources with no real public/customer audience before designating them.");
    if (ids.length) {
      const accounts = await db.socialAccount.findMany({ where: { id: { in: ids }, platform: { in: [...META_PLATFORMS] }, status: "connected" }, select: { id: true } });
      if (accounts.length !== ids.length) throw new Error("Every designated sandbox resource must be a connected Facebook Page or Instagram account.");
    }
    writes.push(putSetting("sandboxResourceIds", JSON.stringify(ids)));
    writes.push(putSetting("sandboxAttestedAt", ids.length ? new Date().toISOString() : ""));
    changed.push("sandboxResourceIds", "sandboxAttested");
  }
  await Promise.all(writes);
  return changed;
}

export async function recordMetaOAuthCallbackVerified() {
  await putSetting("redirectUriValidatedAt", new Date().toISOString());
}

export async function recordMetaWebhookChallenge(platform: string) {
  if (platform !== "facebook" && platform !== "instagram") return;
  await putSetting(`webhookChallenge:${platform}`, new Date().toISOString());
}

export async function recordMetaDiscoveryEvidence(count: number, scopes: string[]) {
  await putSetting("lastDiscovery", JSON.stringify({ at: new Date().toISOString(), count, grantedScopes: scopes.slice(0, 40) }));
}

export async function recordMetaSelectionEvidence(connected: number, failed: number) {
  await putSetting("lastSelection", JSON.stringify({ at: new Date().toISOString(), connected, failed }));
}

async function boundedJson(response: Response): Promise<Record<string, unknown> | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = ""; let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64_000) { await reader.cancel(); return null; }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

function errorCode(result: Record<string, unknown> | null) {
  const e = result?.error as { code?: number; error_subcode?: number } | undefined;
  return typeof e?.code === "number" ? `Meta error ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""}` : "Meta returned an invalid or unsuccessful response";
}

/** Read-only Meta App Subscriptions check. It never registers or mutates provider configuration. */
export async function verifyMetaDashboardSubscriptions() {
  if (env().integrationOAuthMetaClientSecret && env().metaAppSecret && env().integrationOAuthMetaClientSecret !== env().metaAppSecret) {
    throw new Error("INTEGRATION_OAUTH_META_CLIENT_SECRET and META_APP_SECRET differ. Align them to the same Meta app in the approved server secret manager before verification.");
  }
  const config = await getMetaAppCredentials();
  if (!config.configured) throw new Error("Configure the Meta App ID and App Secret before checking Meta Dashboard subscriptions.");
  const appToken = `${config.clientId}|${config.clientSecret}`;
  const response = await fetch(`https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(config.clientId)}/subscriptions`, {
    headers: { Accept: "application/json", Authorization: `Bearer ${appToken}` },
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  const json = await boundedJson(response);
  const at = new Date().toISOString();
  if (!response.ok || response.status >= 300 || !json || !Array.isArray(json.data)) {
    const error = `${errorCode(json)} (HTTP ${response.status}).`;
    await putSetting("dashboardCheck", JSON.stringify({ at, ok: false, error }));
    return { ok: false as const, at, error, page: { active: false, callbackMatches: false, fields: [] as string[] }, instagram: { status: "manual_dashboard_only" as const, fields: [] as string[] } };
  }
  const expectedPageCallback = new URL("/api/v1/social/webhooks/facebook", env().siteUrl).toString();
  const pageSubscription = (json.data as Array<Record<string, unknown>>).find((item) => item.object === "page");
  const fieldsRaw = pageSubscription?.fields;
  const fields = Array.isArray(fieldsRaw) ? fieldsRaw.map((field) => typeof field === "string" ? field : field && typeof field === "object" && "name" in field ? String((field as { name: unknown }).name) : "").filter(Boolean).slice(0, 50) : [];
  const page = {
    active: pageSubscription?.active === true,
    callbackMatches: pageSubscription?.callback_url === expectedPageCallback,
    fields,
  };
  const ok = page.active && page.callbackMatches && fields.includes("feed");
  const result = {
    at, ok,
    error: ok ? null : "Page Webhooks configuration must be active, use the exact Facebook callback URL, and include feed.",
    page,
    instagram: { status: "manual_dashboard_only" as const, fields: [] as string[] },
  };
  await putSetting("dashboardCheck", JSON.stringify(result));
  return result;
}

export async function getMetaSetupSnapshot() {
  const stored = await readStoredMetaConfig();
  const cryptoHealth = getTokenCryptoHealth();
  let accounts: Array<{ id: string; platform: string; externalId: string; displayName: string; status: string; hasEncryptedToken: boolean; tokenExpiresAt: string | null; capabilities: string[]; webhookVerified: boolean; lastHealthAt: string | null }> = [];
  let databaseConnected = false;
  try {
    const rows = await db.socialAccount.findMany({ where: { platform: { in: [...META_PLATFORMS] } }, orderBy: { displayName: "asc" }, select: { id: true, platform: true, externalId: true, displayName: true, status: true, tokenEncrypted: true, tokenExpiresAt: true, capabilities: true, webhookVerified: true, lastHealthAt: true } });
    databaseConnected = true;
    accounts = rows.map((row) => {
      let capabilities: string[] = [];
      try { const parsed: unknown = JSON.parse(row.capabilities || "[]"); if (Array.isArray(parsed)) capabilities = parsed.filter((item): item is string => typeof item === "string"); } catch { /* fail closed */ }
      return {
        id: row.id, platform: row.platform, externalId: row.externalId, displayName: row.displayName, status: row.status,
        hasEncryptedToken: Boolean(row.tokenEncrypted && isEncryptedTokenPayload(row.tokenEncrypted) && decryptToken(row.tokenEncrypted)),
        tokenExpiresAt: row.tokenExpiresAt?.toISOString() ?? null, capabilities, webhookVerified: row.webhookVerified,
        lastHealthAt: row.lastHealthAt?.toISOString() ?? null,
      };
    });
  } catch { databaseConnected = false; }
  const checklist = parseObject(stored.map.get(key("checklist")));
  const dashboardCheck = parseObject(stored.map.get(key("dashboardCheck")));
  const sandboxAttestedAt = stored.map.get(key("sandboxAttestedAt")) || null;
  let testResourceIds: string[] = [];
  try {
    const parsed: unknown = JSON.parse(stored.map.get(key("sandboxResourceIds")) || "[]");
    if (Array.isArray(parsed)) testResourceIds = parsed.filter((item): item is string => typeof item === "string").slice(0, 20);
  } catch { testResourceIds = []; }
  const cryptoRows = accounts.filter((account) => account.status !== "disconnected");
  const encryptedCount = cryptoRows.filter((account) => account.hasEncryptedToken).length;
  const testIds = (() => { try { const value: unknown = JSON.parse(stored.map.get(key("sandboxResourceIds")) || "[]"); return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string").slice(0, 20) : []; } catch { return []; } })();
  const evidenceSince = sandboxAttestedAt && Number.isFinite(Date.parse(sandboxAttestedAt)) ? new Date(sandboxAttestedAt) : null;
  const [sandboxEvents, sandboxPublishes] = await Promise.all([
    testIds.length && evidenceSince ? db.socialWebhookEvent.findMany({ where: { accountId: { in: testIds }, provider: { in: [...META_PLATFORMS] }, createdAt: { gte: evidenceSince } }, orderBy: { createdAt: "desc" }, take: 100, select: { status: true, createdAt: true, processedAt: true } }) : Promise.resolve([]),
    testIds.length && evidenceSince ? db.socialContentTarget.findMany({ where: { accountId: { in: testIds }, status: "published", providerPostId: { not: null }, publishedAt: { gte: evidenceSince } }, orderBy: { publishedAt: "desc" }, take: 20, select: { status: true, publishedAt: true, providerPostId: true } }) : Promise.resolve([]),
  ]);
  return {
    application: {
      appId: stored.appId || null,
      appIdConfigured: Boolean(stored.appId),
      appIdSource: env().integrationOAuthMetaClientId ? "environment" : stored.map.has(key("appId")) ? "dashboard" : "missing",
      appSecretConfigured: Boolean(stored.appSecret),
      appSecretSource: env().integrationOAuthMetaClientSecret || env().metaAppSecret ? "environment" : stored.map.has(key("appSecret")) ? "dashboard" : "missing",
      webhookVerifyTokenConfigured: Boolean(stored.webhookVerifyToken),
      webhookVerifyTokenSource: env().metaWebhookVerifyToken ? "environment" : stored.map.has(key("webhookVerifyToken")) ? "dashboard" : "missing",
      callbackUrl: new URL("/api/v1/admin/integrations/oauth/meta/callback", env().siteUrl).toString(),
      webhookCallbackUrls: {
        facebook: new URL("/api/v1/social/webhooks/facebook", env().siteUrl).toString(),
        instagram: new URL("/api/v1/social/webhooks/instagram", env().siteUrl).toString(),
      },
      environmentSecretMismatch: Boolean(env().integrationOAuthMetaClientSecret && env().metaAppSecret && env().integrationOAuthMetaClientSecret !== env().metaAppSecret),
    },
    verification: {
      redirectUriValidatedAt: stored.map.get(key("redirectUriValidatedAt")) || null,
      webhookChallengeVerifiedAt: {
        facebook: stored.map.get(key("webhookChallenge:facebook")) || null,
        instagram: stored.map.get(key("webhookChallenge:instagram")) || null,
      },
      dashboardSubscriptions: Object.keys(dashboardCheck).length ? dashboardCheck : null,
      lastDiscovery: parseObject(stored.map.get(key("lastDiscovery"))),
      lastSelection: parseObject(stored.map.get(key("lastSelection"))),
      checklist: Object.fromEntries(CHECKLIST_KEYS.map((item) => {
        const value = checklist[item];
        return [item, typeof value === "boolean" ? value : Boolean(value && typeof value === "object" && !Array.isArray(value) && (value as Record<string, unknown>).checked === true)];
      })),
      checklistTimestamps: Object.fromEntries(CHECKLIST_KEYS.map((item) => {
        const value = checklist[item];
        const updatedAt = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>).updatedAt : null;
        return [item, typeof updatedAt === "string" ? updatedAt : null];
      })),
      metaApprovalStatus: APPROVAL_VALUES.includes(stored.map.get(key("approvalStatus")) as typeof APPROVAL_VALUES[number]) ? stored.map.get(key("approvalStatus")) : "unknown",
      businessVerificationStatus: BUSINESS_VALUES.includes(stored.map.get(key("businessVerificationStatus")) as typeof BUSINESS_VALUES[number]) ? stored.map.get(key("businessVerificationStatus")) : "unknown",
      sandboxAttestedAt: stored.map.get(key("sandboxAttestedAt")) || null,
      testResourceIds,
    },
    resources: accounts,
    evidence: {
      sandboxResourceCount: testIds.length,
      webhookDeliveryVerified: sandboxEvents.some((event) => event.processedAt !== null || ["processed", "ignored", "duplicate"].includes(event.status)),
      acceptedSignedWebhookCount: sandboxEvents.length,
      webhookProcessedCount: sandboxEvents.filter((event) => event.processedAt !== null || ["processed", "ignored", "duplicate"].includes(event.status)).length,
      webhookDuplicateCount: sandboxEvents.filter((event) => event.status === "duplicate").length,
      webhookFailureCount: sandboxEvents.filter((event) => event.status === "failed").length,
      latestWebhookAt: sandboxEvents[0]?.createdAt?.toISOString() ?? null,
      publishingVerified: sandboxPublishes.length > 0,
      publishedObjectCount: sandboxPublishes.length,
      latestPublishedAt: sandboxPublishes[0]?.publishedAt?.toISOString() ?? null,
    },
    tokenStorage: {
      databaseConnected,
      encryptionHealthy: cryptoHealth.ok,
      encryptionKeyMode: cryptoHealth.keyMode,
      encryptionEnvelope: cryptoHealth.envelopeVersion,
      metaResourcesWithTokens: cryptoRows.length,
      encryptedTokens: encryptedCount,
      unreadableOrUnencryptedTokens: cryptoRows.length - encryptedCount,
    },
  };
}

export async function getMetaVerificationReport(oauthConnection: Record<string, unknown>) {
  const snapshot = await getMetaSetupSnapshot();
  const sandboxIds = snapshot.verification.testResourceIds;
  const evidenceSince = snapshot.verification.sandboxAttestedAt && Number.isFinite(Date.parse(snapshot.verification.sandboxAttestedAt)) ? new Date(snapshot.verification.sandboxAttestedAt) : null;
  const [webhookEvents, publishTargets] = await Promise.all([
    sandboxIds.length && evidenceSince ? db.socialWebhookEvent.findMany({ where: { accountId: { in: sandboxIds }, provider: { in: [...META_PLATFORMS] }, createdAt: { gte: evidenceSince } }, orderBy: { createdAt: "desc" }, take: 100, select: { provider: true, status: true, attempts: true, createdAt: true, processedAt: true } }) : Promise.resolve([]),
    sandboxIds.length && evidenceSince ? db.socialContentTarget.findMany({ where: { accountId: { in: sandboxIds }, status: "published", providerPostId: { not: null }, publishedAt: { gte: evidenceSince } }, orderBy: { publishedAt: "desc" }, take: 50, select: { status: true, providerPostId: true, publishedAt: true, account: { select: { platform: true, displayName: true, externalId: true } } } }) : Promise.resolve([]),
  ]);
  const delivered = webhookEvents.filter((event) => event.processedAt !== null || ["processed", "ignored", "duplicate"].includes(event.status));
  const now = new Date().toISOString();
  return {
    reportType: "ALAMINN Meta Sandbox Verification",
    generatedAt: now,
    environment: env().nodeEnv,
    disclaimer: "Sanitized status evidence only. Mock tests are not provider evidence. No provider request is inferred from an unverified checklist item.",
    setup: snapshot,
    oauth: {
      connected: oauthConnection.connected === true,
      reauthorizeRequired: oauthConnection.reauthorizeRequired === true,
      accountName: typeof oauthConnection.accountName === "string" ? oauthConnection.accountName : null,
      accountId: typeof oauthConnection.accountId === "string" ? oauthConnection.accountId : null,
      expiresAt: typeof oauthConnection.expiresAt === "string" ? oauthConnection.expiresAt : null,
      grantedScopes: Array.isArray(oauthConnection.grantedScopes) ? oauthConnection.grantedScopes : [],
    },
    webhookEvidence: {
      deliveryVerified: delivered.length > 0,
      acceptedSignedEventCount: webhookEvents.length,
      processedOrIgnoredCount: delivered.length,
      duplicateCount: webhookEvents.filter((event) => event.status === "duplicate").length,
      failedCount: webhookEvents.filter((event) => event.status === "failed").length,
      latestReceivedAt: webhookEvents[0]?.createdAt?.toISOString() ?? null,
      latestProcessedAt: webhookEvents.find((event) => event.processedAt)?.processedAt?.toISOString() ?? null,
    },
    publishingEvidence: {
      verified: publishTargets.length > 0,
      sandboxResourcesDesignated: sandboxIds.length > 0 && Boolean(snapshot.verification.sandboxAttestedAt),
      publishedPostCount: publishTargets.length,
      posts: publishTargets.map((target) => ({ platform: target.account.platform, account: target.account.displayName, accountId: target.account.externalId, providerObjectId: target.providerPostId, publishedAt: target.publishedAt?.toISOString() ?? null })),
    },
  };
}

/** Test helper explicitly exported for isolated unit tests; no provider call. */
export function getMetaSetupKeyPrefixForTests() { return PREFIX; }

export function generateWebhookVerifyToken() { return randomBytes(32).toString("base64url"); }
