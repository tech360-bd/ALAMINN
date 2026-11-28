import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { db } from "@/lib/db";
import { ok, pagination } from "@/lib/admin-api-server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "social.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const { skip, take, page, pageSize } = pagination(req);
  const status = url.searchParams.get("status");
  const platform = url.searchParams.get("platform");
  const accountId = url.searchParams.get("accountId");
  const assignedUserId = url.searchParams.get("assignedUserId");
  const priority = url.searchParams.get("priority");
  const label = url.searchParams.get("label")?.trim();
  const q = url.searchParams.get("q")?.trim().slice(0, 80);
  const where = {
    kind: { in: ["comment", "mention"] },
    ...(status && status !== "all" ? { status } : {}),
    ...(platform && platform !== "all" ? { platform } : {}),
    ...(accountId && accountId !== "all" ? { accountId } : {}),
    ...(assignedUserId && assignedUserId !== "all" ? { assignedUserId } : {}),
    ...(priority && priority !== "all" ? { priority } : {}),
    ...(label ? { labels: { contains: label } } : {}),
    ...(q ? { OR: [
      { participantName: { contains: q } }, { participantId: { contains: q } },
      { contextTitle: { contains: q } }, { externalContextId: { contains: q } },
      { messages: { some: { body: { contains: q } } } },
    ] } : {}),
  };
  const [items, total, accounts] = await Promise.all([
    db.socialConversation.findMany({ where, orderBy: { lastMessageAt: "desc" }, skip, take,
      include: { account: { select: { id: true, displayName: true, platform: true, status: true, capabilities: true, webhookVerified: true, tokenExpiresAt: true, tokenEncrypted: true } }, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    }),
    db.socialConversation.count({ where }),
    db.socialAccount.findMany({ orderBy: { displayName: "asc" }, select: { id: true, displayName: true, platform: true, status: true, capabilities: true, tokenEncrypted: true, tokenExpiresAt: true, webhookVerified: true } }),
  ]);
  const safeItems = items.map(({ account: { tokenEncrypted, ...account }, ...item }) => ({ ...item, account: { ...account, hasToken: !!tokenEncrypted } }));
  return ok({ items: safeItems, accounts: accounts.map(({ tokenEncrypted, ...account }) => ({ ...account, hasToken: !!tokenEncrypted })) }, "Social-platform comments loaded.", { total, page, pageSize, totalPages: Math.ceil(total / pageSize), webhookSecretConfigured: !!process.env.META_APP_SECRET });
}
