import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth, hashPassword } from "@/lib/auth";
import { ok, fail, readJson, writeAudit } from "@/lib/admin-api-server";
import { hasPermission, normalizeRole, ROLE_RANK, type UserRole } from "@/lib/rbac";
import { validatePassword } from "@/lib/auth/password-policy";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

const VALID_USER_STATUSES = new Set(["active", "suspended", "inactive"]);

interface RouteCtx {
  params: Promise<{ id: string }>;
}

function forbidden(message: string, code: string) {
  return fail(message, [code], 403);
}

/**
 * Ensures at least one active OWNER and at least one active top-tier admin
 * (`OWNER` or `SUPER_ADMIN`) remain when demoting, suspending, or deleting.
 */
async function assertNotLastPrivilegedAdmin(
  tx: { user: { count: typeof db.user.count } },
  target: { id: string; role: string; status: string },
): Promise<{ ok: true } | { ok: false; message: string; code: string }> {
  if (target.status !== "active") return { ok: true };
  if (target.role !== "OWNER" && target.role !== "SUPER_ADMIN") return { ok: true };

  if (target.role === "OWNER") {
    const remainingOwners = await tx.user.count({
      where: {
        role: "OWNER",
        status: "active",
        id: { not: target.id },
      },
    });
    if (remainingOwners === 0) {
      return {
        ok: false,
        message: "Cannot remove, suspend, or demote the last active OWNER account.",
        code: "last_active_owner",
      };
    }
  }

  const remainingTopAdmins = await tx.user.count({
    where: {
      role: { in: ["OWNER", "SUPER_ADMIN"] },
      status: "active",
      id: { not: target.id },
    },
  });
  if (remainingTopAdmins === 0) {
    return {
      ok: false,
      message: "Cannot remove, suspend, or demote the last active SUPER_ADMIN/OWNER account.",
      code: "last_active_super_admin",
    };
  }

  return { ok: true };
}

export async function GET(req: NextRequest, ctx: RouteCtx) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!hasPermission(auth.user.role, "users.view")) {
    return forbidden("Insufficient permissions.", "forbidden");
  }
  const { id } = await ctx.params;
  const item = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      status: true,
      lastLoginAt: true,
      createdAt: true,
      updatedAt: true,
    },
  });
  if (!item) return fail("User not found.", ["not_found"], 404);
  return ok(item);
}

export async function PUT(req: NextRequest, ctx: RouteCtx) {
  // Authenticate BEFORE reading request body.
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  const session = auth.user;

  if (!hasPermission(session.role, "users.update") && !hasPermission(session.role, "users.role_assign")) {
    return forbidden("Insufficient permissions.", "forbidden");
  }

  const { id } = await ctx.params;
  const body = await readJson(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Invalid JSON body.", ["invalid_json"], 400);
  }
  const b = body as Record<string, unknown>;

  // Role change requires `users.role_assign`, rank ceiling, and last-owner protection
  if (b.role !== undefined) {
    if (!hasPermission(session.role, "users.role_assign")) {
      return forbidden("Insufficient permissions.", "forbidden");
    }
    if (Object.keys(b).some((key) => key !== "role")) {
      return fail("Role changes must be submitted separately.", ["mixed_role_update"], 400);
    }
    if (typeof b.role !== "string") {
      return fail("role must be a string.", ["invalid_field_type"], 400);
    }
    const normalizedRole = normalizeRole(b.role);
    if (!normalizedRole) return fail("Invalid role.", ["invalid_role"], 400);

    if (ROLE_RANK[normalizedRole] > ROLE_RANK[session.role]) {
      return forbidden(
        `Cannot assign role ${normalizedRole} above your own role (${session.role}).`,
        "role_escalation_denied",
      );
    }

    try {
      const outcome = await db.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id },
          select: { id: true, role: true, status: true },
        });
        if (!target) return { ok: false as const, status: 404 as const, message: "User not found.", code: "not_found" };

        const targetRole = normalizeRole(target.role) ?? ("VIEWER" as UserRole);
        if (ROLE_RANK[targetRole] > ROLE_RANK[session.role]) {
          return {
            ok: false as const,
            status: 403 as const,
            message: "Cannot modify a user with higher authority than your own.",
            code: "insufficient_role_rank",
          };
        }

        if (normalizedRole !== "OWNER" && normalizedRole !== "SUPER_ADMIN") {
          const guardResult = await assertNotLastPrivilegedAdmin(tx, target);
          if (!guardResult.ok) return { ok: false as const, status: 409 as const, message: guardResult.message, code: guardResult.code };
        } else if (target.role === "OWNER" && normalizedRole !== "OWNER") {
          const guardResult = await assertNotLastPrivilegedAdmin(tx, target);
          if (!guardResult.ok) return { ok: false as const, status: 409 as const, message: guardResult.message, code: guardResult.code };
        }

        const updated = await tx.user.update({
          where: { id },
          data: {
            role: normalizedRole,
            sessionVersion: { increment: 1 },
          },
          select: { id: true, email: true, name: true, role: true, status: true },
        });
        await tx.adminSession.deleteMany({ where: { userId: id } });
        return { ok: true as const, updated, previousRole: target.role };
      });

      if (!outcome.ok) {
        return fail(outcome.message, [outcome.code], outcome.status);
      }

      await writeAudit(session, "user.role_change", "User", id, {
        previousRole: outcome.previousRole,
        newRole: normalizedRole,
      });
      return ok(outcome.updated, "User role updated.");
    } catch (e) {
      return fail("Failed to update user role.", [serverErrorId(e, "v1/admin/users/[id]")], 500);
    }
  }

  // Non-role updates require `users.update`
  if (!hasPermission(session.role, "users.update")) {
    return forbidden("Insufficient permissions.", "forbidden");
  }

  if (b.name !== undefined && typeof b.name !== "string") {
    return fail("name must be a string.", ["invalid_field_type"], 400);
  }
  if (b.email !== undefined && typeof b.email !== "string") {
    return fail("email must be a string.", ["invalid_field_type"], 400);
  }
  if (b.status !== undefined && (typeof b.status !== "string" || !VALID_USER_STATUSES.has(b.status))) {
    return fail("Invalid status. Allowed: active, suspended, inactive.", ["invalid_status"], 400);
  }
  if (b.password !== undefined) {
    if (typeof b.password !== "string") {
      return fail("password must be a string.", ["invalid_field_type"], 400);
    }
    const passwordError = validatePassword(b.password);
    if (passwordError) return fail(passwordError.message, [passwordError.code], 422);
  }
  if (typeof b.email === "string" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim())) {
    return fail("A valid email address is required.", ["invalid_email"], 400);
  }

  try {
    const passwordHash = typeof b.password === "string" ? await hashPassword(b.password) : undefined;
    const nextStatus = typeof b.status === "string" ? b.status : undefined;
    const nextEmail = typeof b.email === "string" ? b.email.trim().toLowerCase() : undefined;

    const outcome = await db.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id },
        select: { id: true, role: true, status: true, email: true },
      });
      if (!target) return { ok: false as const, status: 404 as const, message: "User not found.", code: "not_found" };

      const targetRole = normalizeRole(target.role) ?? ("VIEWER" as UserRole);
      if (ROLE_RANK[targetRole] > ROLE_RANK[session.role]) {
        return {
          ok: false as const,
          status: 403 as const,
          message: "Cannot modify a user with higher authority than your own.",
          code: "insufficient_role_rank",
        };
      }

      if (nextStatus !== undefined && nextStatus !== "active") {
        const guardResult = await assertNotLastPrivilegedAdmin(tx, target);
        if (!guardResult.ok) return { ok: false as const, status: 409 as const, message: guardResult.message, code: guardResult.code };
      }

      const emailChanged = nextEmail !== undefined && nextEmail !== target.email;
      const shouldRevokeSessions =
        passwordHash !== undefined ||
        emailChanged ||
        (nextStatus !== undefined && nextStatus !== "active");

      const user = await tx.user.update({
        where: { id },
        data: {
          ...(typeof b.name === "string" ? { name: b.name.trim() } : {}),
          ...(nextStatus !== undefined ? { status: nextStatus } : {}),
          ...(nextEmail !== undefined ? { email: nextEmail } : {}),
          ...(passwordHash !== undefined
            ? {
                passwordHash,
                passwordChangedAt: new Date(),
                passwordResetToken: null,
                passwordResetExpiresAt: null,
              }
            : emailChanged
              ? {
                  passwordResetToken: null,
                  passwordResetExpiresAt: null,
                }
              : {}),
          ...(shouldRevokeSessions ? { sessionVersion: { increment: 1 } } : {}),
        },
        select: { id: true, email: true, name: true, role: true, status: true },
      });

      if (shouldRevokeSessions) {
        await tx.adminSession.deleteMany({ where: { userId: id } });
      }
      return { ok: true as const, user };
    });

    if (!outcome.ok) {
      return fail(outcome.message, [outcome.code], outcome.status);
    }

    await writeAudit(session, "user.update", "User", id, { fields: Object.keys(b) });
    return ok(outcome.user, "User updated.");
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "P2002") {
      return fail("An account with that email already exists.", ["email_conflict"], 409);
    }
    return fail("Failed to update user.", [serverErrorId(e, "v1/admin/users/[id]")], 500);
  }
}

export async function DELETE(req: NextRequest, ctx: RouteCtx) {
  const auth = await requireAuth(req);
  if (!auth.user) return auth.error;
  if (!hasPermission(auth.user.role, "users.delete")) {
    return forbidden("Insufficient permissions.", "forbidden");
  }

  const { id } = await ctx.params;
  if (id === auth.user.userId) {
    return fail("You cannot delete your own account.", ["self_delete"], 400);
  }

  const target = await db.user.findUnique({
    where: { id },
    select: { id: true, role: true, status: true },
  });
  if (!target) return fail("User not found.", ["not_found"], 404);

  const targetRole = normalizeRole(target.role) ?? ("VIEWER" as UserRole);
  if (ROLE_RANK[targetRole] > ROLE_RANK[auth.user.role]) {
    return forbidden("Cannot delete a user with higher authority than your own.", "insufficient_role_rank");
  }

  try {
    const outcome = await db.$transaction(async (tx) => {
      const guardResult = await assertNotLastPrivilegedAdmin(tx, target);
      if (!guardResult.ok) return guardResult;
      await tx.adminSession.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
      return { ok: true as const };
    });

    if (!outcome.ok) {
      return fail(outcome.message, [outcome.code], 409);
    }

    await writeAudit(auth.user, "user.delete", "User", id);
    return NextResponse.json({
      success: true,
      message: "User deleted.",
      data: null,
      meta: {},
      errors: [],
    });
  } catch (e) {
    return fail("Failed to delete user.", [serverErrorId(e, "v1/admin/users/[id]")], 500);
  }
}
