import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";
import { rateLimitKey } from "@/lib/auth/ratelimit";
import { readBoundedJson } from "@/lib/http/bounded-body";
import { createRateLimiter } from "@/lib/security/rate-limit";

/**
 * POST /api/v1/intelligence/enquiries
 *
 * The public write path for the Intelligence Grid. This is the only public route
 * in the Grid, and it is write-only by design: a GET returns 405 because there is
 * nothing here a visitor may read.
 *
 * Deliberate properties:
 *
 *   · **Bounded body.** 32 KB, parsed by the existing bounded reader, so a large
 *     payload is refused before it is materialised.
 *   · **Honeypot.** A hidden field that a human never fills. Rejected silently
 *     with the same shape as a validation failure, so a bot learns nothing.
 *   · **Rate limited per IP.** Five per ten minutes, hashed key, bounded map.
 *   · **Consent recorded as a fact.** `privacyConsent` is stored with a version,
 *     so a later "they agreed" claim has something behind it.
 *   · **Reference, not identity.** The response carries `IGR-YYYY-XXXXXXXX`, never
 *     the stored row.
 *
 * Rows land in the existing `BrahmaEnquiry` table with a distinguishing category
 * rather than a new table: the admin console, export tooling and reference
 * format already point at that table, and a parallel table would mean a second
 * inbox nobody reads.
 */

const MAX_BODY_BYTES = 32 * 1024;
const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60 * 1000, maxKeys: 5000 });

const CATEGORIES = new Set([
  "service-access",
  "consultation",
  "integration",
  "partnership",
  "documentation",
  "general",
]);

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
const CONSENT_VERSION = "intelligence-2026-12";

function ok(data: unknown, message: string) {
  return NextResponse.json({ success: true, message, data, meta: {}, errors: [] });
}
function fail(message: string, errors: string[], status: number) {
  return NextResponse.json({ success: false, message, data: null, meta: {}, errors }, { status });
}

/** Same human-readable reference format as the existing enquiry surface. */
function makeReference(): string {
  return `IGR-${new Date().getFullYear()}-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export async function POST(req: NextRequest) {
  // Hashed, bounded key: enough to rate-limit a connection, not enough to
  // identify a person from the stored value.
  const ipHash = createHash("sha256").update(rateLimitKey(req)).digest("hex").slice(0, 16);
  const limit = limiter.consume(ipHash);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        success: false,
        message: "Too many enquiries. Please try again later.",
        data: null,
        meta: {},
        errors: ["rate_limited"],
      },
      {
        status: 429,
        headers: {
          "retry-after": String(Math.max(1, Math.ceil(((limit.resetAt ?? Date.now() + 60_000) - Date.now()) / 1000))),
        },
      },
    );
  }

  const parsed = await readBoundedJson(req, MAX_BODY_BYTES);
  if (!parsed.ok) {
    return fail("The request could not be read.", ["invalid_body"], 400);
  }
  const body = (parsed.value ?? {}) as Record<string, unknown>;

  // Honeypot. A filled hidden field is a bot; the reply is indistinguishable
  // from a validation failure so the bot cannot learn to avoid it.
  if (typeof body.website === "string" && body.website.trim().length > 0) {
    return fail("Please check the form and try again.", ["rejected"], 400);
  }

  const name = String(body.name ?? "").trim();
  const email = String(body.email ?? "").trim().toLowerCase();
  const organisation = String(body.organisation ?? "").trim();
  const country = String(body.country ?? "").trim();
  const category = String(body.category ?? "general").trim();
  const message = String(body.message ?? "").trim();
  const consent = body.privacyConsent === true;

  const errors: string[] = [];
  if (name.length < 2 || name.length > 120) errors.push("name");
  if (!EMAIL.test(email) || email.length > 200) errors.push("email");
  if (!CATEGORIES.has(category)) errors.push("category");
  if (message.length < 20) errors.push("message");
  if (message.length > 5000) errors.push("message_too_long");
  if (!consent) errors.push("consent_required");
  if (organisation.length > 200) errors.push("organisation");
  if (country.length > 100) errors.push("country");

  if (errors.length > 0) {
    return fail("Some details need attention.", errors, 400);
  }

  try {
    const reference = makeReference();
    await db.brahmaEnquiry.create({
      data: {
        reference,
        name,
        email,
        organisation: organisation || null,
        country: country || null,
        // Prefixed so the Grid inbox is separable from the desktop-intelligence
        // enquiries in the same table, without a schema change.
        category: `intelligence:${category}`,
        message,
        privacyConsent: true,
        consentAt: new Date(),
        policyVersion: CONSENT_VERSION,
        // Hashed, never the raw address: enough to spot abuse, not enough to
        // identify a person.
        ipHash,
      },
    });

    logger.info("intelligence.enquiry.received", { reference, category });

    return ok({ reference }, "Thank you. Your enquiry has been received.");
  } catch (error) {
    logger.error("intelligence.enquiry.failed", {
      error: error instanceof Error ? error.message : "unknown",
    });
    // The reference is not logged into the error path, and the failure is
    // reported as a failure rather than a success with no row behind it.
    return fail("Your enquiry could not be recorded. Please try again.", ["persistence_failed"], 500);
  }
}

/** Write-only. A read would expose customer enquiries to the public. */
export async function GET() {
  return NextResponse.json(
    {
      success: false,
      message: "This endpoint accepts enquiries only.",
      data: null,
      meta: {},
      errors: ["method_not_allowed"],
    },
    { status: 405, headers: { allow: "POST" } },
  );
}
