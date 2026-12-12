export const dynamic = "force-dynamic";

/**
 * GET /.well-known/security.txt — vulnerability disclosure (RFC 9116).
 * Contact points at the public contact page; never publish personal emails here.
 */
export async function GET() {
  const expires = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const body = [
    "Contact: https://alaminn.info/contact",
    `Expires: ${expires}`,
    "Preferred-Languages: en, bn",
    "Canonical: https://alaminn.info/.well-known/security.txt",
    "",
  ].join("\n");
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=86400",
    },
  });
}
