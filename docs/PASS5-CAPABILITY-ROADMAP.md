# Pass 5 capability roadmap

**Status date:** 2026-12-28
**Status:** `PARTIAL — architecture/security remediation in progress; not a production acceptance report`

This expands the sample capability roadmap across the requested domains. It is a planning and evidence document, not a claim that a feature is deployed or safe to use in production.

## Labels

- **EXISTING IMPLEMENTATION** — source code, a registry entry, or a local test exists in this repository. It does **not** mean configured, deployed, independently reviewed, or verified against a live provider/database.
- **PROPOSED** — a design or future work item only. No browser control, external sending, live infrastructure access, or production readiness is implied.
- **NOT ESTABLISHED** — required credentials, isolation, live acceptance, backup/restore evidence, or explicit authorization are absent.

The repository already has a separate evidence-driven `GridCapability` register. A row in this roadmap must not be used to mark that register `AVAILABLE`; availability still requires the existing provider/configuration and real-test gates.

## Roadmap

| Domain | Existing implementation (repository evidence only) | Proposed next slice and acceptance gate |
|---|---|---|
| Advanced AI | **EXISTING IMPLEMENTATION:** one canonical `alaminn-agent` identity, `general`/`maya`/`jara` capabilities, bounded history, provider fallback, private memory/knowledge retrieval, and CAGE governance in `src/lib/agent/` and `src/lib/personal-intelligence/`. | **PROPOSED:** durable multi-turn task graphs with resumable checkpoints, independent policy review, and adversarial prompt-injection tests. Gate: approved test plan plus owner sign-off; no autonomous privileged execution. |
| Browser / computer automation | **EXISTING IMPLEMENTATION:** a `browser_agent` specialist and allowlisted HTTPS page-fetch path exist in `src/lib/personal-intelligence/orchestrator.ts`; this is not a browser controller. `src/lib/agent/control-plane.ts` denies browser actions until an isolated workspace and policy exist. | **PROPOSED:** sandboxed browser navigation, clicking, form preparation, and computer use only after explicit authorization. **NOT ESTABLISHED:** browser control, OS control, credentials, session isolation, or live website acceptance. External form submission remains unimplemented and must fail closed. |
| Coding | **EXISTING IMPLEMENTATION:** allowlisted repository inspection and isolated worktree proposal plumbing in `coding-sandbox.ts`; proposal execution is approval-gated and the main tree is not edited by the proposal path. | **PROPOSED:** reviewed patch application, branch/PR workflows, and isolated test execution only when a verified sandbox worker is configured. Gate: path/traversal/symlink tests, sandbox escape tests, human review, and no production deployment. |
| Agent creation | **EXISTING IMPLEMENTATION:** canonical identity/capability registries and specialist definitions exist; they are capabilities of one agent, not independently deployed people or assistants. | **PROPOSED:** owner-authored agent blueprints with least-privilege tool manifests and review before activation. Gate: no self-granted permissions, no hidden side effects, and an auditable approval record. |
| Voice / multimodal AI | **EXISTING IMPLEMENTATION:** realtime voice proxy, browser consent/session broker, public representative, document text extraction, and deterministic embeddings exist. OCR is explicitly unavailable for images/scanned PDFs in `document-ingestion.ts`; no live microphone, provider, or avatar acceptance has been performed. | **PROPOSED:** approved OCR, image/video understanding, and avatar integrations. Gate: provider/license review, consent and retention tests, Bangla/English quality evaluation, and a real isolated provider test. Do not claim singing, rendered video, or verified avatar likeness. |
| Business automation | **EXISTING IMPLEMENTATION:** CRM/task/commitment models, meeting commitments, in-app notifications, and approval-gated orchestration branches exist. External notification/submission channels are not implemented. | **PROPOSED:** approved CRM updates, scheduling, and workflow execution. Gate: owner-scoped authorization, validation of linked records, idempotency, and human approval for irreversible actions. **No external message has been sent by this work.** |
| Education consultancy | **EXISTING IMPLEMENTATION:** Higher Study catalogue/advisor routes, public knowledge retrieval, consultation handoff, and non-guarantee language exist. | **PROPOSED:** consultant-assisted application tracking and document review. Gate: official-source citation checks, privacy/consent review, and human review before any external submission. Never guarantee admission, scholarship, visa, funding, or legal outcomes. |
| DevOps | **EXISTING IMPLEMENTATION:** deployment/runbook documentation and draft-only infrastructure guidance exist; no live infrastructure access was used. | **PROPOSED:** read-only infrastructure discovery, then separately authorized deployment/rollback work. Gate: environment inventory, least privilege, backup/restore rehearsal, rollback evidence, and explicit change approval. **NOT ESTABLISHED:** production access or production readiness. |
| Personal workspace | **EXISTING IMPLEMENTATION:** owner-scoped conversations, explicit memories, knowledge documents, accountability commitments, and dashboard workspaces exist in source. | **PROPOSED:** unified personal workspace with retention/export/correction lifecycle and tenant/project isolation where required. Gate: cross-user tests, deletion/recovery tests, and verified backup/restore. |
| Integrations | **EXISTING IMPLEMENTATION:** existing integration stores/adapters and MCP credential scoping exist; this session did not connect or call Gmail, Calendar, Drive, Sheets, Docs, Figma, GitHub, or other external accounts. | **PROPOSED:** opt-in connectors with per-scope credentials, revocation, and audit. Gate: secret handling, SSRF/DNS-rebinding tests, consent, and explicit external-action approval. Registry entries alone are not executors. |
| Security / governance | **EXISTING IMPLEMENTATION:** Emergency Stop, CAGE seals/receipts, RBAC checks, MCP scopes, redaction, and focused local tests exist. Pass 5 remediation is still being verified. | **PROPOSED:** independent security review, production threat modeling, backup/restore drills, and live governance drills. Gate: all high-risk findings closed or explicitly accepted by the owner. No production claim from mocked tests. |
| Platform capabilities | **EXISTING IMPLEMENTATION:** Next.js application, Prisma schema, API routes, local unit/integration tests, and disposable SQLite evidence exist. | **PROPOSED:** target MySQL/MariaDB migration verification, staging deployment, monitoring, and controlled rollout. Gate: target-database migration and restore evidence, deployment approval, and rollback rehearsal. The reported Pass 4 check count is not independently reverified here. |

## Explicit non-claims

- No browser or computer control is enabled by this roadmap.
- No external email, chat, calendar, document, social, or other message is sent by this work.
- No live infrastructure, production database, deployment, migration, or external account was accessed.
- No production readiness, live voice quality, OCR, avatar likeness, or full Pass 4 acceptance is asserted.
- `EXTERNAL_SIDE_EFFECT_NOT_IMPLEMENTED` remains a deliberate fail-closed result for external submission.

## Pass 5 acceptance remains open

The immediate engineering focus is the canonical public/admin conversation boundary, owner-scoped persistence and deletion, voice idempotency, MCP scope isolation, Emergency Stop at seal consumption, and approved orchestrator execution. The full implementation acceptance document and target-environment backup/restore evidence remain pending.
