import { db } from "@/lib/db";
import {
  CANONICAL_AGENT_ID,
  CANONICAL_AGENT_NAME,
  CANONICAL_AGENT_SLUG,
} from "./capabilities";

/** Create/retrieve the one server-configured Agent identity; no client identity is accepted. */
export async function ensureCanonicalAgentIdentity() {
  const identity = await db.agentIdentity.upsert({
    where: { id: CANONICAL_AGENT_ID },
    create: {
      id: CANONICAL_AGENT_ID,
      slug: CANONICAL_AGENT_SLUG,
      displayName: CANONICAL_AGENT_NAME,
      status: "active",
    },
    // Do not silently re-enable or rewrite an operator-disabled identity.
    update: {},
  });
  if (identity.slug !== CANONICAL_AGENT_SLUG || identity.status !== "active") {
    throw new Error("canonical_agent_unavailable");
  }
  return identity;
}
