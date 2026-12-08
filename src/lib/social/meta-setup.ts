import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { encryptToken, decryptToken } from "@/lib/social/crypto";

/** Pin discovery/subscription calls to the same current Graph version as Meta publishing adapters. */
export const META_GRAPH_VERSION = "v26.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";
const API_ROOT = `${GRAPH_ORIGIN}/${META_GRAPH_VERSION}`;
const FETCH_TIMEOUT_MS = 12_000;
const RESPONSE_LIMIT_BYTES = 128_000;
const MAX_PAGE_BATCHES = 20;
const PERMISSIONS_KEY_PREFIX = "social:meta:account-permissions:";

interface MetaApiError { code?: number; error_subcode?: number; type?: string }
interface MetaResult<T> { ok: boolean; status: number; data: T | null; code?: number; subcode?: number }
interface MetaPage {
  id: string;
  name: string;
  access_token?: string;
  tasks?: string[];
  instagram_business_account?: { id: string; username?: string } | null;
}
interface MetaPageResponse { data?: MetaPage[]; paging?: { cursors?: { after?: string }; next?: string } }

export interface DiscoveredMetaResource {
  socialAccountId: string;
  platform: "facebook" | "instagram";
  externalId: string;
  displayName: string;
  username: string | null;
  status: string;
  capabilities: string[];
  permissions: string[];
  tasks: string[];
  webhookVerified: boolean;
  lastHealthAt: string | null;
  healthError: string | null;
}

async function readBoundedJson(response: Response): Promise<Record<string, unknown> | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = "";
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > RESPONSE_LIMIT_BYTES) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const value: unknown = JSON.parse(text);
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function graphRequest<T>(path: string, token: string, init: RequestInit = {}): Promise<MetaResult<T>> {
  const response = await fetch(`${API_ROOT}/${path.replace(/^\/+/, "")}`, {
    ...init,
    headers: { Accept: "application/json", Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    redirect: "manual",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const json = await readBoundedJson(response);
  const error = json?.error as MetaApiError | undefined;
  return {
    ok: response.ok && response.status < 300 && Boolean(json),
    status: response.status,
    data: json as T | null,
    code: typeof error?.code === "number" ? error.code : undefined,
    subcode: typeof error?.error_subcode === "number" ? error.error_subcode : undefined,
  };
}

function safeError(result: MetaResult<unknown>, operation: string): string {
  if (result.code) return `${operation} failed (Meta error ${result.code}${result.subcode ? `/${result.subcode}` : ""}, HTTP ${result.status}).`;
  return `${operation} failed (HTTP ${result.status}).`;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === "string" && item.length <= 100))];
}

function resourcePermissionCapabilities(platform: "facebook" | "instagram", scopes: string[], tasks: string[]) {
  const caps: string[] = [];
  const taskSet = new Set(tasks);
  const scopeSet = new Set(scopes);
  if (platform === "facebook" && scopeSet.has("pages_manage_posts") && (taskSet.has("CREATE_CONTENT") || taskSet.has("PROFILE_PLUS_CREATE_CONTENT"))) caps.push("publish");
  const canCreateContent = taskSet.has("CREATE_CONTENT") || taskSet.has("PROFILE_PLUS_CREATE_CONTENT");
  const canModerate = taskSet.has("MODERATE") || taskSet.has("PROFILE_PLUS_MODERATE");
  if (platform === "facebook" && scopeSet.has("pages_manage_metadata") && canModerate) caps.push("webhooks");
  if (platform === "instagram" && scopeSet.has("instagram_basic") && scopeSet.has("instagram_content_publish") && scopeSet.has("pages_read_engagement") && canCreateContent) caps.push("publish");
  if (platform === "instagram" && scopeSet.has("instagram_manage_comments")) caps.push("comments");
  if (platform === "instagram" && scopeSet.has("instagram_manage_comments") && scopeSet.has("instagram_basic") && scopeSet.has("pages_manage_metadata") && scopeSet.has("pages_read_engagement") && scopeSet.has("pages_show_list") && canModerate) caps.push("webhooks");
  return caps;
}

async function fetchAllAuthorizedPages(userToken: string): Promise<MetaPage[]> {
  const pages: MetaPage[] = [];
  let after: string | null = null;
  for (let batch = 0; batch < MAX_PAGE_BATCHES; batch += 1) {
    const query = new URLSearchParams({ fields: "id,name,access_token,tasks,instagram_business_account{id,username}", limit: "100" });
    if (after) query.set("after", after);
    const result = await graphRequest<MetaPageResponse>(`me/accounts?${query.toString()}`, userToken);
    if (!result.ok || !result.data) throw new Error(safeError(result, "Facebook Page discovery"));
    for (const page of result.data.data ?? []) {
      if (typeof page.id === "string" && page.id && typeof page.name === "string" && page.access_token) pages.push(page);
    }
    after = typeof result.data.paging?.cursors?.after === "string" ? result.data.paging.cursors.after : null;
    if (!result.data.paging?.next || !after) break;
  }
  const unique = new Map(pages.map((page) => [page.id, page]));
  return [...unique.values()];
}

async function persistPermissionSnapshot(accountId: string, permissions: string[], tasks: string[]) {
  const key = `${PERMISSIONS_KEY_PREFIX}${accountId}`;
  const value = JSON.stringify({ permissions, tasks, capturedAt: new Date().toISOString() });
  await db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}

async function storeDiscoveredAccount(input: {
  platform: "facebook" | "instagram";
  externalId: string;
  displayName: string;
  username?: string | null;
  token: string;
  tokenExpiresAt: Date | null;
  permissions: string[];
  tasks: string[];
  replaceConnected?: boolean;
}): Promise<DiscoveredMetaResource> {
  const existing = await db.socialAccount.findUnique({ where: { platform_externalId: { platform: input.platform, externalId: input.externalId } } });
  // Never silently replace a live connection's credential or account metadata.
  if (existing?.status === "connected" && existing.tokenEncrypted && !input.replaceConnected) {
    const snapshots = await db.setting.findUnique({ where: { key: `${PERMISSIONS_KEY_PREFIX}${existing.id}` }, select: { value: true } });
    let previousPermissions: string[] = [];
    let previousTasks: string[] = [];
    try {
      const snapshot = JSON.parse(snapshots?.value || "{}") as { permissions?: unknown; tasks?: unknown };
      previousPermissions = asStringArray(snapshot.permissions);
      previousTasks = asStringArray(snapshot.tasks);
    } catch { /* preserve connection; show an empty permission snapshot if malformed */ }
    let existingCapabilities: string[] = [];
    try { existingCapabilities = asStringArray(JSON.parse(existing.capabilities || "[]")); } catch { /* preserve connection and fail closed for capability display */ }
    return {
      socialAccountId: existing.id, platform: input.platform, externalId: existing.externalId,
      displayName: existing.displayName, username: existing.username, status: existing.status,
      capabilities: existingCapabilities, permissions: previousPermissions,
      tasks: previousTasks, webhookVerified: existing.webhookVerified,
      lastHealthAt: existing.lastHealthAt?.toISOString() ?? null, healthError: existing.healthError,
    };
  }

  const capabilities = resourcePermissionCapabilities(input.platform, input.permissions, input.tasks);
  if (existing?.status === "connected" && existing.tokenEncrypted && input.replaceConnected) {
    const account = await db.socialAccount.update({ where: { id: existing.id }, data: {
      displayName: input.displayName.slice(0, 160), username: input.username?.slice(0, 100) || null,
      tokenEncrypted: encryptToken(input.token), tokenExpiresAt: input.tokenExpiresAt,
      capabilities: JSON.stringify(capabilities),
    } });
    await persistPermissionSnapshot(account.id, input.permissions, input.tasks);
    return {
      socialAccountId: account.id, platform: input.platform, externalId: account.externalId,
      displayName: account.displayName, username: account.username, status: account.status,
      capabilities, permissions: input.permissions, tasks: input.tasks,
      webhookVerified: account.webhookVerified, lastHealthAt: account.lastHealthAt?.toISOString() ?? null,
      healthError: account.healthError,
    };
  }
  const data = {
    displayName: input.displayName.slice(0, 160),
    username: input.username?.slice(0, 100) || null,
    tokenEncrypted: encryptToken(input.token),
    tokenExpiresAt: input.tokenExpiresAt,
    capabilities: JSON.stringify(capabilities),
    status: "pending",
    automationEnabled: false,
    responseMode: "approval",
    healthError: "Discovered via Meta OAuth. Awaiting owner selection in Social Accounts.",
  };
  const account = existing
    ? await db.socialAccount.update({ where: { id: existing.id }, data })
    : await db.socialAccount.create({ data: { ...data, platform: input.platform, externalId: input.externalId } });
  await persistPermissionSnapshot(account.id, input.permissions, input.tasks);
  return {
    socialAccountId: account.id, platform: input.platform, externalId: account.externalId,
    displayName: account.displayName, username: account.username, status: account.status,
    capabilities, permissions: input.permissions, tasks: input.tasks,
    webhookVerified: account.webhookVerified, lastHealthAt: account.lastHealthAt?.toISOString() ?? null,
    healthError: account.healthError,
  };
}

/** Discovers only Pages granted by the signed-in Meta user and associated Professional IG accounts. */
async function getMetaGrantedScopes(userToken: string): Promise<string[]> {
  // /me/permissions validates this user token and reveals only scopes actually granted,
  // avoiding a debug_token request whose app-secret-bearing access token would be in a URL.
  const result = await graphRequest<{ data?: Array<{ permission?: string; status?: string }> }>("me/permissions", userToken);
  if (!result.ok || !Array.isArray(result.data?.data)) throw new Error(safeError(result, "Meta token and permission validation"));
  const scopes = [...new Set(result.data.data
    .filter((entry) => entry.status === "granted" && typeof entry.permission === "string")
    .map((entry) => entry.permission as string))];
  if (!scopes.includes("pages_show_list")) throw new Error("Meta did not grant pages_show_list. Reconnect and approve Page access.");
  return scopes;
}

/** Lists available resources without storing their Page tokens; persistence occurs only after selection. */
export async function discoverMetaResources(userToken: string): Promise<DiscoveredMetaResource[]> {
  const scopes = await getMetaGrantedScopes(userToken);
  const pages = await fetchAllAuthorizedPages(userToken);
  const resources: DiscoveredMetaResource[] = [];
  for (const page of pages) {
    const tasks = asStringArray(page.tasks);
    const candidates: Array<{ platform: "facebook" | "instagram"; externalId: string; displayName: string; username?: string | null }> = [
      { platform: "facebook", externalId: page.id, displayName: page.name },
    ];
    const instagram = page.instagram_business_account;
    if (instagram && typeof instagram.id === "string" && instagram.id && scopes.includes("instagram_basic")) {
      candidates.push({ platform: "instagram", externalId: instagram.id, displayName: instagram.username ? `@${instagram.username}` : `${page.name} Instagram`, username: instagram.username ?? null });
    }
    for (const candidate of candidates) {
      const existing = await db.socialAccount.findUnique({ where: { platform_externalId: { platform: candidate.platform, externalId: candidate.externalId } } });
      const permissionSnapshot = existing ? await readMetaPermissionSnapshot(existing.id) : { permissions: [], tasks: [] };
      let existingCapabilities: string[] = [];
      try { existingCapabilities = existing ? asStringArray(JSON.parse(existing.capabilities || "[]")) : []; } catch { existingCapabilities = []; }
      resources.push({
        socialAccountId: existing?.id ?? "", platform: candidate.platform, externalId: candidate.externalId,
        displayName: existing?.displayName ?? candidate.displayName, username: existing?.username ?? candidate.username ?? null,
        status: existing?.status ?? "available",
        capabilities: existing?.status === "connected" ? existingCapabilities : resourcePermissionCapabilities(candidate.platform, scopes, tasks),
        permissions: existing?.status === "connected" ? permissionSnapshot.permissions : scopes,
        tasks: existing?.status === "connected" ? permissionSnapshot.tasks : tasks,
        webhookVerified: existing?.webhookVerified ?? false,
        lastHealthAt: existing?.lastHealthAt?.toISOString() ?? null, healthError: existing?.healthError ?? null,
      });
    }
  }
  return resources;
}

async function checkSubscription(account: { platform: string; externalId: string; tokenEncrypted: string | null }) {
  const token = decryptToken(account.tokenEncrypted);
  if (!token) return { ok: false, message: "Reconnect this Meta resource; its encrypted token is missing or unreadable." };
  const fields = account.platform === "facebook" ? ["feed"] : ["comments"];
  const result = await graphRequest<{ data?: Array<{ id?: string; subscribed_fields?: string[] }> }>(
    `${encodeURIComponent(account.externalId)}/subscribed_apps?fields=id,subscribed_fields`, token,
  );
  if (!result.ok) return { ok: false, message: safeError(result, "Webhook subscription check") };
  const appId = env().integrationOAuthMetaClientId;
  const current = result.data?.data?.find((entry) => entry.id === appId);
  const subscribed = asStringArray(current?.subscribed_fields);
  if (current && fields.every((field) => subscribed.includes(field))) return { ok: true, message: null as string | null };
  const params = new URLSearchParams({ subscribed_fields: fields.join(",") });
  const registration = await graphRequest<{ success?: boolean | string }>(
    `${encodeURIComponent(account.externalId)}/subscribed_apps?${params.toString()}`,
    token,
    { method: "POST" },
  );
  if (!registration.ok || ![true, "true"].includes(registration.data?.success ?? false)) return { ok: false, message: safeError(registration, "Webhook subscription registration") };
  return { ok: true, message: null as string | null };
}

/** Registers/reconciles only supported per-resource webhook fields; app-level callback setup remains manual once. */
export async function reconcileMetaAccountWebhook(accountId: string) {
  const account = await db.socialAccount.findUnique({ where: { id: accountId } });
  if (!account || !["facebook", "instagram"].includes(account.platform)) throw new Error("Meta Page or Instagram Professional account not found.");
  if (account.status !== "connected" || !account.tokenEncrypted) throw new Error("Connect this Meta resource before retrying its webhook subscription.");
  let result: { ok: boolean; message: string | null };
  let capabilities: string[] = [];
  try { capabilities = asStringArray(JSON.parse(account.capabilities || "[]")); } catch { capabilities = []; }
  if (!capabilities.includes("webhooks")) result = { ok: false, message: "Granted Meta permissions or Page tasks do not include the webhook capability for this resource." };
  else {
    try { result = await checkSubscription(account); }
    catch { result = { ok: false, message: "Meta webhook subscription request failed before confirmation. Check app setup and retry." }; }
  }
  await db.socialAccount.update({ where: { id: account.id }, data: {
    webhookVerified: result.ok,
    lastHealthAt: new Date(),
    healthError: result.ok ? null : result.message,
  } });
  return result;
}

export async function connectSelectedMetaResources(userToken: string, expiresAt: Date | null, selection: Array<{ platform: string; externalId: string; replaceConnected?: boolean }>) {
  const unique = new Map(selection.map((item) => [`${item.platform}:${item.externalId}`, item]));
  if (!unique.size || unique.size > 100 || [...unique.values()].some((item) => !["facebook", "instagram"].includes(item.platform) || !/^\d{1,30}$/.test(item.externalId))) {
    throw new Error("Select between one and 100 valid discovered Meta resources.");
  }
  const scopes = await getMetaGrantedScopes(userToken);
  const pages = await fetchAllAuthorizedPages(userToken);
  const bySelection = new Map<string, { page: MetaPage; platform: "facebook" | "instagram"; externalId: string; displayName: string; username?: string | null }>();
  for (const page of pages) {
    bySelection.set(`facebook:${page.id}`, { page, platform: "facebook", externalId: page.id, displayName: page.name });
    const instagram = page.instagram_business_account;
    if (instagram && typeof instagram.id === "string" && scopes.includes("instagram_basic")) {
      bySelection.set(`instagram:${instagram.id}`, { page, platform: "instagram", externalId: instagram.id, displayName: instagram.username ? `@${instagram.username}` : `${page.name} Instagram`, username: instagram.username ?? null });
    }
  }
  const results: Array<{ id: string; platform: string; displayName: string; connected: boolean; error: string | null; webhookVerified: boolean; webhookError: string | null; capabilities: string[] }> = [];
  for (const [key, selectedResource] of unique) {
    const candidate = bySelection.get(key);
    if (!candidate) {
      results.push({ id: "", platform: selectedResource.platform, displayName: selectedResource.externalId, connected: false, error: "Resource is no longer accessible. Refresh discovery; existing connections were left unchanged.", webhookVerified: false, webhookError: null, capabilities: [] });
      continue;
    }
    try {
      const page = candidate.page;
      const account = await storeDiscoveredAccount({
        platform: candidate.platform, externalId: candidate.externalId, displayName: candidate.displayName,
        username: candidate.username, token: page.access_token!, tokenExpiresAt: expiresAt,
        permissions: scopes, tasks: asStringArray(page.tasks), replaceConnected: selectedResource.replaceConnected,
      });
      if (account.status === "connected" && !selectedResource.replaceConnected) {
        results.push({ id: account.socialAccountId, platform: candidate.platform, displayName: candidate.displayName, connected: true, error: null, webhookVerified: account.webhookVerified, webhookError: null, capabilities: account.capabilities });
        continue;
      }
      const tokenAccount = await db.socialAccount.findUnique({ where: { id: account.socialAccountId } });
      let webhook: { ok: boolean; message: string | null };
      const canSubscribeWebhook = resourcePermissionCapabilities(candidate.platform, scopes, asStringArray(page.tasks)).includes("webhooks");
      if (!canSubscribeWebhook) webhook = { ok: false, message: "Granted Meta permissions or Page tasks do not include the webhook capability for this resource." };
      else {
        try {
          webhook = await checkSubscription({ platform: candidate.platform, externalId: candidate.externalId, tokenEncrypted: tokenAccount?.tokenEncrypted ?? null });
        } catch {
          webhook = { ok: false, message: "Meta webhook subscription request failed before confirmation. Check app setup and retry." };
        }
      }
      const updated = await db.socialAccount.update({ where: { id: account.socialAccountId }, data: {
        status: "connected",
        ...(account.status !== "connected" ? { automationEnabled: false, responseMode: "approval" } : {}),
        webhookVerified: webhook.ok, lastHealthAt: new Date(), healthError: webhook.ok ? null : webhook.message,
      } });
      let capabilities: string[] = [];
      try { capabilities = asStringArray(JSON.parse(updated.capabilities || "[]")); } catch { /* fail closed for reporting */ }
      results.push({ id: account.socialAccountId, platform: candidate.platform, displayName: candidate.displayName, connected: true, error: null, webhookVerified: webhook.ok, webhookError: webhook.message, capabilities });
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 300) : "Meta resource connection failed.";
      results.push({ id: "", platform: candidate.platform, displayName: candidate.displayName, connected: false, error: message, webhookVerified: false, webhookError: null, capabilities: [] });
    }
  }
  return results;
}

export async function readMetaPermissionSnapshot(accountId: string) {
  const row = await db.setting.findUnique({ where: { key: `${PERMISSIONS_KEY_PREFIX}${accountId}` }, select: { value: true } });
  if (!row?.value || row.value.length > 8_000) return { permissions: [], tasks: [] };
  try {
    const parsed = JSON.parse(row.value) as { permissions?: unknown; tasks?: unknown };
    return { permissions: asStringArray(parsed.permissions), tasks: asStringArray(parsed.tasks) };
  } catch { return { permissions: [], tasks: [] }; }
}
