import { generateLlmsFullTxt } from "@/lib/aeo/llms-full";

export const dynamic = "force-dynamic";

/**
 * GET /llms-full.txt — the site's public content in one plain-text file
 * for LLM and answer-engine consumption, generated live from the database
 * and bounded by a size budget (the file says what it left out).
 *
 * A database failure answers 503: a partial file would look complete.
 */
export async function GET() {
  try {
    const { body } = await generateLlmsFullTxt();
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=3600, s-maxage=3600",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    console.error(
      "[llms-full.txt] generation failed",
      error instanceof Error ? error.message : "unknown",
    );
    return new Response(
      "# ALAMINN — full content\n\nThe catalog is temporarily unavailable; retry later.\n",
      {
        status: 503,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
          "retry-after": "300",
        },
      },
    );
  }
}
