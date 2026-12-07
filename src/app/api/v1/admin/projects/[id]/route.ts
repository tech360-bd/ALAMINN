import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { serverErrorId } from "@/lib/http/safe-error";
import { parseProjectUpdate } from "@/lib/projects/admin";

export const dynamic = "force-dynamic";

interface RouteCtx { params: Promise<{ id: string }> }

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "projects.view");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const item = await db.project.findUnique({ where: { id } });
  if (!item) return fail("Project not found.", ["not_found"], 404);
  return ok(item);
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "projects.update");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body) return fail("Invalid JSON body.");
  const parsed = parseProjectUpdate(body as Record<string, unknown>);
  if (!parsed.ok) return fail(parsed.error, parsed.fields);
  if (Object.keys(parsed.data).length === 0) {
    return fail("Nothing to change.", ["empty"], 400);
  }
  try {
    const updated = await db.project.update({
      where: { id },
      data: parsed.data as Prisma.ProjectUncheckedUpdateInput,
    });
    await writeAudit(guard.session, "project.update", "Project", id);
    return ok(updated, "Project updated.");
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return fail("A project with this slug already exists.", ["slug"], 409);
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") {
      return fail("Project not found.", ["not_found"], 404);
    }
    return fail("Failed to update project.", [serverErrorId(e, "v1/admin/projects/[id]")], 500);
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const guard = await requirePermission(req, "projects.delete");
  if (guard.denied) return guard.response;
  const { id } = await ctx.params;
  try {
    await db.project.delete({ where: { id } });
    await writeAudit(guard.session, "project.delete", "Project", id);
    return NextResponse.json({ success: true, message: "Project deleted.", data: null, meta: {}, errors: [] });
  } catch (e) {
    return fail("Failed to delete project.", [serverErrorId(e, "v1/admin/projects/[id]")], 500);
  }
}
