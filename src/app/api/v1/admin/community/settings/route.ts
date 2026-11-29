import { readBoundedJsonOrThrow } from "@/lib/http/bounded-body";
import { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { writeAudit, ok, fail } from "@/lib/admin-api-server";
import { DEFAULT_COMMUNITY_POLICY, COMMUNITY_POLICY_KEY, getCommunityPolicy, savePolicy } from "@/lib/community/server";

export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "community.settings.manage");
  if (guard.denied) return guard.response;
  return ok(await getCommunityPolicy(), "Community policy loaded.");
}

export async function PUT(req: NextRequest) {
  const guard = await requirePermission(req, "community.settings.manage");
  if (guard.denied) return guard.response;
  const body = await readBoundedJsonOrThrow(req, 64 * 1024).catch(() => null) as Record<string, unknown> | null;
  if (!body) return fail("Invalid JSON.", ["invalid_json"], 400);
  const groupCreation = body.groupCreation;
  const defaultJoinPolicy = body.defaultJoinPolicy;
  const maxGroupsPerUser = Number(body.maxGroupsPerUser);
  const maxPostLength = Number(body.maxPostLength);
  const maxCommentLength = Number(body.maxCommentLength);
  const blockedWords = Array.isArray(body.blockedWords) ? body.blockedWords.filter((word): word is string => typeof word === "string").map((word) => word.trim().slice(0, 80)).filter(Boolean).slice(0, 100) : [];
  if (!["open", "moderator_only", "closed"].includes(String(groupCreation)) || !["open", "approval"].includes(String(defaultJoinPolicy))) return fail("Invalid group creation or join policy.", ["invalid_policy"], 400);
  if (!Number.isInteger(maxGroupsPerUser) || maxGroupsPerUser < 1 || maxGroupsPerUser > 100 || !Number.isInteger(maxPostLength) || maxPostLength < 100 || maxPostLength > 30000 || !Number.isInteger(maxCommentLength) || maxCommentLength < 100 || maxCommentLength > 10000) return fail("Policy limits are outside supported bounds.", ["invalid_limits"], 400);
  const policy = {
    groupCreation, defaultJoinPolicy,
    privateGroupsDiscoverable: body.privateGroupsDiscoverable === true,
    moderateNewPostsByDefault: body.moderateNewPostsByDefault === true,
    maxGroupsPerUser, maxPostLength, maxCommentLength, blockedWords,
  } as typeof DEFAULT_COMMUNITY_POLICY;
  await savePolicy(COMMUNITY_POLICY_KEY, policy);
  await writeAudit(guard.session, "community.policy.updated", "Setting", COMMUNITY_POLICY_KEY, { groupCreation, defaultJoinPolicy, maxGroupsPerUser });
  return ok(policy, "Community policy saved.");
}
