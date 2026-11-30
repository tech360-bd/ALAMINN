import { NextRequest, NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { resolveUploadStorageDir } from "@/app/api/v1/admin/uploads/route";

export const dynamic = "force-dynamic";

const EXT_TO_MIME: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const SAFE_FILENAME_RE = /^[a-z0-9][a-z0-9._-]{0,160}$/i;

/**
 * GET /uploads/[filename]
 * Serves public uploaded media from persistent `storage/uploads/public` (with
 * read fallback to legacy `public/uploads` for pre-existing files), enforcing
 * strict `nosniff`, `sandbox` CSP, and `attachment` disposition for documents.
 * Private uploads in `storage/uploads/private` are NEVER served from this route.
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ filename: string }> },
) {
  const { filename } = await ctx.params;
  if (!SAFE_FILENAME_RE.test(filename) || filename.includes("..")) {
    return new NextResponse("Not found", { status: 404 });
  }

  const ext = extname(filename).toLowerCase();
  const mime = EXT_TO_MIME[ext];
  if (!mime) {
    return new NextResponse("Not found", { status: 404 });
  }

  const publicStorageDir = resolve(resolveUploadStorageDir(), "public");
  const legacyPublicDir = resolve(process.cwd(), "public", "uploads");
  const candidatePrimary = resolve(publicStorageDir, filename);
  const candidateLegacy = resolve(legacyPublicDir, filename);

  let bytes: Buffer | null = null;
  if (candidatePrimary.startsWith(publicStorageDir + sep)) {
    bytes = await readFile(candidatePrimary).catch(() => null);
  }
  if (!bytes && candidateLegacy.startsWith(legacyPublicDir + sep)) {
    bytes = await readFile(candidateLegacy).catch(() => null);
  }
  if (!bytes) {
    return new NextResponse("Not found", { status: 404 });
  }

  const isImage = mime.startsWith("image/");
  return new NextResponse(new Uint8Array(bytes), {
    status: 200,
    headers: {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; sandbox",
      "Cache-Control": "public, max-age=86400, immutable",
      "Content-Disposition": `${isImage ? "inline" : "attachment"}; filename="${filename}"`,
    },
  });
}
