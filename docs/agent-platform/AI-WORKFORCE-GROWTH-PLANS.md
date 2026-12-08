# AI Workforce growth plans — implementation checkpoint

**Status:** Implemented as a bounded plan-and-draft slice; not a complete business-growth operating system.
**Verification:** TypeScript application check, disposable SQLite API/queue integration test using a mocked AI router, specialist-schema unit tests, existing `tests/lib` suite. No live provider, account, browser/E2E, staging or production verification.

## What is implemented

- Owner and Super Admin can request a private growth plan in the existing Admin AI Assistant. Other users cannot create plans through this endpoint. A separate confirmation is required before plan generation and before queuing each specialist task.
- The orchestrator uses the existing configured AI router and returns a validated 2–8 task plan drawn from nine fixed specialist IDs: strategy, research, SEO, content, social, email, CRM/sales, analytics and quality review. Unknown or duplicate specialists and invalid task dependencies are rejected.
- Parent plan and each specialist draft are persisted using existing `AiTask` records and project grouping; no new database table or migration was introduced. Plan history is requester-scoped.
- Draft generation is separately owner-triggered, enqueued through the existing lease-fenced `AgentWorkflowJob` queue, and remains in `awaiting-approval` for the existing Approval Center. A downstream specialist can only be queued after each declared prerequisite is approved/delivered and has a saved result.
- Specialist prompts prohibit sending email, contacting customers, CRM writes, publishing, scheduling, uploads, provider APIs, unsupported platform assertions and invented metrics/evidence. Dependency output is passed as untrusted source material.
- Provider cost, privacy, quota and availability are explicitly account/plan-dependent. The UI does not claim free service, display verified aggregate billing, or imply that a configured provider has been tested.

## Test evidence and limits

- `tests/lib/workforce-plan.test.ts`: fixed roster, unique specialists, dependency ordering, persisted task-ID validation (4 tests).
- `tests/integration/ai-workforce-plan.test.ts`: owner authorization and explicit-confirmation gates; plan/child persistence; requester-scoped listing; dependency blocker; explicit queue; durable worker processing; canonical human-approval state (1 test). AI router is mocked and DB is a disposable SQLite fixture.
- `npx tsc -p tsconfig.json --noEmit --incremental false`: passed after current changes.
- `npx vitest run tests/lib --reporter=dot`: 25 files / 371 tests passed at this checkpoint.
- ESLint could not run because the lockfile installs TypeScript 7.0.2 while the resolved `typescript-eslint` package explicitly does not support TypeScript 7.0. `npm run typecheck` also reports existing test-source errors in two source-inspection tests that import the TypeScript 7 `lib/version` entrypoint as if it were the compiler API. These are separate from the successful application `tsconfig.json` check; no dependency changes were made.

## Not implemented or verified

- This is not a connected omnichannel planner, auto-run agent swarm, calendar, campaign scheduler, CRM sync, SEO research system, email sender, social publisher, analytics pipeline or integration monitor.
- Research has no external source ingestion or current market/search evidence in the plan route. It must not be represented as independently researched.
- Specialists are queued one at a time; there is no automatic fan-out, retry orchestration across dependencies, cancellation UI, edits/revisions to plan decomposition, or live metrics/reporting view.
- No email recipient consent/authentication, platform account permissions, production integration credentials, actual provider charges/results, external actions, staging or production behavior were checked.
- The durable queue's deployment cron schedule and execution against the actual active database are not verified here.

## Owner actions / safe next gates

1. Review each private draft and approve/reject in the existing Approval Center; plan creation alone does not authorize its use.
2. Configure any required provider and billing controls through the approved secret/configuration process; do not place secrets in prompts or chat.
3. Before enabling external research or execution, define source provenance, retention, consent, exact action payload binding, per-channel approval policy and reversible rollback. Keep live actions disabled until separately authorized and tested in sandbox.
