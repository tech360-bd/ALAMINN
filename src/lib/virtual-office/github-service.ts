/**
 * Read-only GitHub lookups for the Virtual Office over the REST API.
 * No shell commands. When GitHub cannot be reached the result says so; nothing is invented.
 */

export interface GitHubRepoSummary {
  name: string;
  fullName: string;
  isPrivate: boolean;
  defaultBranch: string;
  description: string;
  pushedAt: string;
  openIssuesCount?: number;
  url: string;
}

export interface RepoHealthAudit {
  repo: string;
  status: "clean" | "warning" | "error";
  branch: string;
  lastCommitSha: string;
  lastCommitMsg: string;
  uncommittedChanges: boolean;
  openIssues: number;
  openPrs: number;
  securityAlerts: string[];
  findings: string[];
}

async function github<T>(path: string): Promise<T> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`GitHub request failed (HTTP ${res.status})`);
  return (await res.json()) as T;
}

interface ApiRepo {
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  description: string | null;
  pushed_at: string;
  html_url: string;
}

/** Repositories visible to the configured token; empty when GitHub is unavailable. */
export async function listOrgRepositories(org = "tech360-bd", limit = 20): Promise<GitHubRepoSummary[]> {
  try {
    const repos = await github<ApiRepo[]>(`/orgs/${encodeURIComponent(org)}/repos?sort=pushed&per_page=${limit}`);
    return repos.map((r) => ({
      name: r.name,
      fullName: r.full_name,
      isPrivate: r.private,
      defaultBranch: r.default_branch,
      description: r.description || "No description provided",
      pushedAt: r.pushed_at,
      url: r.html_url,
    }));
  } catch {
    return [];
  }
}

/** Latest commit on main. This is not a security scan. */
export async function auditRepositoryHealth(repo = "tech360-bd/ALAMINN"): Promise<RepoHealthAudit> {
  const base: RepoHealthAudit = {
    repo,
    status: "error",
    branch: "main",
    lastCommitSha: "unknown",
    lastCommitMsg: "",
    uncommittedChanges: false,
    openIssues: 0,
    openPrs: 0,
    securityAlerts: [],
    findings: ["GitHub could not be reached, so nothing was checked."],
  };
  try {
    const commit = await github<{ sha: string; commit: { message: string } }>(`/repos/${repo}/commits/main`);
    return {
      ...base,
      status: "clean",
      lastCommitSha: commit.sha.slice(0, 7),
      lastCommitMsg: commit.commit.message.split("\n")[0],
      findings: ["Read the latest commit on main. No security scan or issue count was run."],
    };
  } catch {
    return base;
  }
}
