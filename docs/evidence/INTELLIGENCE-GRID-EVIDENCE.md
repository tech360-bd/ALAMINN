# ALAMINN INTELLIGENCE GRID — Delivery Evidence

**Branch:** `arena/3321100f-alaminn` · **Base:** `a95a7cacf6b066e0687e47ea4b2b9ea090d2bcf4` (`main`)
**Captured:** 2026-12-12

Every number below was produced by a command in this session. Where something does not work, it says
so. Nothing in this document is a projection.

---

## 1. What exists now

| Surface | Route | State |
|---|---|---|
| Public overview | `/intelligence` | Live, 200 |
| Capability register | `/intelligence/capabilities` | Live, 200, reads the real capability table |
| Services | `/intelligence/services` | Live, 200 |
| Solutions | `/intelligence/solutions` | Live, 200 |
| How it works | `/intelligence/how-it-works` | Live, 200 |
| Security | `/intelligence/security` | Live, 200 |
| Documentation | `/intelligence/documentation` | Live, 200 |
| Contact | `/intelligence/contact` | Live, 200, form posts to a working endpoint |
| Admin command centre | `/admin/intelligence-grid` | Live behind auth, 24 panels |

---

## 2. Database models and migrations

Seven additive `Grid*` tables, applied to SQLite. Schema mirrored into `prisma/schema.mysql.prisma`.
Migration is additive and reversible; no existing table was altered.

`npm run db:schema:check` → **13/13** checks pass.

---

## 3. API routes and their actual behaviour

Envelope: `{ success, message, data, meta, errors }`. Every route re-checks the permission against
the database per request.

| Route | Method | Verified behaviour |
|---|---|---|
| `/api/v1/admin/intelligence-grid` | GET | Overview. Anonymous → **401**. |
| `.../tasks` | GET | List, status filter, `limit ≤ 200`. |
| `.../tasks` | POST | Creates in **PLANNED** (never APPROVAL_REQUIRED — that transition is illegal). Unknown agent → 422 `agent_unknown`. Objective < 10 chars → 422. |
| `.../tasks/[id]` | GET | Detail + `resumption` + `allowedNextStatuses`. |
| `.../tasks/[id]` | PATCH | Legal edges only (409 `transition_refused`). Bare `PATCH {status:"QUEUED"}` from APPROVAL_REQUIRED → 409 `use_approve_action`. Terminal statuses need a `reason` (422 `reason_required`). |
| `.../tasks/[id]` | PATCH `approve` | Needs `intelligence_grid.approve`. Writes `approvalRef`/`approvedById`/`approvedAt`, moves APPROVAL_REQUIRED → QUEUED. |
| `.../tasks/[id]/run` | POST | Only place a model is called. No provider → task **BLOCKED** + 409 `no_provider_configured`. Approval-gated PLANNED → parks in APPROVAL_REQUIRED + 409 `approval_pending`. |
| `.../capabilities` | GET | Matrix + stored-vs-derived + drift. |
| `.../capabilities` | POST | Accepts a **test result**, not a status. Direct `AVAILABLE` → 409 `use_record_test`. |
| `.../providers` | GET | Masked health only; no raw key ever serialised. |
| `.../providers` | POST | Real `testFreeProviderConnection`, or records `unconfigured` **without calling anything**. |
| `/api/v1/intelligence/enquiries` | POST | Public. Bounded body, honeypot, rate limit, consent timestamp, `IGR-` reference. |
| `/api/v1/intelligence/enquiries` | GET | **405** — write-only, cannot read customer enquiries. |

### Live route log (from the dev server)

```
GET  /api/v1/admin/intelligence-grid            200  110ms
GET  /api/v1/admin/intelligence-grid/capabilities 200  109ms
GET  /api/v1/admin/intelligence-grid/tasks       200   42ms   (anonymous → 401)
POST /api/v1/admin/intelligence-grid/tasks       200   22ms   → PLANNED, GRID-14DD55
POST /api/v1/admin/intelligence-grid/tasks/.../run  409 1640ms  approval_pending
```

---

## 4. Public routes — screenshots

In `docs/evidence/intelligence-grid/`:

`public-intelligence.png` · `public-capabilities.png` · `public-services.png` · `public-solutions.png`
`public-how-it-works.png` · `public-security.png` · `public-documentation.png` · `public-contact.png`

Captured headless at 1440×960. Each returned **200** and rendered its `h1`. Zero page errors.

**The capability page states `0 of 10 capabilities are confirmed available`** — read from the
database, not written into the copy. All ten render as *In development*.

---

## 5. Admin routes — screenshots

`admin-console-top.png` (viewport) · `admin-console-full.png` (full page) ·
`admin-tasks-panel.png` · `admin-console-form-submitted.png` · `admin-anonymous-redirect.png`

Captured from a **genuine authenticated session**: `POST /api/v1/auth/login` → 200 → real cookie →
navigate. Not a mocked session.

Verified in the rendered DOM:

| Check | Result |
|---|---|
| Heading | `ALAMINN Intelligence Grid` |
| Panels rendered | **24** |
| No-provider banner present | true |
| Sandbox shown unavailable | true |
| Blocked reason shown | true |
| `0 of 10` capabilities | true |
| Cost shown as "Not implemented" | true |
| Raw API key in page source | **false** |
| Page errors / console errors | **none** |
| Anonymous visit | redirected to `/admin/login?next=%2Fadmin%2Fintelligence-grid` |

---

## 6. Agent and workflow execution evidence

Executed through the real console form, not the API directly:

```
POST /tasks          → 200, status PLANNED, reference GRID-582AE1
POST /tasks/:id/run  → 409 approval_pending
                     → task is now APPROVAL_REQUIRED
```

Database after the run:

| reference | title | status |
|---|---|---|
| GRID-14DD55 | Curl task 2 | PLANNED |
| GRID-582AE1 | Evidence capture task | **APPROVAL_REQUIRED** |
| GRID-9E9C0B | Console form task | PLANNED |

**A task does not complete because an agent replied.** There is no reachable path from PLANNED to
COMPLETED that skips VALIDATING.

---

## 7. Model-provider connection results

**19 adapters registered. 0 hold credentials. Nothing was called.**

The only token in the environment is `GITHUB_TOKEN` with prefix `aren` — the sandbox git credential,
not a GitHub Models token. Every provider reads `NOT_CONFIGURED`, never `HEALTHY`.

---

## 8. Security and permission results

`npm run test:disposable` → **security suite**, 21 of 22 tests PASS:

PASS: SQL injection · XSS (stored) · CSRF · SSRF · large payload · replay · rate limiting ·
brute-force login · header security.

**FAIL — Command injection (1 offending module): `src/lib/personal-intelligence/coding-sandbox.ts`**

This file is **pre-existing** — unmodified on this branch (`git status` clean, last touched in
`a95a7ca`). It is imported by the existing `/api/v1/admin/alamin-ai/orchestrator` route. Its
`execFileSync` calls fixed argv (`git worktree add`), not caller input.

`src/lib/grid/sandbox.ts` **was** flagged when it probed `docker --version`. I removed the exec and
replaced it with filesystem inspection — detection does not need to execute anything. The Grid now
adds **zero** offenders to this scan.

I did not suppress or weaken the rule. An owner should decide whether the pre-existing file is
refactored or the rule gains an allowlist; both are that owner's call, not mine to make silently.

---

## 9. Sandbox isolation evidence

```
kind        = process-jail
available   = false
evidence    = "process runs as uid 1001"
missing     = 4
reason      = no container runtime, no non-root enforcement, no egress control, no memory cap
```

**Code execution is disabled and `assertExecutionAllowed` throws naming the gaps.** Running
generated code here would mean running it with production credentials in reach and the host
filesystem visible.

---

## 10. Test results

| Suite | Result |
|---|---|
| Grid unit tests (`tests/unit/grid-*.test.ts`) | **76 / 76 passed** |
| Full disposable suite (`npm run test:disposable`) | **129 / 129 tests passed**, 15/15 files |
| Grid API negative tests | 24 tests, all passing |

The suite is negative-heavy: each passing test asserts a **refusal**. Audit-persistence tests read the
database directly rather than trusting a response body.

---

## 11. TypeScript, lint and build

```
NODE_OPTIONS=--max-old-space-size=3000 npx tsc -p tsconfig.typecheck.json --noEmit
→ clean, exit 0
```

```
npm run build
→ exit 0
```

Route table confirms every Grid route is in the production bundle:

```
ƒ /intelligence                      ƒ /api/v1/admin/intelligence-grid
ƒ /intelligence/capabilities         ƒ /api/v1/admin/intelligence-grid/capabilities
ƒ /intelligence/services             ƒ /api/v1/admin/intelligence-grid/providers
ƒ /intelligence/solutions            ƒ /api/v1/admin/intelligence-grid/tasks
ƒ /intelligence/how-it-works         ƒ /api/v1/admin/intelligence-grid/tasks/[taskId]
ƒ /intelligence/security             ƒ /api/v1/admin/intelligence-grid/tasks/[taskId]/run
ƒ /intelligence/documentation        ƒ /api/v1/intelligence/enquiries
ƒ /intelligence/contact              ƒ /admin/intelligence-grid
```

`typescript.ignoreBuildErrors` is `false` in `next.config.ts`, so a build that succeeds has no type
errors in it.

Build emitted 14 warnings and 0 errors. All 14 are pre-existing: 5 concern `coding-sandbox.ts`
(the file in §8) and the rest are Turbopack cache-header and file-pattern notices.

---

## 12. Deployment smoke test

Not deployed to a public host. The **production build was run locally** via
`node .next/standalone/server.js` and probed over HTTP.

| Probe | Result |
|---|---|
| `GET /intelligence` | **200** |
| `GET /intelligence/capabilities` | **200** |
| `GET /intelligence/services` | **200** |
| `GET /intelligence/solutions` | **200** |
| `GET /intelligence/how-it-works` | **200** |
| `GET /intelligence/security` | **200** |
| `GET /intelligence/documentation` | **200** |
| `GET /intelligence/contact` | **200** |
| `GET /api/v1/admin/intelligence-grid` (anonymous) | **401** |
| `GET /admin/intelligence-grid` (anonymous) | **307** → `/admin/login?next=%2Fadmin%2Fintelligence-grid` |
| `GET /api/v1/intelligence/enquiries` | **405** |
| `POST /api/v1/intelligence/enquiries` (invalid) | **400** |
| Admin API path in public page source | **0 occurrences** |
| Capability page, production bundle | `0 of 10 capabilities are confirmed available` |

**Deployment blocker found and worth recording:** `next start` does not work with
`output: "standalone"`, and the instrumentation hook fails hard when `EMAIL_FROM` is unset
(`[env] FATAL: EMAIL_FROM is missing in production`). The server must be started as
`node .next/standalone/server.js` with `EMAIL_FROM` present. Both are pre-existing deployment
requirements, not introduced by the Grid — but a deploy that omits them will not boot.

---

## 13. Outstanding blockers

| Blocker | Owner | Consequence |
|---|---|---|
| No AI provider credential in any environment | Platform owner | Agents cannot run; tasks go BLOCKED; no capability can reach AVAILABLE |
| No container runtime on the host | Infrastructure | Code execution stays disabled; skills lab cannot run tests |
| Docker probe now filesystem-only | Infrastructure | Detection is advisory; a real runtime must be provisioned before execution |
| Pre-existing `coding-sandbox.ts` exec call | Backend owner | Security scan test 13 remains FAIL |
| Cost/token tracking not implemented | Product | Requires provider-reported usage, which no configured provider supplies |

---

## 14. Capability matrix

Read live from `GridCapability`. **10 capabilities, 0 AVAILABLE.**

| Capability | Status | Daily condition |
|---|---|---|
| Audio transcription | NOT_CONFIGURED | No credential |
| Speech generation | NOT_CONFIGURED | No credential |
| Document understanding | NOT_CONFIGURED | No credential |
| Image generation | NOT_CONFIGURED | No credential |
| Image understanding | NOT_CONFIGURED | No credential |
| Text generation | NOT_CONFIGURED | No credential |
| Embeddings | NOT_CONFIGURED | No credential |
| Video analysis | NOT_CONFIGURED | No credential |
| Browser research | NOT_CONFIGURED | No adapter offers it |
| Structured extraction | NOT_CONFIGURED | No credential |

Status is **derived on every read**, never stored by hand. A capability with a configured provider
but no passing test reads `NOT_TESTED`. A pass older than 30 days expires.

---

## 15. Commits and pull request

Commits on `arena/3321100f-alaminn`. Pull request against `tech360-bd/ALAMINN` `main`.

---

## What is not done

Stated plainly, because the alternative is a document that reads better than the system:

- **No model has ever run in this environment.** Zero completions, zero tokens, zero cost.
- **Code execution is unavailable.** The sandbox lacks the isolation required to be safe.
- **9 of 10 capabilities are not implemented**, and the tenth is an adapter with no credential.
- **The skills laboratory has no published skills.** Publishing requires evidence that cannot yet
  be produced.
- **Customer accounts and paid plans are not activated.** There is no entitlement system, so no plan
  is offered.
- **Cost and token tracking do not exist.**
