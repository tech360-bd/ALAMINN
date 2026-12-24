import { withObservability } from "@/lib/observability";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, writeAudit } from "@/lib/admin-api-server";
import { writeFile, mkdir, unlink } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve, sep } from "node:path";
import sharp from "sharp";
import { readBoundedFormData } from "@/lib/http/bounded-body";
import {
  validateFileSignature,
  verifyImage,
  CANONICAL_EXT,
} from "@/lib/upload-validation";
import { serverErrorId } from "@/lib/http/safe-error";
import { resolveUploadStorageDir } from "@/lib/upload-storage";

export const dynamic = "force-dynamic";

function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const MAX_SIZE = 10 * 1024 * 1024;

export const ALLOWED_UPLOAD_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};

const PRIVATE_CATEGORIES = new Set(["private", "governance", "evidence", "internal", "compliance"]);

/**
 * Persistent upload storage outside ephemeral `public/uploads` so standalone
 * builds, PM2 releases, and Docker volume mounts preserve uploaded files and
 * browsers never execute raw uploads directly from `public/`.
 * Re-exported from `@/lib/upload-storage`, where the folder layout lives.
 */
export { resolveUploadStorageDir };

export const POST = withObservability(async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "resources.create");
  if (guard.denied) return guard.response;

  const parsedForm = await readBoundedFormData(req, MAX_SIZE + 64 * 1024);
  if (!parsedForm.ok) {
    return fail(
      "Invalid or oversized multipart/form-data request.",
      [parsedForm.code],
      parsedForm.status,
    );
  }
  const form = parsedForm.value;

  const file = form.get("file");
  if (!(file instanceof File)) {
    return fail("No file uploaded. Use a multipart form with a 'file' field.", ["missing_file"]);
  }

  if (file.size === 0) return fail("Uploaded file is empty.", ["empty_file"]);
  if (file.size > MAX_SIZE) {
    return fail(
      `File is too large. Maximum allowed is ${MAX_SIZE / 1024 / 1024} MB.`,
      ["file_too_large"],
      413,
    );
  }

  const mime = (file.type || "").toLowerCase();
  // Explicitly block SVG and executable/script MIME types
  if (!ALLOWED_UPLOAD_MIME[mime]) {
    return fail(
      `Unsupported file type "${mime || "unknown"}". Allowed: ${Object.keys(ALLOWED_UPLOAD_MIME).join(", ")}.`,
      ["unsupported_type"],
      415,
    );
  }

  const originalName = file.name || `upload${CANONICAL_EXT[mime]}`;
  if (/\.svgz?$/i.test(originalName)) {
    return fail("SVG uploads are not permitted.", ["svg_forbidden"], 415);
  }

  const baseName = originalName.replace(/\.[^.]+$/, "").slice(0, 80);
  const ext = CANONICAL_EXT[mime] || `.${ALLOWED_UPLOAD_MIME[mime]}`;
  const uniqueSuffix = randomBytes(6).toString("hex");
  const safeName = `${Date.now()}-${uniqueSuffix}-${slugify(baseName) || "file"}${ext}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const signature = validateFileSignature(mime, buffer);
  if (!signature.ok) {
    return fail(`Upload rejected: ${signature.reason}`, ["content_mismatch"], 415);
  }

  const image = await verifyImage(mime, buffer, sharp);
  if (["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mime) && !image) {
    return fail(
      "Upload rejected: file declares an image type but its bytes do not decode as one.",
      ["invalid_image"],
      415,
    );
  }
  const width = image?.width ?? null;
  const height = image?.height ?? null;

  // public | unlisted → the public folder; private → the private folder.
  // An unknown value is refused rather than silently treated as public.
  const visibilityParam = ((form.get("visibility") as string | null) || "").trim().toLowerCase();
  if (visibilityParam && !["public", "unlisted", "private"].includes(visibilityParam)) {
    return fail('visibility must be "public", "unlisted" or "private".', ["invalid_visibility"]);
  }
  const categoryRaw = ((form.get("category") as string | null) || "").trim() || null;
  const isPrivate =
    visibilityParam === "private" ||
    (categoryRaw !== null && PRIVATE_CATEGORIES.has(categoryRaw.toLowerCase()));
  const assetVisibility = isPrivate ? "private" : visibilityParam === "unlisted" ? "unlisted" : "public";

  const baseDir = resolveUploadStorageDir();
  const subDir = isPrivate ? resolve(baseDir, "private") : resolve(baseDir, "public");

  try {
    await mkdir(subDir, { recursive: true });
  } catch (e) {
    console.error("[uploads] mkdir failed", e);
    return fail("Failed to prepare upload directory.", ["mkdir_failed"], 500);
  }

  const absPath = resolve(subDir, safeName);
  if (!absPath.startsWith(subDir + sep)) {
    return fail("Invalid storage path.", ["path_invalid"], 500);
  }
  try {
    await writeFile(absPath, buffer, { mode: 0o640 });
  } catch (e) {
    console.error("[uploads] writeFile failed", e);
    return fail("Failed to write uploaded file.", ["write_failed"], 500);
  }

  const url = isPrivate ? `/api/v1/admin/uploads/${safeName}` : `/uploads/${safeName}`;
  const altText = (form.get("altText") as string | null) || null;
  const category = isPrivate ? categoryRaw || "private" : categoryRaw;

  try {
    const asset = await db.mediaAsset.create({
      data: {
        filename: originalName,
        url,
        altText,
        mimeType: mime,
        size: file.size,
        width,
        height,
        category,
        visibility: assetVisibility,
      },
    });
    await writeAudit(guard.session, "media.uploaded", "MediaAsset", asset.id, {
      filename: originalName,
      url,
      mimeType: mime,
      size: file.size,
      visibility: assetVisibility,
    });
    return ok(
      {
        id: asset.id,
        url: asset.url,
        filename: asset.filename,
        mimeType: asset.mimeType,
        size: asset.size,
        visibility: assetVisibility,
      },
      "File uploaded.",
      {},
      201,
    );
  } catch (e) {
    // Roll back written file so failed DB inserts never leave orphaned blobs on disk.
    await unlink(absPath).catch(() => {});
    console.error("[uploads] mediaAsset.create failed", e);
    return fail("Failed to record media asset.", [serverErrorId(e, "v1/admin/uploads")], 500);
  }
});
