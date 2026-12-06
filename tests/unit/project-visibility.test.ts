import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  isPublicProject,
  sessionMayPreviewProjects,
  PUBLIC_PROJECT_WHERE,
  PROJECT_PREVIEW_PARAM,
  PROJECT_PREVIEW_PERMISSION,
} from "@/lib/projects/visibility";
import { hasPermission, type UserRole } from "@/lib/rbac";

/**
 * The one rule that decides who may see a project, and the editor's preview.
 */

const ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "OWNER",
  "COMMUNITY_MEMBER",
  "EXECUTIVE_ASSISTANT",
  "CRM_MANAGER",
  "PARTNERSHIP_MANAGER",
  "CONTENT_MANAGER",
  "MARKETING_MANAGER",
  "PROJECT_MANAGER",
  "AI_REVIEWER",
  "SECURITY_AUDITOR",
  "VIEWER",
];

describe("public projects", () => {
  it("shows a project only when it is public and not confidential-private", () => {
    expect(isPublicProject({ visibility: "public", confidentiality: "public" })).toBe(true);
    expect(isPublicProject({ visibility: "public", confidentiality: "partially-anonymized" })).toBe(true);
    expect(isPublicProject({ visibility: "public", confidentiality: "summary-only" })).toBe(true);
  });

  it("hides an unpublished, private or missing project", () => {
    expect(isPublicProject({ visibility: "private", confidentiality: "public" })).toBe(false);
    expect(isPublicProject({ visibility: "private", confidentiality: "private" })).toBe(false);
    expect(isPublicProject({ visibility: "public", confidentiality: "private" })).toBe(false);
    expect(isPublicProject({ visibility: "", confidentiality: "public" })).toBe(false);
    expect(isPublicProject(null)).toBe(false);
    expect(isPublicProject(undefined)).toBe(false);
  });

  it("states the same rule as a database filter", () => {
    expect(PUBLIC_PROJECT_WHERE).toEqual({
      visibility: "public",
      confidentiality: { not: "private" },
    });
  });

  it("lets only a role with the projects permission preview", () => {
    expect(PROJECT_PREVIEW_PERMISSION).toBe("projects.view");
    for (const role of ROLES) {
      expect(sessionMayPreviewProjects({ role }), role).toBe(hasPermission(role, "projects.view"));
    }
    expect(sessionMayPreviewProjects({ role: "PROJECT_MANAGER" })).toBe(true);
    expect(sessionMayPreviewProjects({ role: "OWNER" })).toBe(true);
    expect(sessionMayPreviewProjects({ role: "VIEWER" })).toBe(false);
    expect(sessionMayPreviewProjects({ role: "CONTENT_MANAGER" })).toBe(false);
    expect(sessionMayPreviewProjects(null)).toBe(false);
    expect(sessionMayPreviewProjects(undefined)).toBe(false);
  });

  it("names the preview parameter once", () => {
    expect(PROJECT_PREVIEW_PARAM).toBe("preview");
  });
});

describe("public project queries", () => {
  const ROOT = path.resolve(__dirname, "../..");

  function files(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) {
        // The console and its APIs may read every project.
        if (entry === "admin" || full.includes(`${path.sep}api${path.sep}v1${path.sep}admin`)) continue;
        files(full, out);
      } else if (/\.(ts|tsx)$/.test(entry)) {
        out.push(full);
      }
    }
    return out;
  }

  /** The argument object of every `project.find*(...)` call in a file. */
  function projectQueries(source: string): string[] {
    const queries: string[] = [];
    const call = /project\s*\.\s*find(?:Many|First|Unique)\s*\(\s*\{/g;
    for (let match = call.exec(source); match !== null; match = call.exec(source)) {
      let depth = 1;
      let end = call.lastIndex;
      for (; end < source.length && depth > 0; end++) {
        if (source[end] === "{") depth++;
        else if (source[end] === "}") depth--;
      }
      queries.push(source.slice(call.lastIndex, end - 1));
    }
    return queries;
  }

  it("never filter by visibility alone outside the console", () => {
    // A public surface that filters on `visibility: "public"` alone would
    // list a project whose confidentiality is private.
    const offenders = files(path.join(ROOT, "src"))
      .filter((file) => !file.endsWith(path.join("lib", "projects", "visibility.ts")))
      .filter((file) =>
        projectQueries(readFileSync(file, "utf8")).some(
          (query) => /visibility:\s*"public"/.test(query) && !query.includes("PUBLIC_PROJECT_WHERE"),
        ),
      )
      .map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
  });
});
