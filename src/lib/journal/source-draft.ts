const DROP_BLOCKS = /<(script|style|noscript|svg|iframe|nav|footer|header|form|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const ENTITY_MAP: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Extract bounded plain text from fetched HTML; never execute or retain markup. */
export function extractReadableSourceText(html: string, maxChars = 24_000) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] ?? "";
  const description = html.match(/<meta\b(?=[^>]*\bname\s*=\s*["']description["'])(?=[^>]*\bcontent\s*=\s*["'])(?:[^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*|[^>]*\bcontent\s*=\s*["']([^"']*)["'][^>]*)>/i);
  const metaDescription = description?.[1] ?? description?.[2] ?? "";
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(DROP_BLOCKS, " ")
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/article|\/section)\b[^>]*>/gi, "\n")
    .replace(/<[^>]{0,1000}>/g, " ")
    .replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (entity, key: string) => {
      if (key[0] === "#") {
        const hex = key[1]?.toLowerCase() === "x";
        const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
      }
      return ENTITY_MAP[key.toLowerCase()] ?? " ";
    })
    .replace(/[\t\r ]+/g, " ")
    .replace(/\n\s+/g, "\n")
    .trim();
  return {
    title: decodeEntities(title).replace(/\s+/g, " ").trim().slice(0, 300),
    description: decodeEntities(metaDescription).replace(/\s+/g, " ").trim().slice(0, 1000),
    text: body.slice(0, maxChars),
  };
}

function decodeEntities(text: string) {
  return text.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (entity, key: string) => {
    if (key[0] === "#") {
      const hex = key[1]?.toLowerCase() === "x";
      const code = Number.parseInt(key.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    }
    return ENTITY_MAP[key.toLowerCase()] ?? entity;
  });
}

export function parseYouTubeVideoId(value: string): string | null {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  let id = "";
  if (host === "youtu.be") id = url.pathname.split("/").filter(Boolean)[0] ?? "";
  else if (["youtube.com", "m.youtube.com", "youtube-nocookie.com"].includes(host)) {
    if (url.pathname === "/watch") id = url.searchParams.get("v") ?? "";
    else id = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,24})(?:\/|$)/)?.[1] ?? "";
  }
  return /^[A-Za-z0-9_-]{6,24}$/.test(id) ? id : null;
}
