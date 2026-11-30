/**
 * Generic admin CRUD factory for English Learning entities.
 * --------------------------------------------------------------------
 * Supports slugless models (`slugField: null`, e.g., `EnglishLearningQuestion`
 * so PK `id` is never overwritten or selected as `slug`), capability-aware
 * verification/publication columns (`hasVerificationStatus`, `hasLastVerifiedBy`,
 * `hasPublicationStatus`), `.verify` / `.publish` permission gates, and
 * server-side `createdByUserId` stamping (`trackCreatedByUser`).
 */
import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { hasPermission, type Permission } from "@/lib/rbac";
import {
  jsonResponse,
  parsePaginationParams,
  paginationSkipTake,
  buildPaginationMeta,
  safeString,
  slugify,
} from "@/lib/english-learning/api-helpers";
import {
  writeAuditLog,
  resolveActor,
  parseBody,
  applyVerificationUpdate,
  validationError,
  forbiddenError,
  notFoundError,
  internalError,
  toNumberOrNull,
  toBooleanOrNull,
  toDateOrNull,
} from "@/lib/english-learning/admin-helpers";

const IMMUTABLE_SYSTEM_FIELDS = new Set(["id", "createdAt", "updatedAt", "createdByUserId", "lastVerifiedBy"]);

export interface EntityConfig {
  name: string;
  pluralLabel: string;
  permissions: {
    view: Permission;
    create: Permission;
    update: Permission;
    delete: Permission;
    verify?: Permission;
    publish?: Permission;
  };
  delegate: {
    findMany: (args: unknown) => Promise<unknown[]>;
    findUnique: (args: unknown) => Promise<unknown>;
    findFirst: (args: unknown) => Promise<unknown>;
    count: (args: unknown) => Promise<number>;
    create: (args: unknown) => Promise<unknown>;
    update: (args: unknown) => Promise<unknown>;
    delete: (args: unknown) => Promise<unknown>;
  };
  searchFields?: string[];
  requiredFields?: string[];
  allowedFields: readonly string[];
  booleanFields?: string[];
  numberFields?: string[];
  dateFields?: string[];
  jsonFields?: string[];
  /** Field name for the slug (`"slug"` default; `null` when entity has no slug column). */
  slugField?: string | null;
  nameField?: string;
  include?: Record<string, unknown>;
  orderBy?: Record<string, "asc" | "desc">;
  hasVerificationStatus?: boolean;
  hasLastVerifiedBy?: boolean;
  hasPublicationStatus?: boolean;
  trackCreatedByUser?: boolean;
}

function resolveSlugField(cfg: EntityConfig): string | null {
  if (cfg.slugField === null) return null;
  const candidate = cfg.slugField ?? "slug";
  if (candidate === "id") return null;
  return candidate;
}

function enforceWorkflowPermissions(
  cfg: EntityConfig,
  role: Parameters<typeof hasPermission>[0],
  before: Record<string, unknown> | null,
  data: Record<string, unknown>,
): Response | null {
  if (
    cfg.permissions.verify &&
    data.verificationStatus === "verified" &&
    before?.verificationStatus !== "verified" &&
    !hasPermission(role, cfg.permissions.verify)
  ) {
    return forbiddenError(
      `Requires ${cfg.permissions.verify} permission to verify ${cfg.name}.`,
      "verify_permission_required",
    );
  }
  const wantsPublish =
    (data.publicationStatus === "published" && before?.publicationStatus !== "published") ||
    (data.isPublished === true && before?.isPublished !== true);
  if (cfg.permissions.publish && wantsPublish && !hasPermission(role, cfg.permissions.publish)) {
    return forbiddenError(
      `Requires ${cfg.permissions.publish} permission to publish ${cfg.name}.`,
      "publish_permission_required",
    );
  }
  return null;
}

export function makeListHandler(cfg: EntityConfig) {
  return async (req: NextRequest) => {
    const guard = await requirePermission(req, cfg.permissions.view);
    if (guard.denied) return guard.response;

    try {
      const url = new URL(req.url);
      const params = parsePaginationParams(req);
      const { skip, take } = paginationSkipTake(params);

      const q = safeString(url.searchParams.get("q"));
      const verifiedStatus = safeString(url.searchParams.get("verifiedStatus"));
      const publicationStatus = safeString(url.searchParams.get("publicationStatus"));
      const testId = safeString(url.searchParams.get("testId"));
      const courseId = safeString(url.searchParams.get("courseId"));

      const where: Record<string, unknown> = {};
      if (q && cfg.searchFields && cfg.searchFields.length > 0) {
        where.OR = cfg.searchFields.map((f) => ({
          [f]: { contains: q },
        }));
      }
      if (verifiedStatus && cfg.hasVerificationStatus) {
        where.verificationStatus = verifiedStatus;
      }
      if (publicationStatus && cfg.hasPublicationStatus) {
        where.publicationStatus = publicationStatus;
      }
      if (testId && cfg.allowedFields.includes("testId")) {
        where.testId = testId;
      }
      if (courseId && cfg.allowedFields.includes("courseId")) {
        where.courseId = courseId;
      }

      const findManyArgs: Record<string, unknown> = {
        where,
        skip,
        take,
        orderBy: cfg.orderBy ?? { updatedAt: "desc" },
      };
      if (cfg.include) findManyArgs.include = cfg.include;

      const [items, total] = await Promise.all([
        cfg.delegate.findMany(findManyArgs),
        cfg.delegate.count({ where }),
      ]);

      return jsonResponse(
        true,
        `${cfg.pluralLabel} retrieved.`,
        { items },
        { pagination: buildPaginationMeta(params, total) },
      );
    } catch (err) {
      console.error(`[admin/${cfg.name} GET] error`, err);
      return internalError();
    }
  };
}

export function makeCreateHandler(cfg: EntityConfig) {
  return async (req: NextRequest) => {
    const guard = await requirePermission(req, cfg.permissions.create);
    if (guard.denied) return guard.response;

    const body = await parseBody(req);
    if (!body) return validationError("Invalid request body.", ["invalid_body"]);

    try {
      const errors: string[] = [];
      for (const f of cfg.requiredFields ?? []) {
        const v = body[f];
        if (v === undefined || v === null || v === "") {
          errors.push(`${f}_required`);
        }
      }
      if (errors.length > 0) {
        return validationError("Validation failed.", errors);
      }

      const slugField = resolveSlugField(cfg);
      const nameField = cfg.nameField ?? "name";
      const data: Record<string, unknown> = {};

      if (slugField) {
        let slug = safeString(body[slugField] as string);
        if (!slug && nameField) {
          slug = slugify(safeString(body[nameField] as string));
        }
        if (!slug) {
          return validationError("Could not derive a valid slug.", ["slug_invalid"]);
        }
        const clash = await cfg.delegate.findUnique({
          where: { [slugField]: slug },
          select: { id: true },
        });
        if (clash) {
          return validationError("Slug already exists.", ["slug_duplicate"]);
        }
        data[slugField] = slug;
      }

      for (const key of cfg.allowedFields) {
        if (IMMUTABLE_SYSTEM_FIELDS.has(key)) continue;
        if (slugField && key === slugField) continue;
        if (!(key in body)) continue;
        const v = body[key];
        if (v === undefined) continue;
        if (cfg.booleanFields?.includes(key)) {
          const b = toBooleanOrNull(v);
          if (b !== null) data[key] = b;
          continue;
        }
        if (cfg.numberFields?.includes(key)) {
          const n = toNumberOrNull(v);
          if (n !== null) data[key] = n;
          continue;
        }
        if (cfg.dateFields?.includes(key)) {
          const d = toDateOrNull(v);
          if (d !== null) data[key] = d;
          continue;
        }
        if (cfg.jsonFields?.includes(key)) {
          data[key] = v ?? null;
          continue;
        }
        if (v === null || typeof v === "string") {
          data[key] = v;
        }
      }

      const permDenied = enforceWorkflowPermissions(cfg, guard.session.role, null, data);
      if (permDenied) return permDenied;

      if (cfg.trackCreatedByUser) {
        data.createdByUserId = guard.session.userId;
      }

      const finalData = cfg.hasVerificationStatus
        ? applyVerificationUpdate(null, data, guard.session.userId, {
            hasLastVerifiedBy: cfg.hasLastVerifiedBy,
          })
        : data;

      const createArgs: Record<string, unknown> = { data: finalData };
      if (cfg.include) createArgs.include = cfg.include;

      const created = await cfg.delegate.create(createArgs);

      const actor = resolveActor(req, guard.session.userId);
      await writeAuditLog({
        actorUserId: actor.userId,
        action: "create",
        entityType: cfg.name,
        entityId: (created as { id: string }).id,
        entitySlug: slugField
          ? ((created as Record<string, unknown>)[slugField] as string | undefined)
          : undefined,
        afterData: created,
        ipHash: actor.ipHash,
        userAgent: actor.userAgent,
      });

      return jsonResponse(true, `${cfg.name} created.`, created);
    } catch (err) {
      console.error(`[admin/${cfg.name} POST] error`, err);
      return internalError();
    }
  };
}

export function makeGetHandler(cfg: EntityConfig) {
  return async (
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const guard = await requirePermission(req, cfg.permissions.view);
    if (guard.denied) return guard.response;

    try {
      const { id } = await params;
      const findArgs: Record<string, unknown> = { where: { id } };
      if (cfg.include) findArgs.include = cfg.include;
      const item = await cfg.delegate.findUnique(findArgs);
      if (!item) return notFoundError();
      return jsonResponse(true, `${cfg.name} retrieved.`, item);
    } catch (err) {
      console.error(`[admin/${cfg.name}/[id] GET] error`, err);
      return internalError();
    }
  };
}

export function makeUpdateHandler(cfg: EntityConfig) {
  return async (
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const guard = await requirePermission(req, cfg.permissions.update);
    if (guard.denied) return guard.response;

    const body = await parseBody(req);
    if (!body) return validationError("Invalid request body.", ["invalid_body"]);

    try {
      const { id } = await params;
      const before = (await cfg.delegate.findUnique({
        where: { id },
      })) as Record<string, unknown> | null;
      if (!before) return notFoundError();

      const slugField = resolveSlugField(cfg);

      const data: Record<string, unknown> = {};
      for (const key of cfg.allowedFields) {
        if (IMMUTABLE_SYSTEM_FIELDS.has(key)) continue;
        if (!(key in body)) continue;
        const v = body[key];
        if (v === undefined) continue;
        if (cfg.booleanFields?.includes(key)) {
          const b = toBooleanOrNull(v);
          if (b !== null) data[key] = b;
          continue;
        }
        if (cfg.numberFields?.includes(key)) {
          const n = toNumberOrNull(v);
          if (n !== null) data[key] = n;
          continue;
        }
        if (cfg.dateFields?.includes(key)) {
          const d = toDateOrNull(v);
          if (d !== null) data[key] = d;
          continue;
        }
        if (cfg.jsonFields?.includes(key)) {
          data[key] = v ?? null;
          continue;
        }
        if (v === null || typeof v === "string") {
          data[key] = v;
        }
      }

      if (
        slugField &&
        typeof data[slugField] === "string" &&
        data[slugField] !== before[slugField]
      ) {
        const clash = await cfg.delegate.findUnique({
          where: { [slugField]: data[slugField] },
          select: { id: true },
        });
        if (clash && (clash as { id: string }).id !== id) {
          return validationError("Slug already in use.", ["slug_duplicate"]);
        }
      }

      const permDenied = enforceWorkflowPermissions(cfg, guard.session.role, before, data);
      if (permDenied) return permDenied;

      const finalData = cfg.hasVerificationStatus
        ? applyVerificationUpdate(
            { verificationStatus: before.verificationStatus as string | undefined },
            data,
            guard.session.userId,
            { hasLastVerifiedBy: cfg.hasLastVerifiedBy },
          )
        : data;

      const updateArgs: Record<string, unknown> = {
        where: { id },
        data: finalData,
      };
      if (cfg.include) updateArgs.include = cfg.include;

      const updated = await cfg.delegate.update(updateArgs);

      const actor = resolveActor(req, guard.session.userId);
      await writeAuditLog({
        actorUserId: actor.userId,
        action: "update",
        entityType: cfg.name,
        entityId: id,
        entitySlug: slugField
          ? ((updated as Record<string, unknown>)[slugField] as string | undefined)
          : undefined,
        beforeData: before,
        afterData: updated,
        ipHash: actor.ipHash,
        userAgent: actor.userAgent,
      });

      return jsonResponse(true, `${cfg.name} updated.`, updated);
    } catch (err) {
      console.error(`[admin/${cfg.name}/[id] PUT] error`, err);
      return internalError();
    }
  };
}

export function makeDeleteHandler(cfg: EntityConfig) {
  return async (
    req: NextRequest,
    { params }: { params: Promise<{ id: string }> },
  ) => {
    const guard = await requirePermission(req, cfg.permissions.delete);
    if (guard.denied) return guard.response;

    try {
      const { id } = await params;
      const slugField = resolveSlugField(cfg);
      const selectFields: Record<string, boolean> = { id: true };
      if (slugField) selectFields[slugField] = true;

      const before = (await cfg.delegate.findUnique({
        where: { id },
        select: selectFields,
      })) as Record<string, unknown> | null;
      if (!before) return notFoundError();

      await cfg.delegate.delete({ where: { id } });

      const actor = resolveActor(req, guard.session.userId);
      await writeAuditLog({
        actorUserId: actor.userId,
        action: "delete",
        entityType: cfg.name,
        entityId: id,
        entitySlug: slugField ? (before[slugField] as string | undefined) : undefined,
        beforeData: before,
        ipHash: actor.ipHash,
        userAgent: actor.userAgent,
      });

      return jsonResponse(true, `${cfg.name} deleted.`, { id });
    } catch (err) {
      console.error(`[admin/${cfg.name}/[id] DELETE] error`, err);
      return internalError();
    }
  };
}
