/**
 * Seed the Intelligence Grid.
 *
 * Idempotent and additive: running it twice changes nothing, and it never
 * overwrites a row an operator has since edited. That matters because the
 * capability matrix holds *observations* — a reseed that reset a passing test to
 * NOT_CONFIGURED would destroy evidence, and one that reset a block would
 * unblock something.
 *
 * What it creates:
 *   · the ten capability rows, all starting at NOT_CONFIGURED
 *   · the sandbox policy row, starting at the detected (usually unavailable) state
 *   · nothing else. Providers, tasks, skills and integrations are created by
 *     use, not by seeding, because a seeded provider would be a provider that
 *     looks configured without a credential.
 *
 * Usage: npx tsx scripts/seed-intelligence-grid.ts
 */

import { db } from "../src/lib/db";
import { detectSandbox } from "../src/lib/grid/sandbox";
import { CAPABILITY_PROVIDER_MAP } from "../src/lib/grid/provider-registry";
import { FREE_PROVIDER_MAP } from "../src/lib/ai/free-providers";

/** The ten multimodal capabilities the platform is designed around. */
const CAPABILITIES = [
  {
    key: "text-generation",
    label: "Text intelligence",
    category: "Language",
    description: "Drafting, analysis and reasoning over text supplied by an operator.",
  },
  {
    key: "tool-calling",
    label: "Tool-augmented reasoning",
    category: "Language",
    description: "A model selecting and invoking registered tools within its permission set.",
  },
  {
    key: "embeddings",
    label: "Semantic retrieval",
    category: "Knowledge",
    description: "Vector representations for searching the knowledge collections.",
  },
  {
    key: "speech-to-text",
    label: "Audio transcription",
    category: "Audio",
    description: "Converting recorded speech to text.",
  },
  {
    key: "image-generation",
    label: "Image generation",
    category: "Image",
    description: "Producing an image from a written description.",
  },
  {
    key: "image-understanding",
    label: "Image understanding",
    category: "Image",
    description: "Describing or extracting structure from a supplied image.",
  },
  {
    key: "document-understanding",
    label: "Document understanding",
    category: "Document",
    description: "Extracting structured facts from PDF and office documents.",
  },
  {
    key: "video-analysis",
    label: "Video analysis",
    category: "Video",
    description: "Describing or indexing the contents of a video segment.",
  },
  {
    key: "speech-generation",
    label: "Speech generation",
    category: "Audio",
    description: "Producing spoken audio from text.",
  },
  {
    key: "browser-research",
    label: "Browser research",
    category: "Web",
    description: "Fetching and reading allowlisted web sources.",
  },
] as const;

async function main() {
  let capabilitiesCreated = 0;
  let capabilitiesSkipped = 0;

  for (const capability of CAPABILITIES) {
    const mapping = CAPABILITY_PROVIDER_MAP.find((m) => m.key === capability.key);
    // The preferred provider id, if the capability has one. It is recorded so the
    // console can name what *would* serve the capability; it does not mean that
    // provider is configured. Status is derived from configuration, not from this.
    const providerId = mapping?.providerIds[0] ?? null;

    if (providerId && !FREE_PROVIDER_MAP[providerId]) {
      // A mapping that names a provider the router does not know would be a
      // latent bug; fail loudly at seed time rather than silently at run time.
      throw new Error(`Capability ${capability.key} maps to unknown provider ${providerId}`);
    }

    const existing = await db.gridCapability.findUnique({ where: { key: capability.key } });
    if (existing) {
      capabilitiesSkipped += 1;
      continue;
    }

    await db.gridCapability.create({
      data: {
        key: capability.key,
        label: capability.label,
        category: capability.category,
        description: capability.description,
        providerId,
        // Starts NOT_CONFIGURED even when a provider is mapped: a mapping is not
        // a credential. The first real check or test moves it.
        status: "NOT_CONFIGURED",
        statusNote: providerId
          ? `Mapped to the ${providerId} adapter, but no credential has been observed.`
          : "No adapter in the current provider set offers this capability.",
        publiclyListed: true,
      },
    });
    capabilitiesCreated += 1;
  }

  // Sandbox: record what the host actually says, once.
  const sandbox = detectSandbox();
  const existingPolicy = await db.gridSandboxPolicy.findUnique({ where: { name: "default" } });
  if (!existingPolicy) {
    await db.gridSandboxPolicy.create({
      data: {
        name: "default",
        kind: sandbox.kind,
        // Deliberately the observed value. On a host without container isolation
        // this is false, and code execution stays disabled.
        available: sandbox.available,
        cpuLimit: sandbox.limits.cpu ? "512 shares" : null,
        memoryLimitMb: sandbox.limits.memory ? 512 : null,
        timeoutSec: 60,
        allowedEgress: "[]",
        mounts: "[]",
        checkedAt: new Date(),
        note: sandbox.available
          ? `Detected ${sandbox.kind}. Evidence: ${sandbox.evidence}.`
          : `Not available. Evidence: ${sandbox.evidence}. Missing: ${sandbox.missing.join("; ")}.`,
      },
    });
    console.log(`Sandbox policy recorded: ${sandbox.kind}, available=${sandbox.available}`);
  }

  console.log(`Capabilities: ${capabilitiesCreated} created, ${capabilitiesSkipped} already present.`);

  const counts = await db.gridCapability.groupBy({ by: ["status"], _count: { _all: true } });
  for (const row of counts) {
    console.log(`  ${row.status}: ${row._count._all}`);
  }
}

main()
  .catch((error) => {
    console.error("Seeding failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(() => {
    void db.$disconnect();
  });
