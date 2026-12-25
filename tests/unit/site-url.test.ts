import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SITE_URL,
  normalizeSiteUrl,
  resolveSiteUrl,
  siteUrlPath,
} from "@/lib/site-url";

/**
 * Canonical site URL resolution (Phase D).
 *
 * Every SEO surface (robots, sitemap, canonical links, JSON-LD, Open Graph,
 * llms.txt, security.txt) must derive its absolute self-referential URLs from
 * the validated environment configuration — never from a hardcoded host and
 * never from request headers (a spoofed Host header must not be able to
 * rewrite canonical URLs).
 */

async function withEnv(value: string | undefined, fn: () => void | Promise<void>): Promise<void> {
  const original = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    if (value === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = value;
    await fn();
  } finally {
    if (original === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = original;
  }
}

afterEach(() => {
  vi.resetModules();
  vi.unstubAllEnvs();
});

describe("resolveSiteUrl / normalizeSiteUrl", () => {
  it("defaults to the production origin when NEXT_PUBLIC_SITE_URL is unset", async () => {
    await withEnv(undefined, () => {
      expect(resolveSiteUrl()).toBe(DEFAULT_SITE_URL);
      expect(DEFAULT_SITE_URL).toBe("https://alaminn.info");
    });
  });

  it("honours the configured deployment origin (staging/preview)", async () => {
    expect(resolveSiteUrl("https://staging.alaminn.info")).toBe("https://staging.alaminn.info");
    await withEnv("https://preview-123.e2b.app", () => {
      expect(resolveSiteUrl()).toBe("https://preview-123.e2b.app");
    });
  });

  it("normalizes trailing slashes, query strings and fragments away", () => {
    expect(normalizeSiteUrl("https://alaminn.info/")).toBe("https://alaminn.info");
    expect(normalizeSiteUrl("https://alaminn.info///")).toBe("https://alaminn.info");
    expect(normalizeSiteUrl("https://alaminn.info/?utm_source=x#top")).toBe("https://alaminn.info");
    expect(normalizeSiteUrl("https://alaminn.info/base/path/")).toBe("https://alaminn.info/base/path");
  });

  it("lowercases the host through the URL parser", () => {
    expect(normalizeSiteUrl("https://ALAMINN.Info")).toBe("https://alaminn.info");
  });

  it("rejects invalid configuration loudly instead of emitting broken canonicals", () => {
    expect(() => normalizeSiteUrl("")).toThrow();
    expect(() => normalizeSiteUrl("   ")).toThrow();
    expect(() => normalizeSiteUrl("alaminn.info")).toThrow();
    expect(() => normalizeSiteUrl("ftp://alaminn.info")).toThrow(/http/);
    expect(() => normalizeSiteUrl("https://")).toThrow();
    expect(() => resolveSiteUrl("not a url at all")).toThrow();
  });

  it("accepts http origins (local integrations) as well as https", () => {
    expect(normalizeSiteUrl("http://127.0.0.1:3100")).toBe("http://127.0.0.1:3100");
  });
});

describe("siteUrlPath", () => {
  it("joins site-relative paths onto the resolved origin", () => {
    expect(siteUrlPath("/contact", "https://staging.alaminn.info")).toBe(
      "https://staging.alaminn.info/contact",
    );
    expect(siteUrlPath("/.well-known/security.txt")).toBe(`${DEFAULT_SITE_URL}/.well-known/security.txt`);
  });

  it("collapses the root path to the bare origin", () => {
    expect(siteUrlPath("/", "https://staging.alaminn.info")).toBe("https://staging.alaminn.info");
  });

  it("rejects paths that are not site-relative (must never emit relative URLs where absolute are required)", () => {
    expect(() => siteUrlPath("contact")).toThrow();
    expect(() => siteUrlPath("https://elsewhere.example/")).toThrow();
  });
});

describe("SEO consumers follow the configured origin", () => {
  it("robots.txt points sitemap and host at the configured origin", async () => {
    await withEnv("https://staging.alaminn.info", async () => {
      const { default: robots } = await import("@/app/robots");
      const result = robots();
      expect(result.sitemap).toBe("https://staging.alaminn.info/sitemap.xml");
      expect(result.host).toBe("https://staging.alaminn.info");
    });
  });

  it("security.txt Contact and Canonical follow the configured origin", async () => {
    await withEnv("https://staging.alaminn.info", async () => {
      const { GET } = await import("@/app/.well-known/security.txt/route");
      const response = await GET();
      const body = await response.text();
      expect(body).toContain("Contact: https://staging.alaminn.info/contact");
      expect(body).toContain("Canonical: https://staging.alaminn.info/.well-known/security.txt");
    });
  });

  it("ignores spoofed Host and X-Forwarded-Host headers for canonical URLs", async () => {
    await withEnv(undefined, async () => {
      const { GET } = await import("@/app/.well-known/security.txt/route");
      const request = new NextRequest("http://localhost/.well-known/security.txt", {
        headers: { host: "attacker.invalid", "x-forwarded-host": "attacker.invalid" },
      });
      const response = await GET(request);
      const body = await response.text();
      expect(body).toContain(`Contact: ${DEFAULT_SITE_URL}/contact`);
      expect(body).toContain(`Canonical: ${DEFAULT_SITE_URL}/.well-known/security.txt`);
      expect(body).not.toContain("attacker.invalid");
    });
  });

  it("page-metadata SITE_URL and share-image resolve per environment (module-load)", async () => {
    await withEnv("https://staging.alaminn.info", async () => {
      const metadata = await import("@/lib/seo/page-metadata");
      expect(metadata.SITE_URL).toBe("https://staging.alaminn.info");
      expect(metadata.DEFAULT_SHARE_IMAGE).toBe("https://staging.alaminn.info/brand/portrait.jpg");
    });
  });

  it("higher-study and english-learning SEO bases follow the configured origin", async () => {
    await withEnv("https://staging.alaminn.info", async () => {
      const hs = await import("@/lib/higher-study/seo");
      const el = await import("@/lib/english-learning/seo");
      expect(hs.HIGHER_STUDY_BASE_URL).toBe("https://staging.alaminn.info");
      expect(hs.HIGHER_STUDY_DEFAULT_OG_IMAGE).toBe("https://staging.alaminn.info/brand/portrait.jpg");
      expect(el.ENGLISH_LEARNING_BASE_URL).toBe("https://staging.alaminn.info");
    });
  });
});
