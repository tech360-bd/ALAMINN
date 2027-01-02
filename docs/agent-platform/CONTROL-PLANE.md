# Agent control plane — bounded repository slice

**Status: IMPLEMENTED LOCALLY; INDEPENDENT SECURITY REVIEW AND PRODUCTION VERIFICATION PENDING.**
**Overall ALO platform status remains PARTIAL — NOT COMPLETE.**

## Scope and approval

This slice adds a deny-by-default control-plane library and connects it to the existing canonical Jara read-only research executor. The owner approved branch integration in this conversation. The change is not merged, deployed, or represented as independently security-reviewed.

The repository still has one canonical identity, `alaminn-agent`. The 20 category contracts are policy categories, not 20 new accounts or identities. `SPECIALIST_CATEGORY_MAP` maps the existing 13 specialist IDs without changing the existing specialist registry.

Only these tools have an approved executor in this slice:

- `web_instant_search`
- `wikipedia_lookup`
- `academic_research_lookup`

Every other category/tool combination fails with `CAPABILITY_NOT_IMPLEMENTED` when passed to the execution boundary. Registry entries for browser automation, A2A/MCP delegation, coding workers, deployment, migrations, and similar capabilities are policy contracts only; they are not claims of working integrations.

## Enforced behavior

- Reuse the existing `ai_tasks.create` role/capability check and fixed tool registry.
- Read the real emergency-stop state before provider execution. Active, malformed, or unreadable stop state denies execution.
- Recheck category, trust boundary, tool allowlist, and server-supplied permissions outside the model.
- Write bounded `AuditLog` events for denied, started, succeeded, and failed outcomes. The audit record excludes tool arguments, queries, credentials, prompts, and external content.
- Fail closed if the start audit cannot be written; do not invoke the provider in that case.
- Preserve the caller's `AbortSignal` for the existing research providers, which retain their existing request timeouts.
- Bound the final serialized tool result, including the safety label, to 64 KiB by default. Non-finite execution limits are rejected with `AGENT_LIMIT_INVALID` before the executor starts.
- The generic `executeAuthorizedAgentAction` wrapper additionally requires an audit sink, applies a category-bounded cooperative timeout, propagates cancellation, and enforces a result bound. It is not a sandbox.
- Classify server-inspected write paths as application code, agent implementation, security enforcement, authentication/authorization, production infrastructure, or owner policy. Unknown paths and traversal fail closed. Proposal tools follow their approval requirements; there is no `propose_*` early allow.
- Explicit repository-path/write fields on public research tools are denied. The generic execution wrapper requires exactly one non-empty `query` argument for implemented research tools before invoking a callback.
- Protected-change policy requires human owner approval and a different independent-verification reviewer; self-approval, self-review, and self-delegation are denied. The canonical tool context does not accept those approval fields, and every protected executor remains unavailable. A future protected executor must additionally verify approval provenance before these policy fields can be used as authority.
- Delegation cannot expand source permissions or target a privileged category. Omitted `sourcePermissions` fail closed instead of inheriting the source contract's required permissions; authority must come from a trusted server-side context. Unsupported delegated executors are denied.
- Verification receipts are checksummed evidence containers only. Their unkeyed SHA-256 hash is not a signature or reviewer authentication; they do not prove that tests or a security review actually occurred and must never substitute for independent review.

## Explicit non-goals and blockers

No browser upload/automation, real OCR, live Cerebras/provider request, A2A transport, arbitrary MCP server installation, live coding sandbox, production migration/deployment, production database verification, backup/restore, or owner-policy change is claimed. No external repository source was installed or executed.

Independent security review must inspect the policy boundary, approval provenance, audit behavior, and path classifier before this slice is treated as a security acceptance gate. Live provider, database, staging, and production checks remain separately authorized work.

## Local evidence

- Focused control-plane and canonical-agent suites: **5 files / 32 tests passed**.
- Full `tests/unit tests/lib tests/components` run: **201 files / 1,955 tests passed** in 86.75 seconds.
- Agent integration suites, including disposable emergency-stop/AuditLog persistence: **4 files / 11 tests passed** against isolated SQLite fixtures.
- `npm run typecheck`: **passed** after the final hardening edits.
- Scoped ESLint for the changed control-plane, tool, and test files: **passed**. Repository-wide `npm run lint`: **0 errors, 121 warnings** (existing repository/reference-clone warnings).
- Disposable production build with a newly initialized temporary SQLite database and test-only environment: **passed; 194 static pages generated** after the final hardening edits.
- `git diff --check`: **passed** at the time of the final patch review.

The suite emits pre-existing caught missing-table and provider-configuration diagnostics against the local uninitialized SQLite database. Those diagnostics are not live-database or live-provider verification.

## Review checklist

1. Verify that no browser/model input can supply `ownerApprovedBy`, `independentReviewer`, `permissions`, `isolatedWorkspace`, or a trust boundary as authority.
2. Re-run the emergency-stop and audit fail-closed paths on the target MySQL/MariaDB and deployed database; disposable SQLite persistence has passed, but that is not live-database verification.
3. Review path classification against symlinks, traversal, alternate path encodings, and future tool schemas.
4. Confirm that every registry entry without an executor remains non-executable.
5. Confirm that verification receipts are never used as a substitute for independent review or fresh test evidence.
