/**
 * Bounded image transforms over admin-supplied bytes (sharp).
 *
 * Resize / rotate / grayscale / format-convert with hard input limits
 * (byte size + pixel count). Operates ONLY on bytes the caller already
 * holds — no URL fetching, no filesystem reads or writes — mirroring the
 * decode-and-verify discipline in `src/lib/upload-validation.ts`.
 *
 * Concept adapted from PhotoCraft (MIT OR Apache-2.0, commit 751970f764ba,
 * https://github.com/storytold/photocraft) — see docs/agent-skills/SOURCES.md.
 * PhotoCraft itself is a full Rust desktop editor; this is an independent
 * server-side implementation of the bounded everyday transforms (resize,
 * convert, rotate, grayscale) an admin media workflow actually needs.
 */
import sharp from "sharp";
import type { OutputInfo } from "sharp";

export type ImageTransformFormat = "jpeg" | "png" | "webp";
export type ImageResizeFit = "cover" | "contain" | "fill" | "inside" | "outside";

export interface ImageTransformOptions {
  width?: number;
  height?: number;
  fit?: ImageResizeFit;
  format?: ImageTransformFormat;
  quality?: number;
  grayscale?: boolean;
  rotate?: 90 | 180 | 270;
}

export interface ImageTransformLimits {
  maxInputBytes: number;
  maxPixels: number;
}

export const IMAGE_TRANSFORM_LIMITS: ImageTransformLimits = {
  maxInputBytes: 10 * 1024 * 1024,
  maxPixels: 40_000_000,
};

export const IMAGE_TRANSFORM_MAX_DIMENSION = 8192;

export interface ImageTransformResult {
  buffer: Buffer;
  format: string;
  width: number;
  height: number;
  inputBytes: number;
  outputBytes: number;
}

function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

function clampDimension(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined;
  const rounded = Math.round(value);
  if (rounded < 1) return undefined;
  return Math.min(rounded, IMAGE_TRANSFORM_MAX_DIMENSION);
}

function clampQuality(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 85;
  return Math.min(100, Math.max(1, Math.round(value)));
}

/**
 * Transform one image buffer. Throws coded errors:
 * - IMAGE_TOO_LARGE — input exceeds `limits.maxInputBytes`
 * - IMAGE_INVALID — input does not decode as an image, or exceeds
 *   `limits.maxPixels`
 */
export async function transformImage(
  input: Buffer,
  options: ImageTransformOptions = {},
  limits: ImageTransformLimits = IMAGE_TRANSFORM_LIMITS,
): Promise<ImageTransformResult> {
  if (!Buffer.isBuffer(input) || input.length === 0) {
    throw codedError("IMAGE_INVALID", "Image input is empty.");
  }
  if (input.length > limits.maxInputBytes) {
    throw codedError(
      "IMAGE_TOO_LARGE",
      `Image exceeds the ${limits.maxInputBytes}-byte input limit.`,
    );
  }

  // Decode check first: proves the bytes are a real image within the
  // pixel budget before any processing pipeline runs.
  try {
    await sharp(input, { limitInputPixels: limits.maxPixels }).metadata();
  } catch {
    throw codedError("IMAGE_INVALID", "Input does not decode as an image within the pixel limit.");
  }

  let pipeline = sharp(input, { limitInputPixels: limits.maxPixels });
  if (options.rotate) pipeline = pipeline.rotate(options.rotate);

  const width = clampDimension(options.width);
  const height = clampDimension(options.height);
  if (width !== undefined || height !== undefined) {
    pipeline = pipeline.resize({
      width,
      height,
      fit: options.fit ?? "inside",
      withoutEnlargement: true,
    });
  }

  if (options.grayscale) pipeline = pipeline.grayscale();

  const quality = clampQuality(options.quality);
  switch (options.format) {
    case "jpeg":
      pipeline = pipeline.jpeg({ quality });
      break;
    case "webp":
      pipeline = pipeline.webp({ quality });
      break;
    case "png":
      pipeline = pipeline.png();
      break;
    default:
      break;
  }

  let data: Buffer;
  let info: OutputInfo;
  try {
    ({ data, info } = await pipeline.toBuffer({ resolveWithObject: true }));
  } catch {
    throw codedError("IMAGE_INVALID", "Image transform failed to process the input.");
  }

  return {
    buffer: data,
    format: info.format,
    width: info.width,
    height: info.height,
    inputBytes: input.length,
    outputBytes: data.length,
  };
}
