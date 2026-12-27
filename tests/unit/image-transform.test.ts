import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { transformImage } from "@/lib/media/image-transform";

async function makePng(width = 16, height = 12): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 200, g: 80, b: 40 },
    },
  })
    .png()
    .toBuffer();
}

describe("transformImage", () => {
  it("resizes within the requested width without enlarging", async () => {
    const input = await makePng();
    const out = await transformImage(input, { width: 8 });
    expect(out.width).toBe(8);
    expect(out.height).toBeLessThanOrEqual(12);
    expect(out.format).toBe("png");
    expect(out.outputBytes).toBeGreaterThan(0);
    expect(out.inputBytes).toBe(input.length);
  });

  it("converts format to jpeg with JPEG magic bytes", async () => {
    const input = await makePng();
    const out = await transformImage(input, { format: "jpeg", quality: 80 });
    expect(out.format).toBe("jpeg");
    expect(out.buffer[0]).toBe(0xff);
    expect(out.buffer[1]).toBe(0xd8);
  });

  it("converts format to webp", async () => {
    const input = await makePng();
    const out = await transformImage(input, { format: "webp" });
    expect(out.format).toBe("webp");
  });

  it("rotates 90 degrees, swapping dimensions", async () => {
    const input = await makePng(16, 12);
    const out = await transformImage(input, { rotate: 90 });
    expect(out.width).toBe(12);
    expect(out.height).toBe(16);
  });

  it("applies grayscale while keeping a decodable image", async () => {
    const input = await makePng();
    const out = await transformImage(input, { grayscale: true });
    const meta = await sharp(out.buffer).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(16);
  });

  it("rejects non-image bytes as IMAGE_INVALID", async () => {
    await expect(transformImage(Buffer.from("definitely not an image"))).rejects.toMatchObject({
      code: "IMAGE_INVALID",
    });
  });

  it("rejects empty input as IMAGE_INVALID", async () => {
    await expect(transformImage(Buffer.alloc(0))).rejects.toMatchObject({
      code: "IMAGE_INVALID",
    });
  });

  it("rejects oversize input as IMAGE_TOO_LARGE under a tight limit", async () => {
    const input = await makePng();
    await expect(
      transformImage(input, {}, { maxInputBytes: 10, maxPixels: 40_000_000 }),
    ).rejects.toMatchObject({ code: "IMAGE_TOO_LARGE" });
  });

  it("rejects images over the pixel budget as IMAGE_INVALID", async () => {
    const input = await makePng(16, 12); // 192 pixels
    await expect(
      transformImage(input, {}, { maxInputBytes: 10 * 1024 * 1024, maxPixels: 10 }),
    ).rejects.toMatchObject({ code: "IMAGE_INVALID" });
  });
});
