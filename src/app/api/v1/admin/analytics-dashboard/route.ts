import type { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { hasPermission } from "@/lib/rbac";
import { resolveDatabaseUrl } from "@/lib/database-url";
import { kitRead, kitOk } from "@/lib/kits/api";

export const dynamic = "force-dynamic";

type DailyRollupRow = {
  day: string;
  views: number | bigint | string;
  sessions: number | bigint | string;
};

async function queryDailyAnalyticsRollup(
  since: Date,
): Promise<{ rows: Map<string, { views: number; sessions: number }>; distinctSessions: number }> {
  try {
    const isMysql = /^mysql/i.test(resolveDatabaseUrl());
    const dailyRows = isMysql
      ? await db.$queryRaw<DailyRollupRow[]>`
          SELECT
            DATE_FORMAT(createdAt, '%Y-%m-%d') AS day,
            SUM(CASE WHEN eventName = 'page_view' THEN 1 ELSE 0 END) AS views,
            COUNT(DISTINCT sessionId) AS sessions
          FROM AnalyticsEvent
          WHERE createdAt >= ${since}
          GROUP BY DATE_FORMAT(createdAt, '%Y-%m-%d')
        `
      : await db.$queryRaw<DailyRollupRow[]>`
          SELECT
            CASE
              WHEN typeof(createdAt) = 'integer' THEN strftime('%Y-%m-%d', createdAt / 1000, 'unixepoch')
              ELSE SUBSTR(CAST(createdAt AS TEXT), 1, 10)
            END AS day,
            SUM(CASE WHEN eventName = 'page_view' THEN 1 ELSE 0 END) AS views,
            COUNT(DISTINCT sessionId) AS sessions
          FROM AnalyticsEvent
          WHERE createdAt >= ${since}
          GROUP BY 1
        `;

    const sessionCountRows = await db.$queryRaw<Array<{ cnt: number | bigint | string }>>`
      SELECT COUNT(DISTINCT sessionId) AS cnt
      FROM AnalyticsEvent
      WHERE createdAt >= ${since} AND sessionId IS NOT NULL
    `;

    const map = new Map<string, { views: number; sessions: number }>();
    for (const r of dailyRows ?? []) {
      if (!r.day) continue;
      map.set(String(r.day), {
        views: Number(r.views ?? 0),
        sessions: Number(r.sessions ?? 0),
      });
    }
    const distinctSessions = Number(sessionCountRows?.[0]?.cnt ?? 0);
    return { rows: map, distinctSessions };
  } catch (err) {
    console.error("[analytics-dashboard] daily rollup query failed:", err instanceof Error ? err.message : err);
    return { rows: new Map(), distinctSessions: 0 };
  }
}

export async function GET(req: NextRequest) {
  return kitRead(req, "dashboard.view", async (session) => {
    const rawDays = Number(new URL(req.url).searchParams.get("days"));
    const days = [7, 30, 90].includes(rawDays) ? rawDays : 30;
    const since = new Date(Date.now() - days * 86_400_000);
    const where = { createdAt: { gte: since } };

    const [
      rollup,
      viewsCount,
      byEvent,
      bySource,
      byPage,
      inquiries,
      meetings,
      subscribers,
      scheduled,
      failedEmails,
      openChats,
      health,
      automation,
      recentJobs,
    ] = await Promise.all([
      queryDailyAnalyticsRollup(since),
      db.analyticsEvent.count({ where: { ...where, eventName: "page_view" } }),
      db.analyticsEvent.groupBy({
        by: ["eventName"],
        where,
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 25,
      }),
      db.analyticsEvent.groupBy({
        by: ["utmSource"],
        where: { ...where, eventName: "page_view" },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 8,
      }),
      db.analyticsEvent.groupBy({
        by: ["page"],
        where: { ...where, eventName: "page_view" },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 8,
      }),
      db.inquiry.count({ where }),
      db.meetingRequest.count({ where }),
      db.newsletterSubscriber.count({ where: { status: "confirmed", consent: true } }),
      db.socialContent.count({ where: { status: "scheduled" } }),
      db.emailDelivery.count({ where: { status: "failed" } }),
      db.supportConversation.count({ where: { status: { not: "resolved" } } }),
      db.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
      db.socialAutomationState.findUnique({ where: { id: "global" } }),
      db.auditLog.findMany({
        where: { action: { startsWith: "cron." } },
        orderBy: { createdAt: "desc" },
        take: 5,
        select: { id: true, action: true, createdAt: true },
      }),
    ]);

    const chartStart = new Date();
    chartStart.setUTCHours(0, 0, 0, 0);
    chartStart.setUTCDate(chartStart.getUTCDate() - days + 1);
    const daily = Array.from({ length: days }, (_, i) => {
      const date = new Date(chartStart.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      const bucket = rollup.rows.get(date);
      return {
        date: date.slice(5),
        views: bucket?.views ?? 0,
        sessions: bucket?.sessions ?? 0,
      };
    });

    const canSeeSystem = hasPermission(session.role, "security_settings.view");
    return kitOk({
      days,
      truncated: false,
      kpis: {
        views: viewsCount,
        sessions: rollup.distinctSessions,
        inquiries,
        meetings,
        subscribers,
      },
      daily,
      byEvent: byEvent.map((e) => ({ name: e.eventName, count: e._count.id })),
      sources: bySource.map((e) => ({ name: e.utmSource || "Direct / unknown", count: e._count.id })),
      pages: byPage.map((e) => ({ name: e.page || "Unknown", count: e._count.id })),
      system: canSeeSystem
        ? {
            database: health,
            emailConfigured: env().emailConfigured,
            cronConfigured: !!process.env.CRON_SECRET,
            publishingEnabled: automation?.publishingEnabled || false,
            engagementEnabled: automation?.engagementEnabled || false,
            scheduled,
            failedEmails,
            openChats,
            uptimeSeconds: Math.round(process.uptime()),
            heapMb: Math.round(process.memoryUsage().heapUsed / 1_048_576),
            recentJobs,
          }
        : null,
    });
  });
}
