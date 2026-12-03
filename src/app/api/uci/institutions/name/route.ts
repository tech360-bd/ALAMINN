import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/uci/institutions/name?name=... — full institution detail:
 * every requirement record with provenance + programmes + verification events.
 * Unknown fields are simply absent — never fabricated.
 */
/** Hard caps so one request can never load an unbounded result set. */
const MAX_RECORDS = 500;
const MAX_PROGRAMMES = 400;
const MAX_EVENTS = 100;

export async function GET(req: NextRequest) {
  const name = req.nextUrl.searchParams.get("name")?.trim();
  if (!name) return NextResponse.json({ error: "name is required" }, { status: 400 });
  if (name.length > 191) return NextResponse.json({ error: "name is too long" }, { status: 400 });

  const inst = await db.uciInstitution.findFirst({
    where: { canonicalName: name },
    include: {
      records: { orderBy: [{ context: "asc" }, { sheet: "asc" }, { rowNumber: "asc" }], take: MAX_RECORDS },
      programmes: { orderBy: { programName: "asc" }, take: MAX_PROGRAMMES },
    },
  });
  if (!inst) return NextResponse.json({ error: "not found" }, { status: 404 });

  const events = await db.uciVerificationEvent.findMany({
    where: { recordId: { in: inst.records.map((r) => r.id) } },
    orderBy: { createdAt: "desc" },
    take: MAX_EVENTS,
  });

  return NextResponse.json({
    institution: {
      id: inst.id,
      canonicalName: inst.canonicalName,
      asWritten: JSON.parse(inst.asWritten || "[]"),
      country: inst.country,
      cities: JSON.parse(inst.cityNotes || "[]"),
      institutionType: inst.institutionType,
      priorityCohort: inst.priorityCohort,
      officialWebsite: inst.officialWebsite,
      status: inst.status,
    },
    records: inst.records,
    programmes: inst.programmes,
    events,
    truncated: {
      records: inst.records.length === MAX_RECORDS,
      programmes: inst.programmes.length === MAX_PROGRAMMES,
      events: events.length === MAX_EVENTS,
    },
  });
}
