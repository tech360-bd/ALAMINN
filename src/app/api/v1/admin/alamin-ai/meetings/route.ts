import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/lib/auth";
import { checkAdminRateLimit, ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { readBoundedFormData } from "@/lib/http/bounded-body";
import {
  deleteMeetingSession,
  getMeetingById,
  ingestAndAnalyzeMeeting,
  listMeetings,
  startMeetingCapture,
  stopMeetingCapture,
} from "@/lib/personal-intelligence/meeting-intelligence";

export const dynamic = "force-dynamic";

const MAX_MEETING_AUDIO_BYTES = 12 * 1024 * 1024; // 12 MB per upload chunk

const StartSchema = z.object({
  action: z.literal("start"),
  title: z.string().trim().min(1).max(240),
  consentVerified: z.boolean(),
  consentNote: z.string().trim().min(1).max(500),
  captureSource: z
    .enum(["web_browser", "mobile_companion", "laptop_companion", "uploaded_audio"])
    .optional(),
  languageHint: z.enum(["bn", "en", "bn-en"]).optional(),
  retentionPolicy: z.enum(["transcript_only_90d", "30d", "365d", "indefinite"]).optional(),
  accessScope: z.enum(["owner_only", "approved_mcp"]).optional(),
  linkedProjectId: z.string().max(191).nullable().optional(),
  linkedContactId: z.string().max(191).nullable().optional(),
});

const StopSchema = z.object({
  action: z.literal("stop"),
  meetingId: z.string().trim().min(1).max(191),
});

const AnalyzeTranscriptSchema = z.object({
  action: z.literal("analyze"),
  meetingId: z.string().trim().min(1).max(191),
  transcriptText: z.string().max(80_000).optional(),
  segmentsInput: z
    .array(
      z.object({
        speakerLabel: z.string().max(80).optional(),
        language: z.enum(["bn", "en", "mixed"]).optional(),
        startMs: z.number().int().min(0).optional(),
        endMs: z.number().int().min(0).optional(),
        text: z.string().trim().min(1).max(4_000),
      })
    )
    .max(200)
    .optional(),
});

export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.view");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  const q = url.searchParams.get("q")?.trim();

  if (id) {
    const meeting = await getMeetingById({ userId: guard.session.userId, meetingId: id });
    if (!meeting) return fail("Meeting session not found.", ["not_found"], 404);
    return ok({ meeting }, "Meeting loaded.");
  }

  const meetings = await listMeetings({
    userId: guard.session.userId,
    query: q || undefined,
    limit: 40,
  });
  return ok({ meetings }, "Meetings loaded.");
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.create");
  if (guard.denied) return guard.response;

  const rl = checkAdminRateLimit(`pi-meetings:${guard.session.userId}`, 25, 60_000);
  if (!rl.allowed) return fail("Rate limit exceeded.", ["rate_limited"], 429);

  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const formRes = await readBoundedFormData(req, MAX_MEETING_AUDIO_BYTES + 65_536);
    if (!formRes.ok) return fail("Invalid or oversized audio upload.", [formRes.code], formRes.status);
    const form = formRes.value;

    const meetingId = String(form.get("meetingId") || "").trim();
    const allowExternalStt = String(form.get("allowExternalStt") || "") === "true";
    const file = form.get("file");

    if (!meetingId || !(file instanceof Blob) || file.size === 0) {
      return fail("Provide `meetingId` and non-empty audio `file`.", ["invalid_upload"], 400);
    }

    try {
      const outcome = await ingestAndAnalyzeMeeting({
        userId: guard.session.userId,
        meetingId,
        audioBlob: file,
        audioFilename: (file as File).name || "meeting-audio.webm",
        allowExternalStt,
      });
      await writeAudit(guard.session, "meeting.transcribe_audio", "MeetingSession", meetingId, {
        provider: outcome.transcriptionProvider,
        commitmentsExtracted: outcome.createdCommitmentIds.length,
      });
      return ok(outcome, "Meeting audio transcribed and analyzed (raw audio discarded).");
    } catch (e) {
      const code = (e as { code?: string })?.code || "transcription_failed";
      return fail(
        e instanceof Error ? e.message : "Meeting audio processing failed.",
        [code],
        code === "CONSENT_REQUIRED" || code === "EXTERNAL_STT_NOT_AUTHORIZED" ? 403 : 502
      );
    }
  }

  const raw = await readJson<Record<string, unknown>>(req);
  if (!raw || typeof raw.action !== "string") {
    return fail("Expected `action` ('start' | 'stop' | 'analyze').", ["missing_action"], 400);
  }

  if (raw.action === "start") {
    const parsed = StartSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message || "Invalid meeting start request.",
        ["invalid_start"],
        400
      );
    }
    try {
      const meeting = await startMeetingCapture({
        userId: guard.session.userId,
        ...parsed.data,
      });
      await writeAudit(guard.session, "meeting.start", "MeetingSession", meeting.id, {
        consentVerified: meeting.consentVerified,
        captureSource: meeting.captureSource,
      });
      return ok({ meeting }, "Meeting recording started with verified consent.", {}, 201);
    } catch (e) {
      const code = (e as { code?: string })?.code || "consent_error";
      return fail(e instanceof Error ? e.message : "Unable to start meeting.", [code], 400);
    }
  }

  if (raw.action === "stop") {
    const parsed = StopSchema.safeParse(raw);
    if (!parsed.success) return fail("Invalid stop payload.", ["invalid_stop"], 400);

    const stopped = await stopMeetingCapture({
      userId: guard.session.userId,
      meetingId: parsed.data.meetingId,
    });
    if (!stopped) return fail("Meeting session not found.", ["not_found"], 404);

    await writeAudit(guard.session, "meeting.stop", "MeetingSession", stopped.id, {
      durationSec: stopped.durationSec,
    });
    return ok({ meeting: stopped }, "Meeting capture stopped.");
  }

  if (raw.action === "analyze") {
    const parsed = AnalyzeTranscriptSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(
        parsed.error.issues[0]?.message || "Invalid transcript payload.",
        ["invalid_analyze"],
        400
      );
    }
    try {
      const outcome = await ingestAndAnalyzeMeeting({
        userId: guard.session.userId,
        meetingId: parsed.data.meetingId,
        transcriptText: parsed.data.transcriptText,
        segmentsInput: parsed.data.segmentsInput,
      });
      await writeAudit(guard.session, "meeting.analyze", "MeetingSession", outcome.meeting.id, {
        segments: outcome.meeting.segments?.length ?? 0,
        commitmentsExtracted: outcome.createdCommitmentIds.length,
      });
      return ok(outcome, "Meeting transcript analyzed with source provenance.");
    } catch (e) {
      const code = (e as { code?: string })?.code || "analyze_failed";
      return fail(e instanceof Error ? e.message : "Failed to analyze transcript.", [code], 400);
    }
  }

  return fail(`Unsupported meeting action: ${raw.action}`, ["unknown_action"], 400);
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission(req, "ai_tasks.delete");
  if (guard.denied) return guard.response;

  const url = new URL(req.url);
  const id = url.searchParams.get("id")?.trim();
  const hardDelete = url.searchParams.get("hard") === "1";
  if (!id) return fail("Missing `id` query parameter.", ["missing_id"], 400);

  const deleted = await deleteMeetingSession({
    userId: guard.session.userId,
    meetingId: id,
    hardDelete,
  });
  if (!deleted) return fail("Meeting session not found.", ["not_found"], 404);

  await writeAudit(guard.session, "meeting.delete", "MeetingSession", id, { hardDelete });
  return ok({ deleted: true }, "Meeting record deleted.");
}
