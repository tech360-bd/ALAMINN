# AgentOS Phase 5 core — replay-resistant approval control + audited tools

| | |
|---|---|
| Status | Experimental, additive slice on top of the Phase 2 foundation; built and unit-tested in-repo 2026-11-30; not production-ready, not wired into any application API or admin UI |
| Grounding | `docs/AGENTOS_PHASE2_FOUNDATION.md` (queue, lease fencing, HMAC audit chain); `docs/AI_AGENT_HUMAN_LIKE_BUILD_PLAN.md` Phase 5 acceptance criteria |
| Operator intent | Phase 5 of the confirmed "works like a full human" build plan: the approval control that must exist **before** any privileged action is possible |
| Rule inherited | The model proposes; the core validates and executes. Default is read-only; every side effect needs a redeemed single-use approval |

## What was built (this slice)

Three additions, all additive — no existing route, table or contract was changed or removed:

1. **`src/lib/agentos/approvals.ts`** — the approval control that replaces the Phase 2 schema placeholder:
   - every approval binds to the SHA-256 digest of the exact canonical payload it authorizes (`canonicalJson` sorts keys recursively, so the same payload always hashes identically);
   - one decision per approval: `pending → approved|denied`, decided by a named operator, never re-decided;
   - an approved decision mints exactly one HMAC approval token over `(id, nonce, payloadDigest)`;
   - redemption consumes the approval **atomically inside the same write transaction as the side effect** — replay, expiry, payload substitution and token forgery are all rejected, and the consumption is recorded on the shared audit chain;
   - the approved payload itself is never logged or stored — only its digest (no sensitive content in the audit trail).
2. **`src/lib/agentos/tools.ts`** — a capability-classed tool registry with three structurally enforced classes:
   - `read` — executes with no approval (the read-only default);
   - `draft` — writes a draft record only; nothing is ever delivered;
   - `effect` — mutates state and **requires** a redeemed single-use approval bound to the exact input; without one the call is denied, the denial is audited in its own transaction (the attempted action rolls back; the denial record survives), and the error is thrown.
   - Fixed contracts only: no free-form input reaches any tool, and no tool can execute shell, network, filesystem or model calls.
3. **Migration `20261130000000_agentos_approval_control`** (SQLite + MySQL) and matching additive Prisma schema changes: three nullable columns on `AgentOsApproval` (`payloadDigest`, `nonce`, `consumedAt`) plus one new table `AgentOsDraft`. Both dialect schemas validate; the MySQL migration is **unexecuted** (same gate as Phase 2).

`foundation.ts` now exports `appendAudit` and `atomic` so approval and tool events ride the same HMAC audit chain as task events — one chain, one verifier, no parallel audit writer.

## The one effect tool, stated honestly

`message.queue_for_delivery` transitions a locally owned draft from `draft` to `queued`. That state change is real and auditable, but **no external delivery happens** — there is no SMTP, WhatsApp, browser or network code in this slice. Any real delivery connector must itself be approval-gated and is future work. The tool proves the control path end to end; it does not pretend to be a sender.

## Verification in this workspace (2026-11-30)

- `tests/unit/agentos-approvals-tools.test.ts`: **14/14 pass** — covers canonical-digest determinism, read-without-approval, denial-with-audit, draft-creation, the full request→decide→redeem→execute flow, replay rejection (state unchanged), payload-mismatch rejection, expiry rejection, single-decision enforcement, forged-token rejection, TTL-window cap, duplicate-approval-id rejection, concurrent-redemption single-winner, audit-tamper rollback (effect AND consumption roll back), and contract validation for unknown tools/malformed inputs/bad ids (nothing written on any rejection).
- `tests/unit/agentos-foundation.test.ts`: **6/6 pass** (unchanged contracts still hold with the two exported helpers).
- Full unit suite: all green after removing an untracked `bun.lock` that the repo's own provisioning gate correctly flags as root clutter.
- Disposable API suite (`npm run test:disposable`): 67–68 of 69 pass; the two crashed tests in `staff-lifecycle.test.ts` die on a vitest/Next-dev **sourcemap parse glitch** and were proven pre-existing by re-running the identical suite with this slice stashed (same crash without the change).
- `prisma validate` passes for both `schema.prisma` and `schema.mysql.prisma`; ESLint reports 0 errors on the new files.

## What this slice does NOT do (unchanged gates)

- No authenticated enqueue/decide API, no admin UI, no operator approval inbox — the control is callable only from trusted server-side code; caller authentication, rate limiting and authorization remain the caller's responsibility (Phase 2 rule).
- The HMAC audit chain still cannot detect deletion of a valid suffix or a chain reset without a separately protected external checkpoint; key custody and rotation are still unsolved. Approval tokens are HMAC — anyone with the audit key can mint valid tokens, so **the audit key must never be exposed to any agent**.
- No replay-protection across a chain reset, no multi-project isolation, no sandbox, no network egress enforcement, no artifact scanning.
- Phases 3 (voice), 4 (second brain), 6 (durable workloads + co-editing) remain unbuilt; MCP exposure of these tools and the RAG wiring are future slices.
- SQLite migration exercised only on fresh temporary test databases; the MySQL migration is unexecuted; applying either to an existing database still requires the migration safety procedure, backup/restore rehearsal and separate approval.

## Rollback

The slice is purely additive. Dropping the new table and three columns (`ALTER TABLE AgentOsApproval DROP COLUMN …` / `DROP TABLE AgentOsDraft`) returns the schema to the Phase 2 state; no existing table, route or behavior is touched. No production environment is connected to this slice.
