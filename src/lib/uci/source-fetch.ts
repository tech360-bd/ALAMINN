import { isIP } from "node:net";
import {
  isDisallowedHostname,
  isPublicIpAddress,
  pinnedHttpRequest,
} from "@/lib/security/ssrf";

export function isPublicSourceAddress(address: string): boolean {
  return isPublicIpAddress(address);
}

export function approvedSourceUrl(value: string, source: URL): URL {
  const url = new URL(value, source);
  const cleanHost = url.hostname.replace(/^\[|\]$/g, "");
  if (
    url.protocol !== "https:" ||
    url.hostname.endsWith(".") ||
    isDisallowedHostname(cleanHost) ||
    isIP(cleanHost) !== 0 ||
    url.origin !== source.origin ||
    url.port ||
    url.username ||
    url.password
  ) {
    throw new Error("URL must belong to the approved public HTTPS source");
  }
  url.hash = "";
  return url;
}

export async function fetchApprovedSource(
  target: URL,
  source: URL,
  options: { userAgent: string; maxBytes: number; timeout: number; allowPath?: (url: URL) => void },
) {
  const signal = AbortSignal.timeout(options.timeout);
  let url = target;
  for (let redirects = 0; redirects <= 3; redirects++) {
    url = approvedSourceUrl(url.href, source);
    options.allowPath?.(url);
    const result = await pinnedHttpRequest(url, {
      method: "GET",
      signal,
      timeoutMs: options.timeout,
      requireHttps: true,
      allowLoopbackInDev: false,
      maxResponseBytes: options.maxBytes,
      discardNon2xxBody: true,
      headers: {
        "User-Agent": options.userAgent,
        Accept: "text/html,text/plain,application/xhtml+xml",
      },
    });
    if (![301, 302, 303, 307, 308].includes(result.status)) {
      return {
        status: result.status,
        location: result.location,
        contentType: result.contentType,
        body: result.body,
        finalUrl: url.href,
      };
    }
    if (!result.location || redirects === 3) {
      throw new Error("Source redirect limit reached or missing destination");
    }
    url = approvedSourceUrl(new URL(result.location, url).href, source);
  }
  throw new Error("Source redirect limit reached");
}
