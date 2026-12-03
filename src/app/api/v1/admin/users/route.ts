import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission, hashPassword } from "@/lib/auth";
import { validatePassword } from "@/lib/auth/password-policy";
import { ok, fail, pagination, searchWhere, readJson, writeAudit } from "@/lib/admin-api-server";
import { ALL_ROLES, hasPermission, normalizeRole, ROLE_LABELS, ROLE_RANK } from "@/lib/rbac";
import { serverErrorId } from "@/lib/http/safe-error";

export const dynamic = "force-dynamic";

const VALID_USER_STATUSES = new Set(["active", "suspended", "inactive"]);

/** GET /api/v1/admin/users — list users */
export async function GET(req: NextRequest) {
  const guard = await requirePermission(req, "users.view");
  if (guard.denied) return guard.response;
  const url = new URL(req.url);
  const q = url.searchParams.get("q")?.trim() || null;
  const role = url.searchParams.get("role");
  const status = url.searchParams.get("status");
  const { skip, take, page, pageSize } = pagination(req);
  const where = {
    ...searchWhere(q, ["name", "email"]),
    ...(role && role !== "all" ? { role } : {}),
    ...(status && status !== "all" ? { status } : {}),
  };
  const [items, total] = await Promise.all([
    db.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take,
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
    }),
    db.user.count({ where }),
  ]);
  return ok(
    { users: items, roles: ALL_ROLES, roleLabels: ROLE_LABELS },
    "Users loaded.",
    { total, page, pageSize, totalPages: Math.ceil(total / pageSize) },
  );
}

/** POST /api/v1/admin/users — create user */
export async function POST(req: NextRequest) {
  const guard = await requirePermission(req, "users.create");
  if (guard.denied) return guard.response;

  const body = await readJson(req);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Invalid JSON body.", ["invalid_json"], 400);
  }
  const b = body as Record<string, unknown>;

  if (
    typeof b.email !== "string" ||
    typeof b.name !== "string" ||
    typeof b.password !== "string" ||
    (b.role !== undefined && typeof b.role !== "string") ||
    (b.status !== undefined && typeof b.status !== "string")
  ) {
    return fail("email, name, password, role, and status must be strings.", ["invalid_field_type"], 400);
  }

  const email = b.email.trim().toLowerCase();
  const name = b.name.trim();
  const password = b.password;
  const rawRole = b.role ?? "VIEWER";
  const status = b.status?.trim() || "active";

  if (!email || !name || !password) {
    return fail("email, name, password are required.", ["missing_fields"], 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return fail("A valid email address is required.", ["invalid_email"], 400);
  }
  if (!VALID_USER_STATUSES.has(status)) {
    return fail("Invalid status. Allowed: active, suspended, inactive.", ["invalid_status"], 400);
  }

  const normalizedRole = normalizeRole(rawRole);
  if (!normalizedRole) {
    return fail(`Invalid role. Valid roles: ${ALL_ROLES.join(", ")}`, ["invalid_role"], 400);
  }

  // Assigning any privileged role requires `users.role_assign` AND cannot exceed
  // the caller's own authority rank (blocking privilege escalation).
  if (normalizedRole !== "VIEWER" && normalizedRole !== "COMMUNITY_MEMBER") {
    if (!hasPermission(guard.session.role, "users.role_assign")) {
      return fail(
        "Assigning elevated roles requires users.role_assign permission.",
        ["role_assign_required"],
        403,
      );
    }
  }
  if (ROLE_RANK[normalizedRole] > ROLE_RANK[guard.session.role]) {
    return fail(
      `Cannot create an account with role ${normalizedRole} above your own role (${guard.session.role}).`,
      ["role_escalation_denied"],
      403,
    );
  }

  const passwordError = validatePassword(password);
  if (passwordError) return fail(passwordError.message, [passwordError.code], 422);

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) return fail("User with that email already exists.", ["duplicate_email"], 409);

  try {
    const user = await db.user.create({
      data: {
        email,
        name,
        role: normalizedRole,
        status,
        passwordHash: await hashPassword(password),
        passwordChangedAt: new Date(),
      },
      select: { id: true, email: true, name: true, role: true, status: true, createdAt: true },
    });
    await writeAudit(guard.session, "user.create", "User", user.id, { email, role: normalizedRole });
    return ok(user, "User created.", {}, 201);
  } catch (e) {
    return fail("Failed to create user.", [serverErrorId(e, "v1/admin/users")], 500);
  }
}
