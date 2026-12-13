# Dependabot alert reconciliation — 2026-12-13

Scope: 10 open Dependabot alerts on tech360-bd/ALAMINN (1 high, 9 moderate), all for the
`nodemailer` npm package (runtime scope).

## Evidence
- `package.json`: `"nodemailer": "^10.5.0"`
- `package-lock.json` resolved: `node_modules/nodemailer@10.5.0` (single copy; `npm ls nodemailer --all` shows one tree entry)
- Local `npm audit --json`: **0 vulnerabilities** (all severities)
- GitHub Dependabot alert ranges vs installed 10.5.0:

| Alert | GHSA | Severity | Patched in | Installed | Verdict |
|---|---|---|---|---|---|
| #3 | GHSA-v53p-9fqp-m79j | high | 10.0.6 (range ≤10.0.5) | 10.5.0 | Not applicable — stale |
| #1,#2 | GHSA-6vj9-mwq6-2f5v, GHSA-8vvx-rff5-p5rq | medium | 10.0.2 | 10.5.0 | Not applicable — stale |
| #4,#8 | GHSA-39m8-27wv-hr27, GHSA-4g23-2xm8-66gc | medium | 10.0.10 (≤10.0.9) | 10.5.0 | Not applicable — stale |
| #5,#6,#7 | GHSA-85x2-q946-cp5h, GHSA-m943-m63m-w62w, GHSA-8c8m-p3m8-cjg8 | medium | 10.1.4 | 10.5.0 | Not applicable — stale |
| #9,#10 | GHSA-g73g-hqqh-jr95, GHSA-4ffr-jq9g-5ffx | medium | 10.0.13 (≤10.0.12) | 10.5.0 | Not applicable — stale |

Every patched threshold (max 10.1.4) is below the installed 10.5.0, and no transitive
second copy exists. The alerts predate the current lockfile state; GitHub's dependency
graph has not refreshed them away.

## Action
- Recommended: dismiss alerts #1–#10 as **fixed** in the Security tab (owner action;
  automated dismissal was not performed by tooling in this session), OR let the next
  lockfile-touching merge to main refresh the graph and auto-close them.
- No downgrade performed. No lockfile churn performed for this item.
- Ongoing: CI `npm audit (production)` + weekly Supply Chain workflow already gate
  new advisories; Dependabot version updates remain enabled by repo configuration.
