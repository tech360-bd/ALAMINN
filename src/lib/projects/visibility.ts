/**
 * Who may see a project.
 * -----------------------
 * One rule for every public surface (the listing, the project page, the
 * sitemap, the public API, the homepage panel, llms-full.txt):
 *
 *   a project is public only when the console has set its visibility to
 *   "public" AND its confidentiality is not "private".
 *
 * A visitor who may not see a project gets the same answer whether the
 * project is missing, unpublished or private: the not-found page with HTTP
 * 404. Nothing about the record is returned, so the answer does not tell a
 * visitor that the project exists.
 *
 * A signed-in editor with `projects.view` may ask for the preview address
 * (`/projects/<slug>?preview=1`) to read a project before it is public.
 * That is the only way the public route shows a project that is not public.
 */
import type { Prisma } from "@prisma/client";
import type { Session } from "@/lib/auth";
import { hasPermission } from "@/lib/rbac";

/** The query parameter that turns the project page into an editor's preview. */
export const PROJECT_PREVIEW_PARAM = "preview";

/** The console permission an editor needs to preview a project. */
export const PROJECT_PREVIEW_PERMISSION = "projects.view" as const;

/** Prisma filter for the projects a visitor may see. */
export const PUBLIC_PROJECT_WHERE = {
  visibility: "public",
  confidentiality: { not: "private" },
} satisfies Prisma.ProjectWhereInput;

type ProjectVisibilityFields = {
  visibility: string;
  confidentiality: string;
};

/** True when a visitor may see this project. */
export function isPublicProject(
  project: ProjectVisibilityFields | null | undefined,
): boolean {
  return (
    !!project &&
    project.visibility === "public" &&
    project.confidentiality !== "private"
  );
}

/** True when this session may read a project that is not public yet. */
export function sessionMayPreviewProjects(
  session: Pick<Session, "role"> | null | undefined,
): boolean {
  return !!session && hasPermission(session.role, PROJECT_PREVIEW_PERMISSION);
}
