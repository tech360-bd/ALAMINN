/**
 * Client-side sync for Higher Study saved items.
 * --------------------------------------------------------------------
 * The server API (`/api/v1/higher-study/saved`) accepts two caller
 * scopes, resolved server-side in `_lib/caller.ts`:
 *
 *  - Signed-in ALAMINN account (session cookie) — items follow the
 *    user across devices. Authenticated identity always wins.
 *  - Anonymous browser session (`sessionId`, a client-generated UUID
 *    kept in localStorage) — items persist server-side per browser
 *    until the visitor signs in, at which point the account scope
 *    takes over and local items backfill into the account.
 *
 * localStorage (`alaminn:hs:saved`) stays the instant-render source of
 * truth; every function here is best-effort and swallows failures so
 * the UI never blocks on the network.
 */

export interface LocalSavedItem {
  entityType: string;
  slug: string;
  name: string;
  savedAt: string;
}

export interface ServerSavedItem extends LocalSavedItem {
  /** Prisma row id — required by DELETE /saved/[id]. */
  id: string;
}

export interface MergeResult {
  /** Union of local + server items (server name wins on conflicts). */
  merged: LocalSavedItem[];
  /** Local items with no server counterpart — candidates to backfill. */
  missingOnServer: LocalSavedItem[];
}

interface SavedApiEnvelope<T> {
  success: boolean;
  message?: string;
  data?: T | null;
  meta?: { authenticated?: boolean; total?: number };
}

interface ServerRow {
  id?: unknown;
  entityType?: unknown;
  entitySlug?: unknown;
  entityName?: unknown;
  createdAt?: unknown;
}

const SESSION_KEY = "alaminn:hs:session";
const LAST_SYNC_KEY = "alaminn:hs:saved-last-sync";

/** ISO timestamp of the last successful server reconcile on this device. */
export function getLastSyncAt(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_KEY);
    return raw && !Number.isNaN(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function setLastSyncAt(iso: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    /* ignore */
  }
}

/** Same shape the server accepts: 8–128 chars of [A-Za-z0-9_-]. */
export function isUsableSessionId(value: string | null | undefined): boolean {
  if (!value) return false;
  if (value.length < 8 || value.length > 128) return false;
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return false;
  if (/^(.)\1+$/.test(value)) return false;
  if (["null", "undefined", "anonymous", "default"].includes(value)) return false;
  return true;
}

function newSessionId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  const randomPart = Math.random().toString(36).slice(2, 12);
  const timePart = Date.now().toString(36);
  return `hs-${timePart}-${randomPart}`.replace(/[^A-Za-z0-9_-]/g, "-");
}

/** Read (or lazily create) the anonymous browser session id. */
export function getOrCreateSessionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const existing = window.localStorage.getItem(SESSION_KEY);
    if (isUsableSessionId(existing)) return existing;
    const created = newSessionId();
    window.localStorage.setItem(SESSION_KEY, created);
    return created;
  } catch {
    return null;
  }
}

function toLocalItem(row: ServerRow): ServerSavedItem | null {
  const entityType = typeof row.entityType === "string" ? row.entityType : "";
  const slug = typeof row.entitySlug === "string" ? row.entitySlug : "";
  const name = typeof row.entityName === "string" ? row.entityName : "";
  const id = typeof row.id === "string" ? row.id : "";
  if (!entityType || !slug || !id) return null;
  const savedAt =
    typeof row.createdAt === "string" ? row.createdAt : new Date().toISOString();
  return { id, entityType, slug, name: name || slug, savedAt };
}

export interface FetchSavedResult {
  items: ServerSavedItem[];
  authenticated: boolean;
}

/** GET the caller's server-side saved items (account or anon session). */
export async function fetchServerSavedItems(): Promise<FetchSavedResult | null> {
  const sessionId = getOrCreateSessionId();
  if (!sessionId) return null;
  try {
    const res = await fetch(
      `/api/v1/higher-study/saved?sessionId=${encodeURIComponent(sessionId)}`,
      { headers: { accept: "application/json" } },
    );
    if (!res.ok) return null;
    const envelope = (await res.json()) as SavedApiEnvelope<{
      items?: ServerRow[];
    }>;
    if (!envelope.success || !Array.isArray(envelope.data?.items)) return null;
    const items = envelope.data.items
      .map(toLocalItem)
      .filter((item): item is ServerSavedItem => item !== null);
    return { items, authenticated: envelope.meta?.authenticated === true };
  } catch {
    return null;
  }
}

/** POST one item (idempotent server-side upsert). Fire-and-forget safe. */
export async function postSavedItemToServer(
  item: LocalSavedItem & { notes?: string },
): Promise<boolean> {
  const sessionId = getOrCreateSessionId();
  if (!sessionId) return false;
  try {
    const res = await fetch("/api/v1/higher-study/saved", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityType: item.entityType,
        entitySlug: item.slug,
        entityName: item.name,
        sessionId,
        ...(item.notes ? { notes: item.notes } : {}),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** DELETE one item by server row id. */
async function deleteByServerId(id: string): Promise<boolean> {
  const sessionId = getOrCreateSessionId();
  if (!sessionId) return false;
  try {
    const res = await fetch(
      `/api/v1/higher-study/saved/${encodeURIComponent(id)}`,
      { method: "DELETE", headers: { "x-session-id": sessionId } },
    );
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Remove an item server-side. Accepts either the server row id
 * (available after a fetch/merge) or resolves it from the caller's
 * current server list by entity type + slug.
 */
export async function deleteSavedItemFromServer(
  ref: { id?: string; entityType: string; slug: string },
): Promise<boolean> {
  if (ref.id) return deleteByServerId(ref.id);
  const fetched = await fetchServerSavedItems();
  if (!fetched) return false;
  const match = fetched.items.find(
    (item) => item.entityType === ref.entityType && item.slug === ref.slug,
  );
  if (!match) return false;
  return deleteByServerId(match.id);
}

/**
 * Merge local and server lists, keyed by `${entityType}:${slug}`.
 *
 * Server entries win on name/date conflicts. A local-only item is
 * treated as "saved on this device since the last sync" (kept, and
 * reported for backfill) when it was saved AFTER `lastSyncAt` — or on
 * the first-ever sync (no `lastSyncAt`). A local-only item saved at or
 * before `lastSyncAt` was deleted on another device and is dropped,
 * which keeps removals from resurrecting after cross-device sync.
 */
export function mergeSavedItems(
  local: LocalSavedItem[],
  server: ServerSavedItem[],
  lastSyncAt?: string | null,
): MergeResult {
  const serverKeys = new Set(
    server.map((item) => `${item.entityType}:${item.slug}`),
  );
  const lastSyncMs = lastSyncAt ? Date.parse(lastSyncAt) : NaN;

  const isNewLocalItem = (item: LocalSavedItem): boolean => {
    if (!serverKeys.has(`${item.entityType}:${item.slug}`)) {
      if (Number.isNaN(lastSyncMs)) return true; // first sync: keep all
      const savedMs = Date.parse(item.savedAt);
      return Number.isNaN(savedMs) || savedMs > lastSyncMs;
    }
    return false;
  };

  const byKey = new Map<string, LocalSavedItem>();
  for (const item of local) {
    if (serverKeys.has(`${item.entityType}:${item.slug}`) || isNewLocalItem(item)) {
      byKey.set(`${item.entityType}:${item.slug}`, item);
    }
  }
  for (const item of server) {
    byKey.set(`${item.entityType}:${item.slug}`, {
      entityType: item.entityType,
      slug: item.slug,
      name: item.name,
      savedAt: item.savedAt,
    });
  }
  const missingOnServer = local.filter(
    (item) =>
      !serverKeys.has(`${item.entityType}:${item.slug}`) && isNewLocalItem(item),
  );
  return { merged: [...byKey.values()], missingOnServer };
}

/** Group a flat item list into the storage shape used by the UI. */
export function groupSavedItems(
  items: LocalSavedItem[],
): Record<string, LocalSavedItem[]> {
  const grouped: Record<string, LocalSavedItem[]> = {};
  for (const item of items) {
    if (!grouped[item.entityType]) grouped[item.entityType] = [];
    grouped[item.entityType].push(item);
  }
  return grouped;
}
