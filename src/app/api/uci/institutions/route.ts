import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { fieldsOf } from "@/lib/uci/verification";
import { UCI_COUNTRIES_TTL_MS, uciCountriesCache } from "@/lib/uci/cache";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const ENGLISH_TEST_KEYS = [
  "ug_ielts", "pg_ielts", "ug_pte", "pg_pte", "ug_oietc", "pg_oietc",
  "ug_duolingo", "pg_duolingo", "toefl", "duolingo", "oietc", "pte", "ieltc", "ellt", "moi",
];

/**
 * GET /api/uci/institutions — searchable, filterable directory.
 * Query: q, country, type, priority, englishTest, scholarship, hasOfficialUrl, page, pageSize
 * Filtering runs on captured fields only; no value is inferred.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = sp.get("q")?.trim() ?? "";
  const country = sp.get("country")?.trim() ?? "";
  const type = sp.get("type")?.trim() ?? "";
  const priority = sp.get("priority") === "1";
  const englishTest = sp.get("englishTest")?.trim() ?? "";
  const scholarship = sp.get("scholarship") === "1";
  const hasOfficialUrl = sp.get("hasOfficialUrl") === "1";
  const page = Math.max(1, parseInt(sp.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(60, Math.max(6, parseInt(sp.get("pageSize") ?? "12", 10) || 12));

  const instWhere: Prisma.UciInstitutionWhereInput = {};
  if (q) instWhere.canonicalName = { contains: q };
  if (country) instWhere.country = country;
  if (type) instWhere.institutionType = type;
  if (priority) instWhere.priorityCohort = true;
  if (hasOfficialUrl) instWhere.officialWebsite = { not: null };

  // The english-test and scholarship filters are applied exactly in JS below
  // (they depend on the parsed field map). A cheap, deliberately broad SQL
  // pre-filter narrows the rows that have to be hydrated and summarised:
  // every institution the exact filter keeps stores the lower-cased search
  // text (an english-test key) or the word "scholarship" (a field key) in at
  // least one record's fieldsJson, so the pre-filter never removes a match.
  const recordPredicates: Prisma.UciRequirementRecordWhereInput[] = [];
  if (englishTest) recordPredicates.push({ fieldsJson: { contains: englishTest.toLowerCase() } });
  if (scholarship) recordPredicates.push({ fieldsJson: { contains: "scholarship" } });
  if (recordPredicates.length) instWhere.records = { some: { AND: recordPredicates } };

  const include = {
    _count: { select: { records: true, programmes: true } },
    records: { select: { id: true, fieldsJson: true, verificationStatus: true, context: true } },
  } as const;
  type InstitutionWithRecords = Prisma.UciInstitutionGetPayload<{ include: typeof include }>;
  function summarize(i: InstitutionWithRecords) {
    const statuses: Record<string, number> = {};
    let hasScholarship = false;
    const englishSeen = new Set<string>();
    for (const r of i.records) {
      statuses[r.verificationStatus] = (statuses[r.verificationStatus] ?? 0) + 1;
      const f = fieldsOf(r);
      if (Object.keys(f).some((k) => k.includes("scholarship"))) hasScholarship = true;
      for (const k of Object.keys(f)) {
        if (ENGLISH_TEST_KEYS.includes(k) && f[k]) englishSeen.add(k.split("_")[1]?.toUpperCase() ?? k.toUpperCase());
      }
    }
    return {
      id: i.id,
      canonicalName: i.canonicalName,
      country: i.country,
      institutionType: i.institutionType,
      priorityCohort: i.priorityCohort,
      officialWebsite: i.officialWebsite,
      recordCount: i._count.records,
      programmeCount: i._count.programmes,
      statuses,
      hasScholarship,
      englishTests: [...englishSeen].sort(),
    };
  }

  const orderBy: Prisma.UciInstitutionOrderByWithRelationInput[] = [
    { priorityCohort: "desc" }, { canonicalName: "asc" }, { id: "asc" },
  ];
  let total: number;
  let items: ReturnType<typeof summarize>[];
  if (!englishTest && !scholarship) {
    const [count, institutions] = await Promise.all([
      db.uciInstitution.count({ where: instWhere }),
      db.uciInstitution.findMany({ where: instWhere, orderBy, skip: (page - 1) * pageSize, take: pageSize, include }),
    ]);
    total = count;
    items = institutions.map(summarize);
  } else {
    // Requirement records store captured values as JSON text. Walk the
    // pre-filtered result in bounded batches, apply the exact filter to the
    // whole ordered result, then select the requested page. This works on
    // both SQLite and MariaDB without relying on JSON functions. A normalized
    // searchable projection would scale better still (follow-up).
    total = 0;
    items = [];
    const batchSize = 100;
    const start = (page - 1) * pageSize;
    for (let skip = 0; ; skip += batchSize) {
      const batch = await db.uciInstitution.findMany({ where: instWhere, orderBy, skip, take: batchSize, include });
      for (const institution of batch) {
        const item = summarize(institution);
        if (englishTest && !item.englishTests.some((t) => t.toLowerCase().includes(englishTest.toLowerCase()))) continue;
        if (scholarship && !item.hasScholarship) continue;
        if (total >= start && items.length < pageSize) items.push(item);
        total++;
      }
      if (batch.length < batchSize) break;
    }
  }

  const countries = await uciCountriesCache.get("countries", UCI_COUNTRIES_TTL_MS, async () => {
    const rows = await db.uciInstitution.findMany({
      select: { country: true },
      distinct: ["country"],
      orderBy: { country: "asc" },
    });
    return rows.map((c) => c.country);
  });

  return NextResponse.json({
    total,
    totalPages: Math.ceil(total / pageSize),
    page,
    pageSize,
    items,
    countries,
  });
}
