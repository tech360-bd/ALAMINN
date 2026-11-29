import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fail, ok, writeAudit } from "@/lib/admin-api-server";
import { DEFAULT_WEBSITE_COMMENT_POLICY, getWebsiteCommentPolicy, savePolicy, WEBSITE_COMMENTS_POLICY_KEY } from "@/lib/community/server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "website_comments.settings.manage");
  if (guard.denied) return guard.response;
  return ok(await getWebsiteCommentPolicy(), "Website comment policy loaded.");
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission(req, "website_comments.settings.manage");
  if (guard.denied) return guard.response;
  const body = await readBoundedJsonOrThrow(req, 64 * 1024).catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail("Invalid JSON.", ["invalid_json"], 400);
  const maxLength = Number(body.maxLength);
  const maxLinks = Number(body.maxLinks);
  const blockedWords = Array.isArray(body.blockedWords) ? body.blockedWords.filter((word): word is string => typeof word === "string").map((word) => word.trim().slice(0, 80)).filter(Boolean).slice(0, 100) : [];
  if (!Number.isInteger(maxLength) || maxLength < 50 || maxLength > 20000 || !Number.isInteger(maxLinks) || maxLinks < 0 || maxLinks > 20) return fail("Comment limits are outside supported bounds.", ["invalid_limits"], 400);
  const policy = {
    enabled: body.enabled === true,
    allowGuests: body.allowGuests === true,
    guestModerationRequired: body.guestModerationRequired === true,
    authenticatedModerationRequired: body.authenticatedModerationRequired === true,
    maxLength, maxLinks, blockedWords,
  } as typeof DEFAULT_WEBSITE_COMMENT_POLICY;
  await savePolicy(WEBSITE_COMMENTS_POLICY_KEY, policy);
  await writeAudit(guard.session, "website_comments.policy.updated", "Setting", WEBSITE_COMMENTS_POLICY_KEY, { enabled: policy.enabled, allowGuests: policy.allowGuests });
  return ok(policy, "Website comment policy saved.");
}
