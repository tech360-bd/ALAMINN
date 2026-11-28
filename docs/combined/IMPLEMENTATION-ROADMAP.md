# Implementation roadmap — proposal, not authorization

1. Finish atomic requirement decomposition and the repository/data inventory. Any staging/production discovery must have a separate owner-authorized, read-only scope.
2. Complete P0 security review and provider-specific migration tests. Do not change trusted-proxy assumptions until the active proxy chain is independently confirmed.
3. Extend the existing **partial** canonical ALAMINN Agent chat slice toward complete identity/runtime/governance coverage. The current chat slice has General/MAYA/Jara capabilities under one server identity; MAYA/Jara must remain capabilities, not separate assistants, accounts, permission stores, or histories. See [`../agent-platform/IMPLEMENTATION-REGISTER.md`](../agent-platform/IMPLEMENTATION-REGISTER.md) for implemented evidence and [`UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md`](UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md) for full-platform design gates.
4. Adapt existing memory, knowledge, CRM, messaging, task, and provider structures only after ownership/authorization mapping. Preserve existing IDs, histories, and relationships; prefer additive, reversible changes.
5. Add durable tasks, owner approval, provider routing, skills governance, and communications incrementally behind deny-by-default policy; no external/public action before explicit owner approval.
6. Rehearse migration, backup/restore, failure recovery, full tests, and browser flows on isolated disposable/staging data. Production requires a separate decision and approved plan.
7. Trace every atomic requirement to source, test, provider/staging evidence, or an explicit blocker. Never report mocks as provider tests or a proposal as an implemented capability.
