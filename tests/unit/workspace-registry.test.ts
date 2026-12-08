import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import {
  ALL_NAV_LINKS,
  PLATFORM_SECTIONS,
  QUICK_ACTIONS,
  WORKSPACES,
  findActiveLink,
  findPlatformSection,
  findWorkspace,
} from "@/components/admin/workspaces";

const ROOT = path.resolve(__dirname, "../..");
const ADMIN_DIR = path.join(ROOT, "src/app/admin");

/** Every admin page route, e.g. "/admin/social/inbox". */
function adminRoutes(dir: string, prefix: string, out: string[]): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      adminRoutes(full, `${prefix}/${entry}`, out);
    } else if (entry === "page.tsx") {
      out.push(prefix);
    }
  }
  return out;
}

/** Routes that are deliberately outside the Command Center navigation. */
const NOT_IN_NAV = new Set([
  "/admin/login",
  "/admin/forgot-password",
  "/admin/reset-password",
  // Staff verification desk: it has its own shell and its own session.
  "/admin/uci",
]);

describe("workspace registry", () => {
  it("defines the fifteen workspaces A–O in order", () => {
    expect(WORKSPACES.map((w) => w.letter)).toEqual([
      "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O",
    ]);
    expect(new Set(WORKSPACES.map((w) => w.id)).size).toBe(15);
  });

  it("points every link at a page that exists", () => {
    const links = [...ALL_NAV_LINKS, ...QUICK_ACTIONS];
    const missing = links
      .map((l) => l.href)
      .filter((href) => !existsSync(path.join(ADMIN_DIR, href.split("#")[0].replace(/^\/admin/, ""), "page.tsx")));
    expect(missing).toEqual([]);
  });

  it("gives every admin page a home in the navigation", () => {
    const linked = new Set(ALL_NAV_LINKS.map((l) => l.href));
    const orphans = adminRoutes(ADMIN_DIR, "/admin", []).filter(
      (route) => !linked.has(route) && !NOT_IN_NAV.has(route)
    );
    expect(orphans).toEqual([]);
  });

  it("has no duplicate hrefs and no empty labels", () => {
    const hrefs = ALL_NAV_LINKS.map((l) => l.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const link of [...ALL_NAV_LINKS, ...QUICK_ACTIONS]) {
      expect(link.label.trim().length).toBeGreaterThan(0);
    }
  });

  it("resolves the active link, workspace and platform for a pathname", () => {
    expect(findActiveLink("/admin")).toEqual({ href: "/admin", label: "Executive Overview" });
    expect(findActiveLink("/admin/social/inbox")?.href).toBe("/admin/social/inbox");
    expect(findActiveLink("/admin/social/inbox/abc")?.href).toBe("/admin/social/inbox");
    expect(findActiveLink("/admin/social")?.href).toBe("/admin/social");
    // The social inbox is a view of the Unified Inbox workspace, not of Social.
    expect(findWorkspace("/admin/social/inbox")?.id).toBe("inbox");
    expect(findWorkspace("/admin/social")?.id).toBe("social");
    expect(findWorkspace("/admin/social/accounts")?.id).toBe("social");
    expect(findWorkspace("/admin/tasks")?.id).toBe("projects");
    expect(findWorkspace("/admin/higher-study/cities")).toBeNull();
    expect(findPlatformSection("/admin/higher-study/cities")?.label).toBe("Higher Study");
    expect(findActiveLink("/admin/uci")).toBeNull();
    // A route that is not in the registry must not borrow a parent's match.
    expect(findActiveLink("/admin/social-publishing")).toBeNull();
  });

  it("renders every workspace hub B–O through the workspace frame", () => {
    // The overview (A) is the frame's source of counters, not a framed page.
    const withoutFrame = WORKSPACES.filter((w) => w.id !== "overview").filter((w) => {
      const file = path.join(ADMIN_DIR, w.href.replace(/^\/admin/, ""), "page.tsx");
      return !readFileSync(file, "utf8").includes(`<WorkspaceFrame id="${w.id}"`);
    }).map((w) => w.id);
    expect(withoutFrame).toEqual([]);
  });

  it("keeps platform sections out of the fifteen workspaces", () => {
    const workspaceHrefs = new Set(WORKSPACES.flatMap((w) => [w.href, ...w.links.map((l) => l.href)]));
    for (const section of PLATFORM_SECTIONS) {
      for (const link of section.links) expect(workspaceHrefs.has(link.href)).toBe(false);
    }
  });
});
