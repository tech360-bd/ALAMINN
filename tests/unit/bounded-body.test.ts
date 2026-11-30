import { describe, expect, it } from "vitest";
import { BoundedBodyReadError, readBoundedBytes, readBoundedFormData, readBoundedJson, readBoundedJsonOrThrow } from "@/lib/http/bounded-body";

function requestWithStream(
  stream: ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://example.test/api", {
    method: "POST",
    headers,
    body: stream,
    duplex: "half",
  } as RequestInit & { duplex: "half" });
}

function chunks(...values: Uint8Array[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const value of values) controller.enqueue(value);
      controller.close();
    },
  });
}

describe("bounded request body readers", () => {
  it("parses valid UTF-8 JSON split across stream chunks", async () => {
    const encoded = new TextEncoder().encode(JSON.stringify({ text: "বাংলা message" }));
    const split = 9;
    const result = await readBoundedJson(requestWithStream(chunks(encoded.slice(0, split), encoded.slice(split))), 128);
    expect(result).toEqual({ ok: true, value: { text: "বাংলা message" } });
  });

  it("counts actual bytes even when Content-Length is missing or understated", async () => {
    const cancelled: boolean[] = [];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("1234"));
        controller.enqueue(new TextEncoder().encode("5678"));
      },
      cancel() { cancelled.push(true); },
    });
    const result = await readBoundedBytes(requestWithStream(body, { "content-length": "1" }), 7);
    expect(result).toEqual({ ok: false, status: 413, code: "payload_too_large" });
    expect(cancelled).toEqual([true]);
  });

  it("rejects an oversized declared length without consuming the request body", async () => {
    const request = requestWithStream(new ReadableStream<Uint8Array>(), { "content-length": "8" });
    const result = await readBoundedBytes(request, 7);
    expect(result).toEqual({ ok: false, status: 413, code: "payload_too_large" });
    expect(request.bodyUsed).toBe(false);
  });

  it("rejects malformed Content-Length values", async () => {
    const result = await readBoundedBytes(
      requestWithStream(chunks(new TextEncoder().encode("{}")), { "content-length": "1.5" }),
      7,
    );
    expect(result).toEqual({ ok: false, status: 400, code: "invalid_content_length" });
  });

  it("accepts a body exactly at the byte limit", async () => {
    const bytes = new TextEncoder().encode("1234567");
    const result = await readBoundedBytes(requestWithStream(chunks(bytes)), 7);
    expect(result).toEqual({ ok: true, bytes });
  });

  it("rejects malformed UTF-8 and malformed JSON", async () => {
    const invalidUtf8 = await readBoundedJson(requestWithStream(chunks(new Uint8Array([0xc3, 0x28]))), 8);
    const invalidJson = await readBoundedJson(requestWithStream(chunks(new TextEncoder().encode("{"))), 8);
    expect(invalidUtf8).toEqual({ ok: false, status: 400, code: "invalid_json" });
    expect(invalidJson).toEqual({ ok: false, status: 400, code: "invalid_json" });
  });

  it("throws a typed over-limit error from the Request.json drop-in", async () => {
    const request = requestWithStream(chunks(new TextEncoder().encode("12345678")));
    await expect(readBoundedJsonOrThrow(request, 7)).rejects.toMatchObject({
      status: 413,
      code: "payload_too_large",
    } satisfies Partial<BoundedBodyReadError>);
  });

  it("bounds multipart bytes before parsing fields and files", async () => {
    const form = new FormData();
    form.set("note", "বাংলা upload");
    const request = new Request("https://example.test/upload", { method: "POST", body: form });
    const parsed = await readBoundedFormData(request, 1024);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.get("note")).toBe("বাংলা upload");

    const oversized = requestWithStream(chunks(new Uint8Array(1025)), { "content-type": "multipart/form-data; boundary=x" });
    expect(await readBoundedFormData(oversized, 1024)).toEqual({ ok: false, status: 413, code: "payload_too_large" });
  });
});
