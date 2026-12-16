import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { db } from "@/lib/db";
import { readCommunityFile } from "@/lib/community/attachments";
import { loadGroupAccess, usersAreBlocked } from "@/lib/community/server";

type Context = { params: Promise<{ attachmentId: string }> };
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest, ctx: Context) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const { attachmentId } = await ctx.params;
  const attachment = await db.communityAttachment.findUnique({ where: { id: attachmentId }, include: { post: true } });
  if (!attachment) return new NextResponse("Not found", { status: 404 });
  const access = await loadGroupAccess(attachment.post.groupId, auth.user);
  if (!access.canRead || (attachment.post.status !== "published" && !access.canModerate) || await usersAreBlocked(auth.user.userId, attachment.post.authorId)) {
    return new NextResponse("Not found", { status: 404 });
  }
  try {
    const bytes = await readCommunityFile(attachment.storageKey);
    const safeName = attachment.filename.replace(/[\r\n"\\]/g, "_");
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": attachment.mimeType,
        "Content-Length": String(attachment.size),
        "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(attachment.filename)}`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store, max-age=0",
      },
    });
  } catch {
    return new NextResponse("Attachment unavailable", { status: 404 });
  }
}
