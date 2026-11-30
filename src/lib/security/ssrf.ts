/**
 * Canonical SSRF, IMDS, IPv4/IPv6/mapped-IPv6, DNS-pinning, and redirect guard.
 * -----------------------------------------------------------------------------
 * Shared across outbound webhooks, UCI source fetching, and integration connectors.
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const blockedV4 = new BlockList();
for (const [address, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // Cloud IMDS (169.254.169.254) & link-local
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(address, bits, "ipv4");
}

const globalUnicastV6 = new BlockList();
globalUnicastV6.addSubnet("2000::", 3, "ipv6");

const blockedV6 = new BlockList();
for (const [address, bits] of [
  ["::", 128],
  ["::1", 128],
  ["fc00::", 7], // Unique local (ULA)
  ["fe80::", 10], // Link-local
  ["fec0::", 10], // Deprecated site-local
  ["ff00::", 8], // Multicast
  ["100::", 64], // Discard-only
  ["2001::", 23], // IETF protocol assignments / Teredo
  ["2001:db8::", 32], // Documentation
  ["2002::", 16], // 6to4
  ["3fff::", 20], // Documentation
  ["64:ff9b::", 96], // NAT64 well-known prefix
  ["64:ff9b:1::", 48], // NAT64 local-use
] as const) {
  blockedV6.addSubnet(address, bits, "ipv6");
}

const DISALLOWED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "169.254.169.254",
  "fd00:ec2::254",
]);

/**
 * Extracts an embedded IPv4 address from IPv4-mapped or IPv4-compatible IPv6
 * literals (`::ffff:127.0.0.1`, `::ffff:7f00:1`, `0:0:0:0:0:ffff:a9fe:a9fe`).
 */
export function extractEmbeddedIpv4(rawV6: string): string | null {
  const normalized = rawV6.trim().toLowerCase().replace(/^\[|\]$/g, "");
  // Dotted-quad suffix: ::ffff:127.0.0.1
  const dottedMatch = normalized.match(/^(?:::ffff:|0{0,4}(?::0{0,4}){4}:ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dottedMatch && isIP(dottedMatch[1]) === 4) {
    return dottedMatch[1];
  }
  // Hex suffix: ::ffff:7f00:1 or ::ffff:a9fe:a9fe
  const hexMatch = normalized.match(/^(?:::ffff:|0{0,4}(?::0{0,4}){4}:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1], 16);
    const lo = Number.parseInt(hexMatch[2], 16);
    const candidate = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    if (isIP(candidate) === 4) return candidate;
  }
  return null;
}

/**
 * True iff `rawAddress` is a globally routable public unicast IPv4 or IPv6 address.
 */
export function isPublicIpAddress(rawAddress: string): boolean {
  const cleaned = rawAddress.trim().replace(/^\[|\]$/g, "").split("%")[0];
  const embeddedV4 = extractEmbeddedIpv4(cleaned);
  if (embeddedV4) {
    return !blockedV4.check(embeddedV4, "ipv4");
  }
  const family = isIP(cleaned);
  if (family === 4) {
    return !blockedV4.check(cleaned, "ipv4");
  }
  if (family === 6) {
    return globalUnicastV6.check(cleaned, "ipv6") && !blockedV6.check(cleaned, "ipv6");
  }
  return false;
}

export function isDisallowedHostname(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (DISALLOWED_HOSTNAMES.has(host)) return true;
  if (
    host.endsWith(".localhost") ||
    host.endsWith(".internal") ||
    host.endsWith(".local") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".svc") ||
    host.endsWith(".cluster.local")
  ) {
    return true;
  }
  // Numeric/hex/octal single-label IPv4 obfuscation (e.g., 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) return true;
  return false;
}

export interface SafeUrlValidationOptions {
  requireHttps?: boolean;
  allowLoopbackInDev?: boolean;
  resolveDns?: boolean;
  signal?: AbortSignal;
}

/**
 * Synchronous structural + IP literal SSRF validation.
 */
export function assertSafeOutboundUrlSync(
  rawUrl: string,
  options: Omit<SafeUrlValidationOptions, "resolveDns" | "signal"> = {},
): URL {
  const requireHttps = options.requireHttps ?? true;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid URL.");
  }

  if (parsed.username || parsed.password) {
    throw new Error("URLs must not embed credentials.");
  }

  if (requireHttps) {
    if (parsed.protocol !== "https:") {
      throw new Error("URL must use HTTPS.");
    }
  } else if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http:// or https:// URLs are allowed.");
  }

  const cleanHost = parsed.hostname.replace(/^\[|\]$/g, "");
  const isDevLoopbackAllowed =
    Boolean(options.allowLoopbackInDev) &&
    process.env.NODE_ENV !== "production" &&
    (cleanHost === "127.0.0.1" || cleanHost === "localhost" || cleanHost === "::1");

  if (!isDevLoopbackAllowed) {
    if (isDisallowedHostname(cleanHost)) {
      throw new Error("URL must not target loopback, internal, or cloud metadata hosts.");
    }
    if (isIP(cleanHost) !== 0 || extractEmbeddedIpv4(cleanHost) !== null) {
      if (!isPublicIpAddress(cleanHost)) {
        throw new Error("URL must not target loopback, link-local, or private IP addresses.");
      }
    }
  }

  return parsed;
}

/**
 * Asynchronous SSRF validation with DNS resolution check: verifies that every
 * resolved A/AAAA record for `hostname` is a public unicast IP address.
 */
export async function assertSafeOutboundUrl(
  rawUrl: string,
  options: SafeUrlValidationOptions = {},
): Promise<{ url: URL; pinnedAddress?: { address: string; family: 4 | 6 } }> {
  const url = assertSafeOutboundUrlSync(rawUrl, options);
  const cleanHost = url.hostname.replace(/^\[|\]$/g, "");

  if (options.resolveDns === false) {
    return { url };
  }

  const family = isIP(cleanHost);
  if (family === 4 || family === 6) {
    return { url, pinnedAddress: { address: cleanHost, family } };
  }

  const signal = options.signal ?? AbortSignal.timeout(5_000);
  signal.throwIfAborted();
  let onAbort: (() => void) | undefined;
  try {
    const records = await Promise.race([
      lookup(cleanHost, { all: true, verbatim: true }),
      new Promise<never>((_, reject) => {
        onAbort = () => reject(signal.reason ?? new Error("DNS resolution timed out"));
        signal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);

    if (!records.length || records.some((r) => !isPublicIpAddress(r.address))) {
      throw new Error("Hostname does not resolve exclusively to public IP addresses.");
    }
    const first = records[0];
    return {
      url,
      pinnedAddress: {
        address: first.address,
        family: first.family === 6 ? 6 : 4,
      },
    };
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}
