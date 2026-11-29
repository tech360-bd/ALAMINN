# Implementation status — partial, evidence-scoped, not production-ready

> Current worktree only. Local checks are repository evidence, not staging/production acceptance. No production/staging environment, live database, backup, restore, live provider, or external service was accessed or changed.

## Security/reliability changes in the current worktree

- **Trusted client IP (partial):** direct application reads of `X-Forwarded-For` were replaced with the shared `clientIp(req)` helper in affected Next handlers. The Next proxy removes untrusted forwarding values and propagates only a syntactically valid `X-Real-IP`; Express middleware and AI gateway validate proxy IPs. Checked-in proxy-config tests cover overwrite directives. This does not verify the active proxy chain, block direct-to-app access, or provide shared multi-replica rate limiting.
- **Higher Study source egress (partial):** collector, robots policy fetch and monitoring use a bounded HTTPS approved-source helper with DNS checks/pinning, same-origin redirects, size/time/redirect limits and private-address denial. Unit/AST tests cover source wiring; deployed egress/source permission is unverified.
- **Social publishing stale claims (partial):** abandoned `publishing` targets transition to failed/operator review after a bounded stale interval. The code does not blindly resend an action with ambiguous provider outcome. Isolated SQLite tests cover stale, refreshed and race behavior; no provider call/post was made.
- **Canonical Agent Workspace (partial):** one server identity powers General/MAYA/Jara in existing AI Chat. Auth/RBAC and owner-scoped chat use bounded history/idempotency. Explicit owner memory and a separate owner-scoped private reference-document store are retrieved lexically as untrusted context; the UI warns excerpts are sent to the selected provider and not to store secrets. Jara alone may use three fixed read-only public lookup tools. Canonical workflow drafts require human review and requester self-approval is denied; no side effect follows approval.
- **Durable workflow execution (partial):** supported canonical AI Chat workflows, generic admin AI-task execution/reruns, and Higher Study proposal/SOP submissions transactionally enqueue `AgentWorkflowJob` rows linked to existing `AiTask`. Worker claims use lease/CAS fencing and heartbeat. Expired work is retried only before provider generation is marked started; post-start ambiguous outcomes are failed without duplicate generation. The authenticated cron endpoint exists, but no deployment schedule/secret is configured or verified. This is not a generalized Agent scheduler or exact-action executor.
- **Agent schema/migrations:** additive SQLite/MySQL source migrations now include canonical chat, memory, tool sources, workflow links, private knowledge and workflow jobs. SQLite disposable replay passed; neither provider migration set was applied to a shared/live DB, and no MySQL engine replay occurred.
- **Operational docs:** selected obsolete host-specific runbooks, unverified production claims, unsafe mutation examples and credential-shaped examples were withdrawn, qualified or archived. Automated checks cover a bounded subset only.
- **Other security work retained:** session/reset controls, WhatsApp normalization/matching, bounded in-process rate limits, UCI pagination, privacy/cache fixes, and source-fetch hardening remain partial where MySQL, race, distributed, live-provider, browser or deployed-boundary evidence is missing. See `SECURITY-FINDINGS-REMEDIATION.md`.

## Reproduced local evidence

| Check | Result | Scope/limitation |
|---|---|---|
| `npm run test:unit -- --reporter=dot` | 75 files / 835 tests passed | Unit/lib suite. Some legacy provider-catalog/knowledge-chunk tests emit non-fatal missing-table diagnostics. |
| `npx vitest run tests/integration --reporter=dot` | 17 files / 60 tests passed | Isolated/mocked integration tests, including Agent owner-scoped knowledge/memory and workflow recovery/submission. |
| `npm run test:disposable` | Exit 0; security harness 22/22 | Disposable local API/integration fixture; not production-security acceptance. |
| Typecheck / Agent-scoped lint | Passed | `npm run typecheck`; Agent UI/routes/libraries/executor-scoped ESLint passed with `--max-warnings=0`. Repository-wide ESLint warnings are not a deployment check. |
| Prisma validation/generation | Passed | Both SQLite/MySQL schemas validate; SQLite Prisma Client generated. Validation is not MySQL migration replay. |
| SQLite migration replay | Passed | Fresh, restored-copy, synthetic legacy chat/message, knowledge and workflow-queue checks. No shared/live DB. |
| Production build | Passed with fixture SQLite | Local `DATABASE_URL`, `JWT_SECRET`, and `EMAIL_FROM` only; existing custom Cache-Control warning remains. |
| Standalone HTTP smoke | `/` 200; `/admin/ai-chat` 200; cron endpoint 503 without `CRON_SECRET` | Local built server only; direct HTTP, not browser/E2E acceptance. |
| `git diff --check` | Passed | Patch hygiene only. |
| MySQL/MariaDB engine replay | Not run | No MySQL runtime replay was performed. |
| Provider/browser/cron schedule/staging/production | Not verified / blocked | No provider request, browser E2E, deployed schedule, staging/production system or live DB was accessed. |

The checks do not prove deployed operation, provider health/data handling, MySQL migration safety, backup/restore readiness, production security or full UI acceptance. Current repository source inventory is 144 model blocks per schema, 20 SQLite migration directories, and 17 MySQL migration directories; these are not deployed database counts. See [`../agent-platform/TEST-EVIDENCE-INDEX.md`](../agent-platform/TEST-EVIDENCE-INDEX.md) for exact evidence boundaries.

## Unified ALAMINN Agent / Digital Twin request

A limited persistent Workspace slice of one canonical ALAMINN Agent exists locally. MAYA/Jara are capability modes under that identity. Chat retrieves only the authenticated user's explicit memory and private reference documents. Supported AI workflow drafts now use a bounded durable queue with lease recovery, but external cron scheduling is absent and provider outcome is not live-verified. The full platform—cross-channel governance, memory provenance/retention/export/correction, tenant-wide sharing, exact-action approval and execution, voice/Jarvis interaction, cross-channel communications, skills governance, authenticated realtime, and complete Control Center integration—has **not** been implemented or accepted as a whole. Target design remains in [`UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md`](UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md); code/evidence status is in [`../agent-platform/IMPLEMENTATION-REGISTER.md`](../agent-platform/IMPLEMENTATION-REGISTER.md). No third-party code/provider was integrated; no completion percentage is justified.

## Environment boundary

No production/staging service, production database, backup store, secrets, live social account, external source, model-provider account, communications provider, or scheduled worker was accessed or changed. Active deployment topology, data state, backup/restore readiness, and recovery capability are unknown.
