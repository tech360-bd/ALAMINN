import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import {
  checkAdminRateLimit,
  fail,
  ok,
  readJson,
  writeAudit,
} from "@/lib/admin-api-server";
import {
  IMAGE_TRANSFORM_LIMITS,
  transformImage,
} from "@/lib/media/image-transform";

export const dynamic = "force-dynamic";

const BodySchema = z.object({
  imageBase64: z.string().min(16).max(14_000_000),
  options: z
    .object({
      width: z.number().int().min(1).max(8192).optional(),
      height: z.number().int().min(1).max(8192).optional(),
      fit: z.enum(["cover", "contain", "fill", "inside", "outside"]).optional(),
      format: z.enum(["jpeg", "png", "webp"]).optional(),
      quality: z.number().int().min(1).max(100).optional(),
      grayscale: z.boolean().optional(),
      rotate: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
    })
    .optional(),
});

/**
 * POST — bounded image transform (resize/rotate/grayscale/convert) over
 * admin-supplied base64 bytes. Stateless: nothing is fetched, read from
 * disk, or written. Permission: ai_tasks.create. Audit-logged (metadata
 * only — never image data).
 */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`media-transform:${guard.session.userId}`, 10, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const parsed = BodySchema.safeParse(await readJson(req));
  if (!parsed.success) {
    return fail("Invalid transform payload.", ["invalid_request"], 400);
  }

  const input = Buffer.from(parsed.data.imageBase64, "base64");
  if (input.length > IMAGE_TRANSFORM_LIMITS.maxInputBytes) {
    return fail("Image exceeds the maximum input size.", ["image_too_large"], 413);
  }

  let result;
  try {
    result = await transformImage(input, parsed.data.options ?? {});
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    if (code === "IMAGE_TOO_LARGE") {
      return fail("Image exceeds the maximum input size.", ["image_too_large"], 413);
    }
    if (code === "IMAGE_INVALID") {
      return fail("Input does not decode as a valid image.", ["invalid_image"], 400);
    }
    return fail("Image transform failed.", ["transform_failed"], 500);
  }

  await writeAudit(guard.session, "media.image_transformed", "MediaTransform", undefined, {
    format: result.format,
    width: result.width,
    height: result.height,
    outputBytes: result.outputBytes,
  });

  return ok(
    {
      imageBase64: result.buffer.toString("base64"),
      format: result.format,
      width: result.width,
      height: result.height,
      bytes: result.outputBytes,
    },
    "Image transformed.",
  );
}
