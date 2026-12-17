import { NextRequest, NextResponse } from "next/server";
import { lstat, readFile, realpath } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { requirePermission } from "@/lib/auth";
import { resolveUploadStorageDir } from "@/lib/upload-storage";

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
 * GET /api/v1/admin/uploads/[filename]
 * Serves private uploaded assets exclusively to authenticated Command Center users
 * with `resources.view` permission, enforcing `nosniff`, sandbox CSP, and attachment
 * disposition for non-image files.
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ filename: string }> },
) {
  const guard = await requirePermission(req, "resources.view");
  if (guard.denied) return guard.response;

  const { filename } = await ctx.params;
  if (!SAFE_FILENAME_RE.test(filename) || filename.includes("..")) {
    return NextResponse.json({ success: false, message: "Invalid filename." }, { status: 400 });
  }

  const ext = extname(filename).toLowerCase();
  const mime = EXT_TO_MIME[ext];
  if (!mime) {
    return NextResponse.json({ success: false, message: "Unsupported asset type." }, { status: 415 });
  }

  const privateDir = resolve(resolveUploadStorageDir(), "private");
  const absPath = resolve(privateDir, filename);
  if (!absPath.startsWith(privateDir + sep)) {
    return NextResponse.json({ success: false, message: "Invalid path." }, { status: 400 });
  }

  try {
    const st = await lstat(absPath);
    if (!st.isFile() || st.isSymbolicLink()) {
      return NextResponse.json({ success: false, message: "Asset not found." }, { status: 404 });
    }
    const [realBase, realTarget] = await Promise.all([realpath(privateDir), realpath(absPath)]);
    if (!realTarget.startsWith(realBase + sep)) {
      return NextResponse.json({ success: false, message: "Invalid path." }, { status: 400 });
    }
    const bytes = await readFile(realTarget);
    const isImage = mime.startsWith("image/");
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": mime,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `${isImage ? "inline" : "attachment"}; filename="${filename}"`,
      },
    });
  } catch {
    return NextResponse.json({ success: false, message: "Asset not found." }, { status: 404 });
  }
}
