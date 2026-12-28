# ALAMINN documentation index

> Repository documentation is not proof of a live service, deployment topology, production data, backup, restore, or external-provider connection. Status labels must be read together with dated evidence and limitations. No production environment was inspected or changed for the current repository review.

## Current evidence and safety references

- [`combined/IMPLEMENTATION-STATUS.md`](combined/IMPLEMENTATION-STATUS.md) — current local test evidence and limits.
- [`combined/REPOSITORY-AUDIT.md`](combined/REPOSITORY-AUDIT.md) — current branch/worktree evidence and data boundaries.
- [`combined/MASTER-REQUIREMENTS-REGISTER.md`](combined/MASTER-REQUIREMENTS-REGISTER.md) — partial requirements register; not exhaustive.
- [`agent-platform/IMPLEMENTATION-REGISTER.md`](agent-platform/IMPLEMENTATION-REGISTER.md) — evidence-scoped status for the partial canonical Workspace, owner-scoped memory/private knowledge, and bounded AI workflow queue.
- [`agent-platform/TEST-EVIDENCE-INDEX.md`](agent-platform/TEST-EVIDENCE-INDEX.md) — current local tests and explicit external-evidence limits.
- [`combined/UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md`](combined/UNIFIED-AGENT-ARCHITECTURE-AND-MIGRATION.md) — full-platform target design and non-destructive migration gates.
- [`combined/EXTERNAL-REPOSITORY-ASSESSMENT.md`](combined/EXTERNAL-REPOSITORY-ASSESSMENT.md) and [`combined/JARVIS-TOPIC-METADATA-INVENTORY.csv`](combined/JARVIS-TOPIC-METADATA-INVENTORY.csv) — bounded third-party review; no integration approved.
- [`combined/SECURITY-FINDINGS-REMEDIATION.md`](combined/SECURITY-FINDINGS-REMEDIATION.md) — security findings and remaining validation gates.
- [`PHASE-5-DATABASE.md`](PHASE-5-DATABASE.md) and [`PHASE-5-EVIDENCE.md`](PHASE-5-EVIDENCE.md) — repository-level database/migration review, not live-state verification.
- [`RELEASE-SAFETY.md`](RELEASE-SAFETY.md) — local/disposable testing and approval boundaries.
- [`MASTER_ARCHITECTURE.md`](MASTER_ARCHITECTURE.md), [`AGENT_SYSTEM.md`](AGENT_SYSTEM.md), and [`MEMORY_ARCHITECTURE.md`](MEMORY_ARCHITECTURE.md) — architectural requirements/proposals; a design is not an implemented capability.
- [`LICENSE_COMPLIANCE.md`](LICENSE_COMPLIANCE.md), [`RESOURCE_COMPATIBILITY_MATRIX.md`](RESOURCE_COMPATIBILITY_MATRIX.md), and [`ALAMINN_REPOSITORY_AUDIT.md`](ALAMINN_REPOSITORY_AUDIT.md) — dated external-repository/license notes that need refresh before reuse.

## Reference material

- [`ARCHITECTURE.md`](ARCHITECTURE.md) is a historical, unverified topology design, not an operational reference. [`api.md`](api.md), [`database.md`](database.md), and [`security.md`](security.md) describe code/intended controls; verify current claims against source and evidence.
- [`security-report.md`](security-report.md) is a withdrawn historical test artifact. Its 22/22 labels are not security acceptance.
- [`deployment.md`](deployment.md), [`DEPLOY.md`](DEPLOY.md), [`DEPLOYMENT_RUNBOOK.md`](DEPLOYMENT_RUNBOOK.md), [`backup-restore.md`](backup-restore.md), [`disaster-recovery.md`](disaster-recovery.md), and the former CPANEL/SMTP/cron/rollback guides are **review-only or withdrawn**. They are not instructions to execute.
- [`deliverables/`](deliverables/) contains historical reports and review-only replacements. Historical counts and claims are not current acceptance evidence.
- [`archive/README.md`](archive/README.md) explains how to treat archived instructions and worklogs.

Use only disposable, locally generated fixtures for tests. Never use a production or shared database/provider for tests, seeds, probes, migrations, backups, restores, or recovery without explicit, separately scoped authorization and an independently reviewed plan.

## Local code improvement (opt-in)

- [`agent-platform/LOCAL-CODE-EVOLUTION.md`](agent-platform/LOCAL-CODE-EVOLUTION.md): local-only Ollama proposals, explicit AI-task draft delegation, review patch export, and external-feedback iteration. No generated-code execution, automatic application, privilege changes, or deployment.
